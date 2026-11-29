import {
    ChannelType,
    type Client,
    type Collection,
    type Message,
} from 'discord.js'
import { SupportReportService } from '@lucky/shared/services'
import { getPrismaClient, errorLog, infoLog } from '@lucky/shared/utils'

// Everything users send the team lands in the dashboard's support inbox
// (/admin/support): `/feedback` submissions and the messages people post in
// the support server's help channel, next to the web bug reports.

const CONTEXT_MAX_LENGTH = 4000
const BACKFILL_MESSAGES_PER_CHANNEL = 100
const BACKFILL_MAX_THREADS = 50

let service: SupportReportService | null = null
function inbox(): SupportReportService {
    service ??= new SupportReportService()
    return service
}

/** Help channel in the support server, or undefined when the feature is off. */
export function supportHelpChannelId(): string | undefined {
    return process.env.SUPPORT_HELP_CHANNEL_ID?.trim() || undefined
}

export type FeedbackInboxEntry = {
    feedbackId: string
    guildId: string
    category: string
    text: string
    sentryEventId?: string
}

/** Mirrors a `/feedback` submission into the inbox. Best-effort: the feedback
 * row is already saved, so a failure here only logs. */
export async function recordFeedbackInInbox(
    entry: FeedbackInboxEntry,
): Promise<void> {
    try {
        await inbox().create({
            context: entry.text.slice(0, CONTEXT_MAX_LENGTH),
            guildId: entry.guildId,
            surface: 'bot',
            errorCategory: `feedback:${entry.category}`,
            correlationId: entry.sentryEventId,
            submissionKey: `feedback:${entry.feedbackId}`,
        })
    } catch (error) {
        errorLog({ message: 'support inbox: feedback mirror failed', error })
    }
}

/** True for a human message posted in the help channel or in one of its
 * threads (forum posts are threads whose parent is the forum). */
export function isHelpChannelMessage(message: Message): boolean {
    const helpId = supportHelpChannelId()
    if (!helpId || message.author.bot || message.system) return false
    if (message.channelId === helpId) return true
    return message.channel.isThread() && message.channel.parentId === helpId
}

function messageKey(message: Message): string {
    return `discord:${message.id}`
}

export function buildHelpMessageContext(message: Message): string {
    const author =
        message.member?.displayName ??
        message.author.globalName ??
        message.author.username
    const lines: string[] = []
    if (message.channel.isThread()) lines.push(`# ${message.channel.name}`)
    lines.push(`${author} (@${message.author.username}):`)
    if (message.content) lines.push(message.content)
    for (const attachment of message.attachments.values()) {
        lines.push(attachment.url)
    }
    lines.push(message.url)
    return lines.join('\n').slice(0, CONTEXT_MAX_LENGTH)
}

function hasBody(message: Message): boolean {
    return Boolean(message.content) || message.attachments.size > 0
}

/** Saves one help-channel message. Replays (same message id) are deduped by
 * the inbox's submission key. */
export async function recordHelpMessage(message: Message): Promise<void> {
    if (!hasBody(message)) return
    try {
        await inbox().create({
            context: buildHelpMessageContext(message),
            guildId: message.guildId ?? undefined,
            surface: 'discord',
            errorCategory: 'help-channel',
            submissionKey: messageKey(message),
            createdAt: message.createdAt,
        })
    } catch (error) {
        errorLog({
            message: 'support inbox: help message save failed',
            data: { messageId: message.id },
            error,
        })
    }
}

type MessageSource = {
    messages: {
        fetch(options: { limit: number }): Promise<Collection<string, Message>>
    }
}

async function collectHelpMessages(
    client: Client,
    helpId: string,
): Promise<Message[]> {
    const channel = await client.channels.fetch(helpId).catch(() => null)
    if (!channel) return []

    const sources: MessageSource[] = []
    if (
        channel.type === ChannelType.GuildForum ||
        channel.type === ChannelType.GuildMedia
    ) {
        const active = await channel.threads.fetchActive()
        const archived = await channel.threads
            .fetchArchived({ limit: BACKFILL_MAX_THREADS })
            .catch(() => null)
        sources.push(
            ...[
                ...active.threads.values(),
                ...(archived?.threads.values() ?? []),
            ].slice(0, BACKFILL_MAX_THREADS),
        )
    } else if (channel.isTextBased() && 'messages' in channel) {
        sources.push(channel)
    }

    const messages: Message[] = []
    for (const source of sources) {
        const batch = await source.messages
            .fetch({ limit: BACKFILL_MESSAGES_PER_CHANNEL })
            .catch(() => null)
        if (batch) messages.push(...batch.values())
    }
    return messages.filter(isHelpChannelMessage)
}

/** On boot, saves recent help-channel messages the bot missed while it was
 * offline (and, on the first run, the channel's history). */
export async function backfillHelpChannel(client: Client): Promise<void> {
    const helpId = supportHelpChannelId()
    if (!helpId) return
    try {
        const messages = (await collectHelpMessages(client, helpId)).filter(
            hasBody,
        )
        if (messages.length === 0) return

        const existing = await getPrismaClient().supportReport.findMany({
            where: { submissionKey: { in: messages.map(messageKey) } },
            select: { submissionKey: true },
        })
        const seen = new Set(existing.map((row) => row.submissionKey))
        const missing = messages.filter((m) => !seen.has(messageKey(m)))
        for (const message of missing) {
            await recordHelpMessage(message)
        }
        infoLog({
            message: 'support inbox: help channel backfill done',
            data: { scanned: messages.length, saved: missing.length },
        })
    } catch (error) {
        errorLog({ message: 'support inbox: help backfill failed', error })
    }
}
