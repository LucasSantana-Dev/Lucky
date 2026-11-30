import { debugLog, infoLog, warnLog } from '@lucky/shared/utils'
import { getStoredClient } from '../../bot/clientStore'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'

/**
 * Tells listeners that a new version is rolling out (2026-11-30).
 *
 * A deploy restarts the bot between songs (restartDrain.ts), so a room hears
 * a pause of some seconds before its next song. Without a word from the bot
 * that pause looks like a bug. When the deploy asks for the restart, each
 * session with someone listening gets one short message in the chat its
 * now-playing panel lives in, in the Guild's language. A session that starts
 * after the request gets it when it is held.
 *
 * The message's location rides in the session snapshot, so the new bot edits
 * it into a "back" note once the session is restored and deletes it shortly
 * after. If no restart comes, the old bot deletes it when it resumes the held
 * sessions. One message per session per deploy, gone within a minute of the
 * music coming back: the bot posts in a Guild only when it is useful.
 */

export type RestartNoticeLocation = {
    restartNoticeChannelId: string
    restartNoticeMessageId: string
}

/** How long the "back" note stays before it is deleted. */
export const BACK_NOTE_TTL_MS = 30_000

type NoticeChannel = {
    id: string
    send(options: { content: string }): Promise<{ id: string }>
}

type NoticeQueue = {
    guild: { id: string; preferredLocale?: string | null }
    metadata?: unknown
    currentTrack?: unknown
    node: { isPlaying(): boolean }
    channel?: {
        members?: {
            some(fn: (m: { user: { bot: boolean } }) => boolean): boolean
        }
    } | null
}

type MessageManager = {
    edit(id: string, options: { content: string }): Promise<unknown>
    delete(id: string): Promise<unknown>
}

type NoticeGuild = {
    id: string
    preferredLocale?: string | null
    channels: { cache: { get(id: string): unknown } }
}

const notices = new Map<string, RestartNoticeLocation>()
const inFlight = new Map<string, Promise<void>>()

function noticeChannel(queue: NoticeQueue): NoticeChannel | null {
    const channel = (queue.metadata as { channel?: unknown } | null)?.channel
    if (!channel || typeof channel !== 'object') return null
    const candidate = channel as Partial<NoticeChannel>
    if (typeof candidate.id !== 'string') return null
    if (typeof candidate.send !== 'function') return null
    return candidate as NoticeChannel
}

function hasHumanListening(queue: NoticeQueue): boolean {
    if (!queue.currentTrack) return false
    if (!queue.node.isPlaying()) return false
    return Boolean(queue.channel?.members?.some((m) => !m.user.bot))
}

async function sendNotice(queue: NoticeQueue): Promise<void> {
    const guildId = queue.guild.id
    const channel = noticeChannel(queue)
    if (!channel) return
    try {
        const t = await translatorForInteraction({
            guildId,
            guild: queue.guild,
        })
        const message = await channel.send({
            content: t('music.restartNotice.updating'),
        })
        notices.set(guildId, {
            restartNoticeChannelId: channel.id,
            restartNoticeMessageId: message.id,
        })
        debugLog({
            message: 'Restart notice: posted',
            data: { guildId },
        })
    } catch (error) {
        // Missing permission or a deleted chat: the restart goes on anyway.
        warnLog({
            message: 'Restart notice: could not post',
            data: { guildId },
            error,
        })
    }
}

/**
 * Posts the notice for one session, once. Safe to call again: a session that
 * already has a notice, or one on its way, gets nothing more.
 */
export function postRestartNotice(queue: NoticeQueue): Promise<void> {
    const guildId = queue.guild.id
    if (notices.has(guildId)) return Promise.resolve()
    const pending = inFlight.get(guildId)
    if (pending) return pending
    const promise = sendNotice(queue).finally(() => inFlight.delete(guildId))
    inFlight.set(guildId, promise)
    return promise
}

/** Posts the notice to every session where someone is listening right now. */
export async function announceRestartToListeners(): Promise<void> {
    const queues = getStoredClient()?.player?.nodes?.cache
    const listening: NoticeQueue[] = []
    for (const queue of queues?.values() ?? []) {
        const candidate = queue as unknown as NoticeQueue
        if (hasHumanListening(candidate)) listening.push(candidate)
    }
    if (listening.length === 0) return
    infoLog({
        message: 'Restart notice: telling listeners a new version is coming',
        data: { sessions: listening.length },
    })
    await Promise.all(listening.map((queue) => postRestartNotice(queue)))
}

/** Where this Guild's notice is, for the session snapshot. */
export function restartNoticeLocation(
    guildId: string,
): Partial<RestartNoticeLocation> {
    const notice = notices.get(guildId)
    return notice ? { ...notice } : {}
}

/** Reads a notice location back from a snapshot entry. */
export function restartNoticeFrom(
    entry: Partial<RestartNoticeLocation> | null | undefined,
): RestartNoticeLocation | null {
    if (!entry?.restartNoticeChannelId || !entry.restartNoticeMessageId) {
        return null
    }
    return {
        restartNoticeChannelId: entry.restartNoticeChannelId,
        restartNoticeMessageId: entry.restartNoticeMessageId,
    }
}

function messagesOf(channel: unknown): MessageManager | null {
    const messages = (channel as { messages?: Partial<MessageManager> } | null)
        ?.messages
    if (
        typeof messages?.edit !== 'function' ||
        typeof messages.delete !== 'function'
    ) {
        return null
    }
    return messages as MessageManager
}

async function deleteQuietly(
    messages: MessageManager,
    messageId: string,
    guildId: string,
): Promise<void> {
    try {
        await messages.delete(messageId)
    } catch (error) {
        // Someone deleted it already, or the bot lost access: nothing to do.
        debugLog({
            message: 'Restart notice: could not delete',
            data: { guildId, error: String(error) },
        })
    }
}

/**
 * New bot, after the startup restore: turns the notice into a "back" note
 * that deletes itself, or deletes it at once when the session did not come
 * back. Never throws.
 */
export async function settleRestartNotice(
    guild: NoticeGuild,
    notice: RestartNoticeLocation,
    restored: boolean,
): Promise<void> {
    const messages = messagesOf(
        guild.channels.cache.get(notice.restartNoticeChannelId),
    )
    if (!messages) return
    const messageId = notice.restartNoticeMessageId
    if (!restored) {
        await deleteQuietly(messages, messageId, guild.id)
        return
    }
    try {
        const t = await translatorForInteraction({ guildId: guild.id, guild })
        await messages.edit(messageId, {
            content: t('music.restartNotice.back'),
        })
    } catch (error) {
        debugLog({
            message: 'Restart notice: could not edit',
            data: { guildId: guild.id, error: String(error) },
        })
        await deleteQuietly(messages, messageId, guild.id)
        return
    }
    const timer = setTimeout(() => {
        void deleteQuietly(messages, messageId, guild.id)
    }, BACK_NOTE_TTL_MS)
    timer.unref?.()
}

/**
 * Old bot, when a request ends without a restart: the held sessions play
 * again, so every notice it posted goes away.
 */
export async function clearRestartNotices(): Promise<void> {
    const client = getStoredClient()
    const entries = [...notices.entries()]
    notices.clear()
    await Promise.all(
        entries.map(async ([guildId, notice]) => {
            const channel = client?.channels?.cache?.get(
                notice.restartNoticeChannelId,
            )
            const messages = messagesOf(channel)
            if (!messages) return
            await deleteQuietly(
                messages,
                notice.restartNoticeMessageId,
                guildId,
            )
        }),
    )
}

/** Test seam. */
export function resetRestartNoticesForTests(): void {
    notices.clear()
    inFlight.clear()
}
