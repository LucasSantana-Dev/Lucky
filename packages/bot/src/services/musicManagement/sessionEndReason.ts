import type { SessionEndWrite } from '@lucky/shared/services'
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

/**
 * A new session started: a mark still pending belonged to a teardown that
 * never reached the queue deletion, and must not name this session's end.
 */
export function clearSessionEndMark(guildId: string): void {
    marks.delete(guildId)
}

type EndableQueue = { deleted: boolean; delete(): void }

/**
 * Marks why and deletes the guild's queue. An already deleted queue gets no
 * mark (no queueDelete would read it), and a delete that throws takes its
 * mark back, so a mark never outlives the teardown it describes.
 */
export function endSession(
    queue: EndableQueue,
    guildId: string,
    reason: SessionEndReason,
): void {
    if (queue.deleted) return
    markSessionEnd(guildId, reason)
    try {
        queue.delete()
    } catch (error) {
        marks.delete(guildId)
        throw error
    }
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

// discord-player's QueueRepeatMode.AUTOPLAY, kept literal so this module
// stays free of player imports.
const AUTOPLAY_REPEAT_MODE = 3

/**
 * The bot left the call: the queue-end leave (autoplay on or off) when
 * discord-player's leaveOnEnd timer did it, a disconnect otherwise.
 */
export function endLeaveReason(
    endLeave: boolean,
    repeatMode: number,
): SessionEndReason {
    if (!endLeave) return 'disconnected'
    return repeatMode === AUTOPLAY_REPEAT_MODE
        ? 'autoplay_ran_dry'
        : 'queue_end'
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
        return endLeaveReason(true, signals.autoplay ? AUTOPLAY_REPEAT_MODE : 0)
    }
    if (signals.emptyLeave) return 'empty_channel'
    return 'unknown'
}

// The last cause per guild, so a guild leave can say how its last session
// ended. In memory only: a restart in between leaves it unknown.
const lastEnds = new Map<
    string,
    { reason: SessionEndReason; at: number; sessionEndKey?: string }
>()

export function lastSessionEndReason(
    guildId: string,
): SessionEndReason | undefined {
    return lastEnds.get(guildId)?.reason
}

/** When the guild's last session end was recorded, undefined if never. */
export function lastSessionEndAt(
    guildId: string,
    sessionEndKey?: string,
): number | undefined {
    const last = lastEnds.get(guildId)
    if (
        sessionEndKey &&
        last?.sessionEndKey &&
        sessionEndKey !== last.sessionEndKey
    )
        return undefined
    return last?.at
}

/**
 * Keeps the cause for the guild and, for an external guild, writes it to
 * `activation_events` (only insertion counts as a new end). `detail` is a short
 * qualifier such as the restart cause.
 */
export async function recordSessionEnd(
    guildId: string,
    reason: SessionEndReason,
    detail?: string,
    sessionEndKey?: string,
    now = Date.now(),
): Promise<SessionEndWrite | 'internal'> {
    lastEnds.set(guildId, { reason, at: now, sessionEndKey })
    if (getInternalGuildIds().has(guildId)) return 'internal'
    try {
        const { recordActivationEvent, persistSessionEnd } =
            await import('@lucky/shared/services')
        const cause = detail ? `${reason}:${detail}` : reason
        if (sessionEndKey)
            return await persistSessionEnd(guildId, cause, sessionEndKey)
        return (await recordActivationEvent(guildId, 'session_ended', cause))
            ? 'inserted'
            : 'write_error'
    } catch {
        return 'write_error'
    }
}

export function forgetGuildSessionEnds(guildId: string): void {
    marks.delete(guildId)
    lastEnds.delete(guildId)
}

export function resetSessionEndReasonsForTests(): void {
    marks.clear()
    lastEnds.clear()
}
