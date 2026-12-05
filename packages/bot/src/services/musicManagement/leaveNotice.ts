import { debugLog, infoLog } from '@lucky/shared/utils'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { isRestartRequested } from './restartDrain'

/**
 * Says why Lucky left the voice channel (2026-12-05).
 *
 * discord-player leaves on its own timers: 30 s after the channel empties
 * (leaveOnEmpty) and 5 min after the queue ends (leaveOnEnd), see
 * queueLeaveOptions.ts. Both used to be silent, and new servers read the
 * silent leave as the bot breaking. Now each of these two leaves gets one
 * line in the chat the player is bound to, saying why and how to bring the
 * bot back. It stays in the chat (deleting a message is a destructive
 * interaction, so the line is short and rare instead), and a server gets at
 * most one every NOTICE_COOLDOWN_MS.
 *
 * No notice for a user /stop or /leave, a kick, the idle-timeout disconnect
 * (it posts its own farewell) or a deploy restart / shutdown.
 */

export type LeaveReason = 'empty' | 'end'

/** At most one leave notice per server in this window. */
export const NOTICE_COOLDOWN_MS = 6 * 60 * 60_000

/**
 * discord-player fires its leaveOnEnd timer exactly `leaveOnEndCooldown`
 * after the queue ends. A teardown earlier than this, minus some slack for
 * timer jitter, came from something else (a command, a kick).
 */
export const END_LEAVE_SLACK_MS = 2_000

type NoticeMessage = { id: string }

type NoticeChannel = {
    send(options: {
        content: string
        allowedMentions: { parse: [] }
    }): Promise<NoticeMessage>
}

export type LeaveNoticeQueue = {
    guild: { id: string; preferredLocale?: string | null }
    metadata?: unknown
    deleted?: boolean
    currentTrack?: unknown
    tracks?: { size?: number }
    options?: {
        leaveOnEmpty?: boolean
        leaveOnEnd?: boolean
        leaveOnEndCooldown?: number
    }
}

type EndArm = { armedAt: number; cooldownMs: number }

const endArms = new Map<string, EndArm>()
const lastNoticeAt = new Map<string, number>()
/** Guilds with a send in progress: two leave events at once post one line. */
const inFlight = new Set<string>()
let suppressed = false

function noticeChannel(queue: LeaveNoticeQueue): NoticeChannel | null {
    const channel = (queue.metadata as { channel?: unknown } | null)?.channel
    if (!channel || typeof channel !== 'object') return null
    if (typeof (channel as { send?: unknown }).send !== 'function') return null
    return channel as NoticeChannel
}

function inCooldown(guildId: string, now: number): boolean {
    const last = lastNoticeAt.get(guildId)
    return last !== undefined && now - last < NOTICE_COOLDOWN_MS
}

/** Drops cooldowns that ran out, so the map holds recent guilds only. */
function pruneExpiredCooldowns(now: number): void {
    for (const [guildId, last] of lastNoticeAt) {
        if (now - last >= NOTICE_COOLDOWN_MS) lastNoticeAt.delete(guildId)
    }
}

/** Stops every leave notice: the process is shutting down. */
export function suppressLeaveNotices(): void {
    suppressed = true
}

/**
 * The queue ran dry: discord-player will leave after `leaveOnEndCooldown`
 * unless something plays first. Remember when, to recognise that leave.
 */
export function armEndLeaveNotice(
    queue: LeaveNoticeQueue,
    now = Date.now(),
): void {
    if (!queue.options?.leaveOnEnd) return
    endArms.set(queue.guild.id, {
        armedAt: now,
        cooldownMs: queue.options.leaveOnEndCooldown ?? 0,
    })
}

/** Something played, or the session ended another way: no end notice. */
export function disarmEndLeaveNotice(guildId: string): void {
    endArms.delete(guildId)
}

/**
 * Whether an `emptyChannel` event is a leave: discord-player deletes the
 * queue right before emitting it when leaveOnEmpty is on (off in 24/7 mode).
 */
export function isEmptyLeave(queue: LeaveNoticeQueue): boolean {
    return queue.options?.leaveOnEmpty === true && queue.deleted === true
}

/** Whether a voice teardown right now is discord-player's leaveOnEnd timer. */
export function isEndLeave(queue: LeaveNoticeQueue, now = Date.now()): boolean {
    const arm = endArms.get(queue.guild.id)
    if (!arm) return false
    // 24/7 turned on during the countdown: discord-player still leaves, but
    // the guild asked to stay, so a hint to use /247 would be wrong.
    if (queue.options?.leaveOnEnd !== true) return false
    if (now - arm.armedAt < arm.cooldownMs - END_LEAVE_SLACK_MS) return false
    return !queue.currentTrack && (queue.tracks?.size ?? 0) === 0
}

/**
 * Posts the one-line notice for this leave, if the server should get one.
 * Never throws: a missing permission or a deleted chat changes nothing.
 */
export async function postLeaveNotice(
    queue: LeaveNoticeQueue,
    reason: LeaveReason,
    now = Date.now(),
): Promise<boolean> {
    const guildId = queue.guild.id
    disarmEndLeaveNotice(guildId)
    if (suppressed || isRestartRequested()) return false
    pruneExpiredCooldowns(now)
    if (inCooldown(guildId, now) || inFlight.has(guildId)) return false
    const channel = noticeChannel(queue)
    if (!channel) return false
    inFlight.add(guildId)
    try {
        const t = await translatorForInteraction({
            guildId,
            guild: queue.guild,
        })
        await channel.send({
            content: t(`music.leaveNotice.${reason}`),
            allowedMentions: { parse: [] },
        })
        // Only a notice that went out starts the cooldown: a failed attempt
        // leaves the guild free to get the next one.
        lastNoticeAt.set(guildId, now)
        infoLog({
            message: 'Leave notice: posted',
            data: { guildId, reason },
        })
        return true
    } catch (error) {
        debugLog({
            message: 'Leave notice: could not post',
            data: { guildId, reason, error: String(error) },
        })
        return false
    } finally {
        inFlight.delete(guildId)
    }
}

/** Playback started again: a pending queue-end notice no longer applies. */
export function clearLeaveNotice(guildId: string): void {
    disarmEndLeaveNotice(guildId)
}

/** Test seam: how many guilds hold a cooldown right now. */
export function cooldownCountForTests(): number {
    return lastNoticeAt.size
}

/** Test seam. */
export function resetLeaveNoticesForTests(): void {
    endArms.clear()
    lastNoticeAt.clear()
    inFlight.clear()
    suppressed = false
}
