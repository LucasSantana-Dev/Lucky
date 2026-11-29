import {
    ChannelType,
    Events,
    type Client,
    type Guild,
    type Message,
} from 'discord.js'
import {
    getPrismaClient,
    errorLog,
    infoLog,
    warnLog,
} from '@lucky/shared/utils'

// Mirrors the support server's help channel into support_help_messages so the
// posts show up on /admin/support next to error reports and /feedback.
//
// The channel is SUPPORT_HELP_CHANNEL_ID when set; otherwise it is looked up
// by name ("help", "ajuda", "suporte") in the server that FEEDBACK_CHANNEL_ID
// belongs to, so it works with the env the bot already has.

const HELP_CHANNEL_NAME_RE = /help|ajuda|suporte|support/i
const BACKFILL_MESSAGES_PER_CHANNEL = 100
const BACKFILL_ARCHIVED_THREADS = 50

let cachedHelpChannelId: string | null | undefined

/** Test seam: forget the resolved channel. */
export function resetSupportHelpInboxCache(): void {
    cachedHelpChannelId = undefined
}

function isHelpChannelCandidate(channel: {
    type: ChannelType
    name: string
}): boolean {
    return (
        (channel.type === ChannelType.GuildText ||
            channel.type === ChannelType.GuildForum) &&
        HELP_CHANNEL_NAME_RE.test(channel.name)
    )
}

/** Picks the help channel in the support server: the shortest matching name
 * wins, so "help" beats "help-archive". */
export function findHelpChannelId(guild: Guild): string | null {
    const candidates = [...guild.channels.cache.values()]
        .filter((channel) =>
            isHelpChannelCandidate(
                channel as { type: ChannelType; name: string },
            ),
        )
        .sort((a, b) => a.name.length - b.name.length)
    return candidates[0]?.id ?? null
}

export async function resolveHelpChannelId(
    client: Client,
): Promise<string | null> {
    if (cachedHelpChannelId !== undefined) return cachedHelpChannelId

    const explicit = process.env.SUPPORT_HELP_CHANNEL_ID
    if (explicit) {
        cachedHelpChannelId = explicit
        return explicit
    }

    const feedbackChannelId = process.env.FEEDBACK_CHANNEL_ID
    if (!feedbackChannelId) {
        cachedHelpChannelId = null
        return null
    }

    const feedbackChannel = await client.channels
        .fetch(feedbackChannelId)
        .catch(() => null)
    const guild =
        feedbackChannel && 'guild' in feedbackChannel
            ? (feedbackChannel.guild as Guild)
            : null
    cachedHelpChannelId = guild ? findHelpChannelId(guild) : null
    if (!cachedHelpChannelId) {
        warnLog({
            message: 'support help inbox: no help channel found',
            data: { feedbackChannelId },
        })
    }
    return cachedHelpChannelId
}

/** True for a message posted in the help channel itself or in one of its
 * threads (forum posts are threads whose parent is the forum). */
export function isInHelpChannel(
    message: Pick<Message, 'channelId' | 'channel'>,
    helpChannelId: string,
): boolean {
    if (message.channelId === helpChannelId) return true
    const channel = message.channel as {
        isThread?: () => boolean
        parentId?: string | null
    }
    return Boolean(channel.isThread?.() && channel.parentId === helpChannelId)
}

export function helpAuthorName(message: Message): string {
    return (
        message.member?.displayName ??
        message.author.globalName ??
        message.author.username
    )
}

export async function recordHelpMessage(message: Message): Promise<void> {
    if (message.author.bot || message.system || !message.guildId) return

    const channel = message.channel as {
        isThread?: () => boolean
        name?: string
    }
    const threadName = channel.isThread?.() ? (channel.name ?? null) : null
    const data = {
        guildId: message.guildId,
        channelId: message.channelId,
        threadName,
        authorName: helpAuthorName(message).slice(0, 100),
        content: (message.content ?? '').slice(0, 4000),
        attachmentCount: message.attachments?.size ?? 0,
        postedAt: message.createdAt,
    }

    await getPrismaClient().supportHelpMessage.upsert({
        where: { messageId: message.id },
        create: { messageId: message.id, ...data },
        // A backfill can see a message the live listener already stored: only
        // refresh what may have changed (text when edited, the name).
        update: {
            authorName: data.authorName,
            threadName: data.threadName,
            attachmentCount: data.attachmentCount,
            ...(data.content ? { content: data.content } : {}),
        },
    })
}

type MessageSource = {
    messages: {
        fetch: (options: { limit: number }) => Promise<Map<string, Message>>
    }
}

async function backfillMessages(source: MessageSource): Promise<number> {
    const messages = await source.messages
        .fetch({ limit: BACKFILL_MESSAGES_PER_CHANNEL })
        .catch(() => null)
    if (!messages) return 0
    let stored = 0
    for (const message of messages.values()) {
        if (message.author.bot || message.system) continue
        try {
            await recordHelpMessage(message)
            stored++
        } catch (error) {
            warnLog({
                message: 'support help inbox: backfill row failed',
                error,
            })
        }
    }
    return stored
}

/** Stores the recent history of the help channel (and its forum posts).
 * Idempotent: rows are keyed on the Discord message id. */
export async function backfillHelpChannel(client: Client): Promise<number> {
    const helpChannelId = await resolveHelpChannelId(client)
    if (!helpChannelId) return 0

    const channel = await client.channels.fetch(helpChannelId).catch(() => null)
    if (!channel) return 0

    let stored = 0
    if (channel.type === ChannelType.GuildForum) {
        const active = await channel.threads.fetchActive().catch(() => null)
        const archived = await channel.threads
            .fetchArchived({ limit: BACKFILL_ARCHIVED_THREADS })
            .catch(() => null)
        const threads = [
            ...(active?.threads.values() ?? []),
            ...(archived?.threads.values() ?? []),
        ].filter((thread) => thread.parentId === helpChannelId)
        for (const thread of threads) {
            stored += await backfillMessages(thread as unknown as MessageSource)
        }
    } else if ('messages' in channel) {
        stored += await backfillMessages(channel as unknown as MessageSource)
    }

    infoLog({
        message: 'support help inbox: backfill done',
        data: { stored },
    })
    return stored
}

export function handleSupportHelpMessages(client: Client): void {
    client.on(Events.MessageCreate, async (message: Message) => {
        if (message.author.bot || !message.guildId) return
        try {
            const helpChannelId = await resolveHelpChannelId(client)
            if (!helpChannelId || !isInHelpChannel(message, helpChannelId)) {
                return
            }
            await recordHelpMessage(message)
        } catch (error) {
            errorLog({ message: 'support help inbox: record failed', error })
        }
    })
}
