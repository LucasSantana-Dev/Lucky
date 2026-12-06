import { getInternalGuildIds } from './internalGuilds'

/**
 * Why a music session ended, one word per cause, read in aggregate from the
 * "Session ended" log line and from `activation_events` (kind
 * `session_ended`) for external guilds. Without DMs this is the only churn
 * signal: a guild that stops playing has its last cause on record.
 *
 * - stop, stop_web: /stop or the panel's stop button; the web player's stop.
 * - leave: /leave.
 * - disconnected: someone moved or kicked the bot out of the call.
 * - empty_channel: everyone left and discord-player left 30 s later.
 * - queue_end: the queue ran dry with autoplay off and the bot left 5 min later.
 * - autoplay_ran_dry: same, with autoplay on: autoplay found nothing.
 * - idle: the idle timeout (24/7 turned off with nobody or nothing left).
 * - voice_connect_failed: the voice connection never became ready.
 * - recovery_failed: the watchdog or a resume could not bring it back.
 * - restart: a bot restart and the session did not come back (detail says why).
 * - unknown: none of the above, which is itself worth a look.
 */
export const SESSION_END_REASONS = [
    'stop',
    'stop_web',
    'leave',
    'disconnected',
    'empty_channel',
    'queue_end',
    'autoplay_ran_dry',
    'idle',
    'voice_connect_failed',
    'recovery_failed',
    'restart',
    'unknown',
] as const

export type SessionEndReason = (typeof SESSION_END_REASONS)[number]

// A mark not read by a queue deletion within this window belonged to a
// teardown that never happened (the delete threw, the queue was gone).
const MARK_TTL_MS = 60_000

const marks = new Map<string, { reason: SessionEndReason; at: number }>()

/**
 * Says why the session about to be torn down ends. Call it right before
 * `queue.delete()`. The first mark wins until it is read: /leave marks, then
 * the disconnect that the delete causes must not overwrite it.
 */
export function markSessionEnd(
    guildId: string,
    reason: SessionEndReason,
    now = Date.now(),
): void {
    const existing = marks.get(guildId)
    if (existing && now - existing.at < MARK_TTL_MS) return
    marks.set(guildId, { reason, at: now })
}

/** Reads and clears the mark; undefined when there is none or it expired. */
export function takeSessionEndMark(
    guildId: string,
    now = Date.now(),
): SessionEndReason | undefined {
    const mark = marks.get(guildId)
    marks.delete(guildId)
    if (!mark || now - mark.at >= MARK_TTL_MS) return undefined
    return mark.reason
}

export type SessionEndSignals = {
    /** discord-player's leaveOnEnd timer is what tears the queue down. */
    endLeave: boolean
    /** Autoplay was on (repeat mode 3). */
    autoplay: boolean
    /** leaveOnEmpty is on and nobody is left in the call. */
    emptyLeave: boolean
}

/**
 * The cause of a queue deletion: an explicit mark first, then what the queue
 * itself says (discord-player's own leaves do not go through our code).
 */
export function resolveSessionEndReason(
    guildId: string,
    signals: SessionEndSignals,
    now = Date.now(),
): SessionEndReason {
    const marked = takeSessionEndMark(guildId, now)
    if (marked) return marked
    if (signals.endLeave) {
        return signals.autoplay ? 'autoplay_ran_dry' : 'queue_end'
    }
    if (signals.emptyLeave) return 'empty_channel'
    return 'unknown'
}

// The last cause per guild, so a guild leave can say how its last session
// ended. In memory only: a restart in between leaves it unknown.
const lastEnds = new Map<string, SessionEndReason>()

export function lastSessionEndReason(
    guildId: string,
): SessionEndReason | undefined {
    return lastEnds.get(guildId)
}

/**
 * Keeps the cause for the guild and, for an external guild, writes it to
 * `activation_events` (fire-and-forget, never throws). `detail` is a short
 * qualifier such as the restart cause.
 */
export function recordSessionEnd(
    guildId: string,
    reason: SessionEndReason,
    detail?: string,
): void {
    lastEnds.set(guildId, reason)
    if (getInternalGuildIds().has(guildId)) return
    // Loaded on use: the shared services barrel pulls in Prisma, which the
    // player code paths importing this module do not otherwise need.
    void import('@lucky/shared/services')
        .then(({ recordActivationEvent }) =>
            recordActivationEvent(
                guildId,
                'session_ended',
                detail ? `${reason}:${detail}` : reason,
            ),
        )
        .catch(() => undefined)
}

export function forgetGuildSessionEnds(guildId: string): void {
    marks.delete(guildId)
    lastEnds.delete(guildId)
}

export function resetSessionEndReasonsForTests(): void {
    marks.clear()
    lastEnds.clear()
}
