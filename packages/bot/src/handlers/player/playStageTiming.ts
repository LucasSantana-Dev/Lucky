import { AsyncLocalStorage } from 'node:async_hooks'
import type { Track } from 'discord-player'
import { playStageSeconds } from '../../utils/monitoring/prometheus'
import { isPlayProbe } from './probeContext'

type RecoveryResult = 'recovered' | 'gave_up' | 'timeout'

type Attempt = {
    since: number
    stage: 'search' | 'queue_connect' | null
    expected?: Track
}

// discord-player emits audioTrack(s)Add inside play(). Scope the observation
// to that attempt even when simultaneous requests reuse a cached Track.
const scope = new AsyncLocalStorage<Attempt>()

function observe(
    stage: 'search' | 'queue_connect' | 'recovery_wait',
    outcome: 'ok' | 'fail' | RecoveryResult,
    since: number,
): void {
    try {
        if (!isPlayProbe()) {
            playStageSeconds.observe(
                { stage, outcome },
                (performance.now() - since) / 1000,
            )
        }
    } catch {
        // A failed collector must never change fallback or playback behavior.
    }
}

export async function timePlayAttempt<T>(play: () => Promise<T>): Promise<T> {
    const attempt: Attempt = { stage: 'search', since: performance.now() }
    try {
        return await scope.run(attempt, play)
    } catch (error) {
        if (attempt.stage) observe(attempt.stage, 'fail', attempt.since)
        throw error
    } finally {
        // Descendant tasks may outlive play(). Never infer an add from its return.
        attempt.stage = null
        attempt.expected = undefined
    }
}

export function noteSearchComplete(first: Track | undefined): void {
    const attempt = scope.getStore()
    if (attempt?.stage !== 'search') return
    observe('search', first ? 'ok' : 'fail', attempt.since)
    attempt.stage = first ? 'queue_connect' : null
    attempt.since = performance.now()
    attempt.expected = first
}

// Includes queue serialization and any connect call. Neither voice readiness
// nor a playerStart is implied by a successful add.
export function noteQueueAdd(track: Track | undefined): void {
    const attempt = scope.getStore()
    if (attempt?.stage !== 'queue_connect' || attempt.expected !== track) return
    attempt.stage = null
    attempt.expected = undefined
    observe('queue_connect', 'ok', attempt.since)
}

export function noteRecoveryWait(since: number, outcome: RecoveryResult): void {
    observe('recovery_wait', outcome, since)
}
