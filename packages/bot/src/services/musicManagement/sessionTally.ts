import { validSessionEndKey } from './sessionEndIdentity'
import { randomUUID } from 'crypto'
import { infoLog } from '@lucky/shared/utils'
import { mergeSession, peekSession, takeSession } from './activeSessions'
import {
    addSessionSources,
    addSkipStreak,
    peekSessionSources,
    peekSkipStreak,
    takeSessionSources,
    takeSkipStreak,
} from '../../handlers/player/autoplayOutcomeTracking'

/**
 * A music session's usage numbers, carried from one bot process to the next
 * so a deploy does not cut the session in two (Luk, 2026-12-06: a deploy must
 * not change the product metrics).
 *
 * The tally lives in memory (activeSessions.ts and the per-session maps in
 * autoplayOutcomeTracking.ts). It rides along in the session snapshot, which
 * the old bot writes when it hands a guild over, when it shuts down and every
 * 30 s, and the restore in the next process folds it back in. Without it the
 * new process started the session over: duration back to 0 min, tracks and
 * skips back to 0, in the live panel, in "Active music session" and in the
 * "Session ended" line that the session metrics read.
 */

export type SessionTally = {
    /** The process that wrote it: a restore in the same process ignores it. */
    bootId: string
    sessionEndKey?: string
    startedAt: number
    tracks: number
    autoplayTracks: number
    skips: number
    errors: number
    peakListeners: number
    sourceTracks: number
    youtubeTracks: number
    streakSkips: number
    streakAutoplaySkips: number
    /** The snapshot's current track was already counted by the writer. */
    currentTrackCounted: boolean
}

const BOOT_ID = randomUUID()

// The last tally folded in per guild (bootId:startedAt).
const carried = new Map<string, string>()

export function resetCarriedTalliesForTests(): void {
    carried.clear()
}

export function currentBootId(): string {
    return BOOT_ID
}

/**
 * Carry happens before play() so a synchronous playerStart sees the tally.
 * Once restores settle, discard only a provisional carry. A start in this
 * process means another restore brought the session back, even if the queue
 * is already empty again.
 */
export function confirmRestartLoss(
    guildId: string,
    sessionEndKey: string,
): boolean {
    const session = peekSession(guildId)
    if (session?.stats.sessionEndKey !== sessionEndKey) return true
    if (session.startedHere) return false
    takeSession(guildId)
    takeSessionSources(guildId)
    takeSkipStreak(guildId)
    carried.delete(guildId)
    return true
}

/** The guild's tally for the snapshot; undefined when it has no session. */
export function exportSessionTally(
    guildId: string,
    currentTrackId?: string,
): SessionTally | undefined {
    const session = peekSession(guildId, currentTrackId)
    if (!session) return undefined
    const sources = peekSessionSources(guildId)
    const streak = peekSkipStreak(guildId)
    return {
        bootId: BOOT_ID,
        ...session.stats,
        sourceTracks: sources.tracks,
        youtubeTracks: sources.youtubeTracks,
        streakSkips: streak.skips,
        streakAutoplaySkips: streak.autoplaySkips,
        currentTrackCounted: session.currentTrackCounted,
    }
}

const COUNT_FIELDS = [
    'startedAt',
    'tracks',
    'autoplayTracks',
    'skips',
    'errors',
    'peakListeners',
    'sourceTracks',
    'youtubeTracks',
    'streakSkips',
    'streakAutoplaySkips',
] as const

/** Reads a tally back from snapshot JSON; undefined when it is not one. */
export function parseSessionTally(value: unknown): SessionTally | undefined {
    if (!value || typeof value !== 'object') return undefined
    const raw = value as Record<string, unknown>
    if (typeof raw.bootId !== 'string') return undefined
    for (const field of COUNT_FIELDS) {
        const n = raw[field]
        if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) {
            return undefined
        }
    }
    return {
        ...(raw as Omit<SessionTally, 'currentTrackCounted'>),
        sessionEndKey: validSessionEndKey(raw.sessionEndKey),
        currentTrackCounted: raw.currentTrackCounted === true,
    }
}

/**
 * Folds a tally from the previous process into this one's. Returns whether it
 * did: a tally this same process wrote (an in-process recovery) is already in
 * memory, and adding it again would count the session twice.
 */
export function carrySessionTally(
    guildId: string,
    tally: SessionTally | undefined,
    now = Date.now(),
): boolean {
    if (!tally || tally.bootId === BOOT_ID) return false
    // The same snapshot restored twice (a restore retried after play()
    // failed) must not add its counts twice.
    const key = `${tally.bootId}:${tally.startedAt}`
    if (carried.get(guildId) === key) return false
    carried.set(guildId, key)
    // A start in the future is clock skew between hosts; keep this process's.
    const startedAt = Math.min(tally.startedAt, now)
    mergeSession(
        guildId,
        {
            startedAt,
            sessionEndKey: tally.sessionEndKey,
            tracks: tally.tracks,
            autoplayTracks: tally.autoplayTracks,
            skips: tally.skips,
            errors: tally.errors,
            peakListeners: tally.peakListeners,
        },
        now,
    )
    addSessionSources(guildId, {
        tracks: tally.sourceTracks,
        youtubeTracks: tally.youtubeTracks,
    })
    addSkipStreak(guildId, {
        skips: tally.streakSkips,
        autoplaySkips: tally.streakAutoplaySkips,
    })
    infoLog({
        message: 'Session carried over from the previous bot',
        data: {
            guildId,
            minutesActive: Math.max(0, Math.round((now - startedAt) / 60_000)),
            tracks: tally.tracks,
        },
    })
    return true
}
