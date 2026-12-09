import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    escapeMarkdown,
    type Message,
    type Client,
    type Guild,
    type SendableChannels,
    type VoiceState,
} from 'discord.js'
import { EmbedBuilder } from '@discordjs/builders'
import type { TFunction } from 'i18next'
import { COLOR } from '@lucky/shared/constants'
import { redisClient } from '@lucky/shared/services'
import { errorLog, getPrismaClient, telemetryLog } from '@lucky/shared/utils'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { resolveGuildQueue } from '../musicManagement/queueResolver'
import { musicSessionSnapshotService } from '../musicRecommendation/sessionSnapshots'
import { hasPendingPlayInGuild } from '../onboarding/playOnVoiceJoin'
import { sanitizeCardText } from '@lucky/shared/services/render/recapCovers'
import type { CustomClient } from '../../types'
import { getServerPlaylist, type ServerPlaylistTrack } from './serverPlaylist'
import {
    renderServerPlaylistCard,
    SERVER_PLAYLIST_FILE_NAME,
    unescapeMarkdown,
} from './serverPlaylistCard'

/** Plays the playlist in its ranked order, the one the card lists. */
export const SERVER_PLAYLIST_BUTTON_ID = 'server_playlist'
/** Plays the same songs shuffled. */
export const SERVER_PLAYLIST_SHUFFLE_BUTTON_ID = 'server_playlist:shuffle'

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS
/**
 * The playlist is the guild's last 30 days, so it is offered once in that
 * span: a daily offer repeated the same "monthly" list every few days.
 */
export const OFFER_COOLDOWN_MS = 30 * DAY_MS
/**
 * Wait after the join before offering: whoever joins to play something types
 * /play in this time, and the offer would only be in the way.
 */
export const OFFER_DELAY_MS = 20 * 1000
/**
 * An unclicked offer loses its button after this, so a stale offer cannot
 * start a playlist hours later. Edited, never deleted: deleting messages is a
 * gated destructive interaction here.
 */
export const OFFER_TTL_MS = 15 * MINUTE_MS
/** Fewer favorites than this is not a playlist yet. */
export const MIN_PLAYLIST_TRACKS = 5
/** A guild without enough favorites is not queried again for this long. */
const NOT_ENOUGH_RECHECK_MS = 60 * MINUTE_MS
const REDIS_PREFIX = 'server_playlist_offer:'
const NAME_LIMIT = 60

export type OfferOutcome =
    | 'sent'
    | 'not_a_join'
    | 'bot_busy'
    | 'left_voice'
    | 'pending_play'
    | 'resume_offered'
    | 'recap_off'
    | 'not_enough_tracks'
    | 'already_offered'
    | 'no_channel'
    | 'failed'

// Memory side of the offer cap: the only one when Redis is down, and a cheap
// first check when it is up. A restart forgets it; Redis does not.
const offeredAt = new Map<string, number>()
const notEnoughAt = new Map<string, number>()
const scheduled = new Set<string>()

/** Test hook: forget every guild. */
export function resetServerPlaylistOfferState(): void {
    offeredAt.clear()
    notEnoughAt.clear()
    scheduled.clear()
}

/** Claims the guild's single offer of the month; false when it was used. */
export async function claimOffer(
    guildId: string,
    now = Date.now(),
): Promise<boolean> {
    const last = offeredAt.get(guildId)
    if (last !== undefined && now - last < OFFER_COOLDOWN_MS) return false
    if (redisClient.isHealthy()) {
        const claimed = await redisClient.setNxPx(
            `${REDIS_PREFIX}${guildId}`,
            String(now),
            OFFER_COOLDOWN_MS,
        )
        // setNxPx is false both for "already claimed" and for a failed
        // command. Only a key that is really there means the offer is used.
        if (!claimed && (await redisClient.get(`${REDIS_PREFIX}${guildId}`))) {
            offeredAt.set(guildId, now)
            return false
        }
    }
    offeredAt.set(guildId, now)
    return true
}

/** Gives the offer back when it could not be posted. */
async function releaseOffer(guildId: string): Promise<void> {
    offeredAt.delete(guildId)
    if (redisClient.isHealthy()) {
        await redisClient.del(`${REDIS_PREFIX}${guildId}`)
    }
}

/**
 * Track and artist names are untrusted: one line, no invisible or bidi
 * controls, no markdown, bounded. Titles are stored already escaped by the
 * /play hydration, so they are unescaped first to avoid double backslashes.
 */
function safeName(name: string): string {
    const oneLine = sanitizeCardText(unescapeMarkdown(name)).replace(
        /[\r\n]+/g,
        ' ',
    )
    const clipped =
        oneLine.length > NAME_LIMIT
            ? `${oneLine.slice(0, NAME_LIMIT - 1)}…`
            : oneLine
    return escapeMarkdown(clipped)
}

/** "01", "02"…: the list lines up in Discord's proportional font. */
function rank(i: number): string {
    return String(i + 1).padStart(2, '0')
}

/**
 * The playlist as a numbered tracklist, in the order the ▶️ button plays it,
 * with each song's 👍. The card image, when it rendered, is the embed's image.
 */
export function buildServerPlaylistEmbed(
    tracks: ServerPlaylistTrack[],
    t: TFunction,
    guild?: { name: string; iconURL?: () => string | null },
    withCard = false,
): EmbedBuilder {
    const list = tracks.map((track, i) => {
        const likes = track.likes > 0 ? ` · 👍 ${track.likes}` : ''
        return `\`${rank(i)}\` **${safeName(track.title)}** · ${safeName(track.author)}${likes}`
    })
    const embed = new EmbedBuilder()
        .setColor(COLOR.LUCKY_PURPLE)
        .setTitle(t('music.serverPlaylist.title'))
        .setDescription(
            [t('music.serverPlaylist.body'), '', ...list].join('\n'),
        )
        .setFooter({ text: `Lucky · ${t('music.serverPlaylist.footer')}` })
    if (guild) {
        const icon = guild.iconURL?.() ?? undefined
        embed.setAuthor({
            name: sanitizeCardText(guild.name, 256),
            ...(icon ? { iconURL: icon } : {}),
        })
    }
    if (withCard) embed.setImage(`attachment://${SERVER_PLAYLIST_FILE_NAME}`)
    return embed
}

export function buildServerPlaylistRow(
    t: TFunction,
): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(SERVER_PLAYLIST_BUTTON_ID)
            .setLabel(t('music.serverPlaylist.button'))
            .setEmoji('▶️')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(SERVER_PLAYLIST_SHUFFLE_BUTTON_ID)
            .setLabel(t('music.serverPlaylist.shuffleButton'))
            .setEmoji('🔀')
            .setStyle(ButtonStyle.Secondary),
    )
}

type PlaylistGuild = {
    id: string
    name: string
    iconURL?: () => string | null
}

/**
 * The playlist message: the card image (when the render sidecar answers),
 * the numbered tracklist and, for the offer, the play buttons.
 */
export async function buildServerPlaylistMessage(
    guild: PlaylistGuild,
    tracks: ServerPlaylistTrack[],
    t: TFunction,
    { buttons }: { buttons: boolean },
    render: typeof renderServerPlaylistCard = renderServerPlaylistCard,
): Promise<{
    embeds: EmbedBuilder[]
    components: ActionRowBuilder<ButtonBuilder>[]
    files: AttachmentBuilder[]
}> {
    const card = await render(guild, tracks, t)
    return {
        embeds: [buildServerPlaylistEmbed(tracks, t, guild, card !== null)],
        components: buttons ? [buildServerPlaylistRow(t)] : [],
        files: card
            ? [new AttachmentBuilder(card, { name: SERVER_PLAYLIST_FILE_NAME })]
            : [],
    }
}

type PlaylistMessage = Awaited<ReturnType<typeof buildServerPlaylistMessage>>

/**
 * Sends the message, and again without the card when that fails: a channel
 * that lets the bot write but not attach files still gets the tracklist.
 */
export async function sendWithCardFallback<T>(
    send: (content: PlaylistMessage) => Promise<T>,
    message: PlaylistMessage,
): Promise<T> {
    try {
        return await send(message)
    } catch (error) {
        if (message.files.length === 0) throw error
        const embeds = message.embeds.map((embed) =>
            new EmbedBuilder(embed.toJSON()).setImage(null),
        )
        return send({ ...message, embeds, files: [] })
    }
}

function botIsIdle(client: Client, guild: Guild): boolean {
    if (guild.members.me?.voice?.channelId) return false
    const { queue } = resolveGuildQueue(client as CustomClient, guild.id)
    return !queue || queue.deleted || (!queue.currentTrack && queue.isEmpty())
}

async function recapChannelOf(guildId: string): Promise<string | null> {
    const settings = await getPrismaClient().guildSettings.findUnique({
        where: { guildId },
        select: { recapChannelId: true },
    })
    return settings?.recapChannelId ?? null
}

function recentlyIn(
    map: Map<string, number>,
    guildId: string,
    now: number,
    windowMs: number,
): boolean {
    const at = map.get(guildId)
    return at !== undefined && now - at < windowMs
}

type ReadyOffer = {
    channel: SendableChannels
    tracks: ServerPlaylistTrack[]
}

/** Every check before the claim; an outcome string means "not now". */
async function readyToOffer(
    client: Client,
    guild: Guild,
    memberId: string,
    now: number,
): Promise<ReadyOffer | OfferOutcome> {
    const guildId = guild.id
    if (!guild.members.cache.get(memberId)?.voice?.channelId) {
        return 'left_voice'
    }
    if (!botIsIdle(client, guild)) return 'bot_busy'
    if (hasPendingPlayInGuild(guildId)) return 'pending_play'
    if (recentlyIn(offeredAt, guildId, now, OFFER_COOLDOWN_MS))
        return 'already_offered'
    if (recentlyIn(notEnoughAt, guildId, now, NOT_ENOUGH_RECHECK_MS)) {
        return 'not_enough_tracks'
    }

    const channelId = await recapChannelOf(guildId)
    if (!channelId) return 'recap_off'
    if (await musicSessionSnapshotService.getSnapshot(guildId)) {
        return 'resume_offered'
    }

    const tracks = await getServerPlaylist(guildId, new Date(now))
    if (tracks.length < MIN_PLAYLIST_TRACKS) {
        notEnoughAt.set(guildId, now)
        return 'not_enough_tracks'
    }

    const channel = guild.channels.cache.get(channelId)
    if (!channel?.isSendable()) return 'no_channel'
    return { channel, tracks }
}

/**
 * Offers the server playlist to a guild whose member is in voice with the bot
 * idle. Posts in the recap channel: it is where the guild uses the bot, and a
 * guild that turned the recap off gets no offer either. At most once every 30 days
 * per guild, never while a pending /play or a "continue where you left off" button
 * is waiting. The button expires after 15 minutes.
 */
export async function offerServerPlaylist(
    client: Client,
    guild: Guild,
    memberId: string,
    now = Date.now(),
): Promise<OfferOutcome> {
    const guildId = guild.id
    try {
        const ready = await readyToOffer(client, guild, memberId, now)
        if (typeof ready === 'string') return ready
        const { channel, tracks } = ready
        const t = await translatorForInteraction({ guildId, guild })
        if (!(await claimOffer(guildId, now))) return 'already_offered'

        let message: Message
        try {
            message = await sendWithCardFallback<Message>(
                (content) =>
                    channel.send({
                        ...content,
                        allowedMentions: { parse: [] },
                    }),
                await buildServerPlaylistMessage(guild, tracks, t, {
                    buttons: true,
                }),
            )
        } catch (error) {
            await releaseOffer(guildId)
            throw error
        }
        const cleanup = setTimeout(() => {
            void message.edit({ components: [] }).catch(() => undefined)
        }, OFFER_TTL_MS)
        cleanup.unref?.()
        telemetryLog('server_playlist', {
            guildId,
            kind: 'offered',
            tracks: String(tracks.length),
        })
        return 'sent'
    } catch (error) {
        errorLog({
            message: 'server playlist: offer failed',
            error,
            data: { guildId },
        })
        return 'failed'
    }
}

/**
 * A member went from no voice channel to one: after a short wait, offer the
 * playlist if the bot is still idle. One wait per guild at a time.
 */
export function handleServerPlaylistVoiceJoin(
    client: Client,
    oldState: Pick<VoiceState, 'channelId'>,
    newState: VoiceState,
    delayMs = OFFER_DELAY_MS,
): OfferOutcome | 'scheduled' {
    if (oldState.channelId || !newState.channelId) return 'not_a_join'
    if (newState.member?.user?.bot) return 'not_a_join'
    const guild = newState.guild
    if (scheduled.has(guild.id)) return 'already_offered'
    if (recentlyIn(offeredAt, guild.id, Date.now(), OFFER_COOLDOWN_MS)) {
        return 'already_offered'
    }
    if (!botIsIdle(client, guild)) return 'bot_busy'
    scheduled.add(guild.id)
    const timer = setTimeout(() => {
        scheduled.delete(guild.id)
        void offerServerPlaylist(client, guild, newState.id)
    }, delayMs)
    timer.unref?.()
    return 'scheduled'
}

export function setupServerPlaylistOffer(client: Client): void {
    client.on('voiceStateUpdate', (oldState, newState) => {
        handleServerPlaylistVoiceJoin(client, oldState, newState)
    })
}
