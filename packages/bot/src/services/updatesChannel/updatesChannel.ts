import {
    ChannelType,
    EmbedBuilder,
    type Client,
    type Message,
    type NewsChannel,
    type TextChannel,
} from 'discord.js'
import { SUPPORT_GUILD_ID } from '@lucky/shared/constants'
import { errorLog, infoLog, warnLog } from '@lucky/shared/utils'
import { resolveBotVersion } from '../../utils/general/botVersion'
import { UPDATE_HIGHLIGHTS, type UpdateHighlight } from './highlights'

/**
 * Posts the product update for the running release to the support server's
 * announcements channel, once, and publishes it so every server that follows
 * the channel gets it in its own channel. Following is the server's choice
 * (Discord's Follow button), so this never posts into anyone else's server
 * directly and sends no DM (decisions/2026-06-18-in-bot-growth.md).
 *
 * Runs on boot, which is the end of a batch deploy. Idempotent: the footer
 * carries the entry's version and the last messages are checked for it, so a
 * restart or a rollback never posts twice.
 */

export const SITE_URL = 'https://lucky.lucassantana.tech'
const FOOTER_PREFIX = 'Lucky update'
const BRAND_COLOR = 0x9c27b0
const RECENT_MESSAGES_TO_CHECK = 25

function parseVersion(version: string): number[] | null {
    const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim())
    return match ? match.slice(1, 4).map(Number) : null
}

function compareVersions(a: number[], b: number[]): number {
    for (let i = 0; i < 3; i++) {
        if (a[i] !== b[i]) return a[i] - b[i]
    }
    return 0
}

/** Newest entry at or below the running version, or null. */
export function pickHighlight(
    running: string,
    entries: UpdateHighlight[] = UPDATE_HIGHLIGHTS,
): UpdateHighlight | null {
    const current = parseVersion(running)
    if (!current) return null
    let best: { entry: UpdateHighlight; parsed: number[] } | null = null
    for (const entry of entries) {
        const parsed = parseVersion(entry.version)
        if (!parsed || compareVersions(parsed, current) > 0) continue
        if (!best || compareVersions(parsed, best.parsed) > 0) {
            best = { entry, parsed }
        }
    }
    return best?.entry ?? null
}

export function footerFor(entry: UpdateHighlight): string {
    return `${FOOTER_PREFIX} · v${entry.version}`
}

export function buildUpdateEmbed(entry: UpdateHighlight): EmbedBuilder {
    const lines = [
        entry.summary,
        '',
        ...entry.highlights.slice(0, 5).map((line) => `• ${line}`),
        '',
        `[Open the web player](${SITE_URL}) · [Add Lucky to a server](${SITE_URL}/invite)`,
    ]
    const embed = new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle(entry.title)
        .setURL(SITE_URL)
        .setDescription(lines.join('\n'))
        .setFooter({ text: footerFor(entry) })
        .setTimestamp()
    if (entry.imageUrl) embed.setImage(entry.imageUrl)
    return embed
}

type UpdatesChannel = TextChannel | NewsChannel

/** UPDATES_CHANNEL_ID when set, otherwise the support server channel whose
 * name contains "announcements". Null when the bot cannot see one. */
export async function resolveUpdatesChannel(
    client: Client,
): Promise<UpdatesChannel | null> {
    const explicitId = process.env.UPDATES_CHANNEL_ID?.trim()
    if (explicitId) {
        const channel = await client.channels
            .fetch(explicitId)
            .catch(() => null)
        return isUpdatesChannel(channel) ? channel : null
    }
    const guild = client.guilds.cache.get(SUPPORT_GUILD_ID)
    if (!guild) return null
    const channel = guild.channels.cache.find(
        (c) => isUpdatesChannel(c) && c.name.includes('announcements'),
    )
    return isUpdatesChannel(channel) ? channel : null
}

function isUpdatesChannel(channel: unknown): channel is UpdatesChannel {
    const type = (channel as { type?: unknown } | null)?.type
    return (
        type === ChannelType.GuildAnnouncement || type === ChannelType.GuildText
    )
}

async function alreadyPosted(
    channel: UpdatesChannel,
    botId: string,
    footer: string,
): Promise<boolean> {
    const recent = await channel.messages.fetch({
        limit: RECENT_MESSAGES_TO_CHECK,
    })
    return recent.some(
        (message: Message) =>
            message.author.id === botId &&
            message.embeds.some((embed) => embed.footer?.text === footer),
    )
}

export async function postReleaseUpdate(client: Client): Promise<void> {
    if (process.env.UPDATES_CHANNEL_ENABLED === 'false') return
    try {
        const version = resolveBotVersion()
        const entry = version ? pickHighlight(version) : null
        if (!entry) return

        const channel = await resolveUpdatesChannel(client)
        const botId = client.user?.id
        if (!channel || !botId) return

        const footer = footerFor(entry)
        if (await alreadyPosted(channel, botId, footer)) return

        const message = await channel.send({
            embeds: [buildUpdateEmbed(entry)],
            allowedMentions: { parse: [] },
        })

        if (channel.type === ChannelType.GuildAnnouncement) {
            await message.crosspost()
            infoLog({
                message: 'updates channel: posted and published',
                data: { version: entry.version },
            })
        } else {
            warnLog({
                message:
                    'updates channel: posted, but the channel is plain text, so followers cannot receive it. Convert it to an Announcement channel.',
                data: { version: entry.version, channelId: channel.id },
            })
        }
    } catch (error) {
        errorLog({ message: 'updates channel: post failed', error })
    }
}
