import { AsyncLocalStorage } from 'node:async_hooks'
import type { Readable } from 'node:stream'
import { debugLog } from '@lucky/shared/utils'

// First-answer-wins race between bridge stages (#2871). Each arm resolves a
// stream or null (the stage convention: a failed stage returns null). The
// first arm to hand back a stream wins; every later stream is destroyed, which
// is what stops its yt-dlp child (ytdlpProcess kills the child when the
// stream closes). An arm that has not answered yet is stopped through
// onRaceLost: its yt-dlp child is killed as soon as another arm wins, instead
// of running to its own stage budget on top of the track that just started.

type RaceState = {
    winner: symbol | null
    /** The arm whose stream the race returned, once decided. */
    decidedBy: symbol | null
    lostHandlers: Map<symbol, Set<() => void>>
}
type ArmScope = { race: RaceState; arm: symbol }

const armScope = new AsyncLocalStorage<ArmScope>()

/**
 * What a stage gets when it was stopped because another arm already won.
 * Not a source failure: callers must not count it against yt-dlp or
 * SoundCloud (breaker, metrics, failure logs).
 */
export class RaceLostError extends Error {
    constructor() {
        super('bridge: stopped, another source already won the race')
        this.name = 'RaceLostError'
    }
}

export function isRaceLostError(error: unknown): error is RaceLostError {
    return error instanceof RaceLostError
}

/** True inside an arm whose race returned another arm's stream. */
export function raceLostByThisArm(): boolean {
    const scope = armScope.getStore()
    if (!scope) return false
    const { decidedBy } = scope.race
    return decidedBy !== null && decidedBy !== scope.arm
}

/**
 * Runs `handler` once if another arm wins the race this code runs in. Called
 * at once when that already happened. A no-op outside a race. Used by the
 * yt-dlp spawns to kill a child whose result can no longer be used: prod
 * 2026-11-30 showed the losing child still running 1 to 2 s into the track
 * that won, taking CPU from the audio (event loop stalls of 1.2 to 1.5 s).
 */
export function onRaceLost(handler: () => void): void {
    const scope = armScope.getStore()
    if (!scope) return
    const { race, arm } = scope
    if (race.decidedBy !== null) {
        if (race.decidedBy !== arm) handler()
        return
    }
    let handlers = race.lostHandlers.get(arm)
    if (!handlers) {
        handlers = new Set()
        race.lostHandlers.set(arm, handlers)
    }
    handlers.add(handler)
}

function stopLosers(race: RaceState, winner: symbol): void {
    for (const [arm, handlers] of race.lostHandlers) {
        if (arm === winner) continue
        for (const handler of handlers) {
            try {
                handler()
            } catch {
                // Stopping a loser must never affect the winner.
            }
        }
    }
    race.lostHandlers.clear()
}

/**
 * Stage side effects that describe the played source (the Spotify resolution
 * cache, the Now Playing stamp) go through this. Outside a race it is always
 * true. Inside one, the first arm to ask becomes the winner, and an arm that
 * lost gets false, so it cannot overwrite what the winner recorded.
 */
export function claimStageResult(): boolean {
    const scope = armScope.getStore()
    if (!scope) return true
    return claimFor(scope.race, scope.arm)
}

function claimFor(race: RaceState, arm: symbol): boolean {
    if (race.winner === null) race.winner = arm
    return race.winner === arm
}

/** True inside an arm whose race another arm has already won. */
export function raceWonByAnotherArm(): boolean {
    const scope = armScope.getStore()
    if (!scope) return false
    const { winner } = scope.race
    return winner !== null && winner !== scope.arm
}

function discardStream(stream: Readable): void {
    // A stream torn down mid-pipe can still emit 'error'; with no listener
    // that would be an uncaught exception.
    stream.on('error', () => {})
    stream.destroy()
}

export type RaceArm = {
    name: string
    run: () => Promise<Readable | null>
}

/**
 * Runs the arms at once and resolves with the first stream. Resolves null
 * when every arm came back empty, and rejects with the first thrown error
 * when no arm produced a stream and one threw (the sequential flow it
 * replaces let that error propagate). An error from an arm after a winner
 * exists is dropped.
 */
export function raceStreams(arms: RaceArm[]): Promise<Readable | null> {
    const race: RaceState = {
        winner: null,
        decidedBy: null,
        lostHandlers: new Map(),
    }
    const startedAt = Date.now()
    return new Promise((resolve, reject) => {
        let pending = arms.length
        let decided = false
        let failure: { error: unknown } | null = null

        const armSettled = () => {
            pending -= 1
            if (pending > 0 || decided) return
            decided = true
            if (failure) reject(failure.error)
            else resolve(null)
        }

        for (const { name, run } of arms) {
            const arm = Symbol(name)
            armScope.run({ race, arm }, run).then(
                (stream) => {
                    if (stream && !decided && claimFor(race, arm)) {
                        decided = true
                        race.decidedBy = arm
                        debugLog({
                            message: 'Bridge: race decided',
                            data: {
                                winner: name,
                                durationMs: Date.now() - startedAt,
                            },
                        })
                        resolve(stream)
                        stopLosers(race, arm)
                        return
                    }
                    // An arm that claimed the win and came back empty frees it.
                    if (!stream && race.winner === arm) race.winner = null
                    if (stream) {
                        debugLog({
                            message:
                                'Bridge: race loser answered, stream discarded',
                            data: { loser: name },
                        })
                        discardStream(stream)
                    }
                    armSettled()
                },
                (error: unknown) => {
                    // An arm that claimed the win and then threw frees it.
                    if (race.winner === arm) race.winner = null
                    if (!failure) failure = { error }
                    armSettled()
                },
            )
        }
    })
}
