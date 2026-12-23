import { QueueRepeatMode, type Track, type GuildQueue } from 'discord-player'
import { EmbedBuilder, escapeMarkdown, type Message } from 'discord.js'
import type { TFunction } from 'i18next'
import { LRUCache } from 'lru-cache'
import { debugLog, warnLog } from '@lucky/shared/utils'
import { getAutoplayCount } from '../../utils/music/autoplayManager'
import { constants } from '@lucky/shared/config'
import {
    createNowPlayingButtons,
    type NowPlayingButtonLabels,
} from '../../utils/music/buttonComponents'
import {
    capitalizeFirst,
    escapeTitleBrackets,
    escapeTrackText,
    hasKnownDuration,
} from '../../utils/music/nowPlayingEmbed'
import { inaudibleLine } from '../../utils/music/audibility'
import { MUSIC_ACTION_STYLE } from '../../utils/music/musicActionStyle'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import type { QueueMetadata } from '../../types/QueueMetadata'
import {
    describeWhyPlayed,
    readWhyPlayed,
} from '../../services/musicRecommendation/autoplay/whyPlayed'
import { getSkipReasonEmojis } from '../../utils/music/skipReasonMap'
import { clearLastFmTrackTiming } from './lastfmScrobbler'

/**
 * Track which guilds have logged a skip-reason prefill failure in this session.
 * Used to emit a ONCE-per-guild warning (not per-emoji spam) when emoji reactions fail.
 */
const prefillFailureLoggedGuilds = new Set<string>()

const DISCORD_API_ERROR_CODE_RE = /\b(\d{5})\b/

type SongInfoMessage = {
    messageId: string
    channelId: string
    /** Set once the panel shows this track; unset on a bare /play reply. */
    trackUrl?: string
    isAutoplay?: boolean
    /**
     * The message is a /play reply. Discord keeps "X used /play <query>" on
     * top of it, so it may only ever show the track that /play asked for.
     */
    fromCommandReply?: boolean
}

/**
 * Manages per-guild now-playing message state with automatic TTL + explicit cleanup
 * on guild lifecycle events (guildDelete, channelDelete).
 */
class TrackNowPlayingState {
    // Six hours, not thirty minutes: a long mix or a long pause used to
    // outlive the entry, and the next track then posted a second panel
    // while the first kept its buttons.
    private readonly songInfoMessages = new LRUCache<string, SongInfoMessage>({
        max: 5000,
        ttl: 6 * 60 * 60 * 1000,
    })

    registerNowPlayingMessage(
        guildId: string,
        messageId: string,
        channelId: string,
        trackUrl?: string,
        isAutoplay?: boolean,
        fromCommandReply?: boolean,
    ): void {
        this.songInfoMessages.set(guildId, {
            messageId,
            channelId,
            trackUrl,
            isAutoplay,
            fromCommandReply,
        })
    }

    getSongInfoMessage(guildId: string): SongInfoMessage | undefined {
        return this.songInfoMessages.get(guildId)
    }

    deleteSongInfoMessage(guildId: string): void {
        this.songInfoMessages.delete(guildId)
    }

    cleanupGuild(guildId: string): void {
        this.songInfoMessages.delete(guildId)
        clearPanelTimers(guildId)
        clearLastFmTrackTiming(guildId)
        debugLog({
            message: 'Cleaned up now-playing state for guild',
            data: { guildId },
        })
    }
}

const trackNowPlayingState = new TrackNowPlayingState()

/**
 * Log a skip-reason emoji prefill failure for a guild (once per session).
 * Prevents per-emoji spam by tracking which guilds have already logged.
 */
function logEmojiPrefillFailure(guildId: string, error: unknown): void {
    if (prefillFailureLoggedGuilds.has(guildId)) {
        return
    }
    prefillFailureLoggedGuilds.add(guildId)
    const errorCode = extractErrorCode(error)
    warnLog({
        message: 'Failed to prefill skip-reason emojis on now-playing message',
        error,
        data: { guildId, errorCode },
    })
}

/**
 * Extract Discord API error code from an error object if present.
 * Used for diagnosing prefill failures (e.g., 50013 = Missing Permissions).
 */
function extractErrorCode(error: unknown): number | string | undefined {
    if (error instanceof Error) {
        // discord.js errors have a code property
        const discordError = error as unknown as { code?: number | string }
        if (discordError.code) return discordError.code
        // Try to extract from error message (e.g., "50013")
        const match = DISCORD_API_ERROR_CODE_RE.exec(error.message)
        if (match) return match[1]
    }
    return undefined
}

/**
 * Register an existing message as the "now playing" display for a guild.
 * Used by the /play command to pre-register its interaction reply so that
 * the playerStart handler edits it (with buttons) instead of sending a
 * duplicate "Now Playing" message.
 */
export function registerNowPlayingMessage(
    guildId: string,
    messageId: string,
    channelId: string,
    trackUrl?: string,
    isAutoplay?: boolean,
    fromCommandReply?: boolean,
): void {
    trackNowPlayingState.registerNowPlayingMessage(
        guildId,
        messageId,
        channelId,
        trackUrl,
        isAutoplay,
        fromCommandReply,
    )
}

export function getSongInfoMessage(
    guildId: string,
): SongInfoMessage | undefined {
    return trackNowPlayingState.getSongInfoMessage(guildId)
}

/**
 * True when `messageId` already shows the panel for a track. /play uses it
 * so its late "added to queue" edit does not paint over the live panel.
 */
export function isNowPlayingPanelRendered(
    guildId: string,
    messageId: string,
): boolean {
    const panel = getSongInfoMessage(guildId)
    return panel?.messageId === messageId && Boolean(panel.trackUrl)
}

export function deleteSongInfoMessage(guildId: string): void {
    trackNowPlayingState.deleteSongInfoMessage(guildId)
}

export function cleanupGuildState(guildId: string): void {
    for (const key of unwritableChannels) {
        if (key.startsWith(`${guildId}:`)) unwritableChannels.delete(key)
    }
    trackNowPlayingState.cleanupGuild(guildId)
}

/**
 * The readable "why it played" line under the title, only on autoplay picks.
 * A pick restored from before this line existed says it was autoplay.
 */
function whyPlayedLine(track: Track, t: TFunction): string {
    const metadata = (track.metadata ?? {}) as { recommendationWhy?: unknown }
    const why = readWhyPlayed(metadata.recommendationWhy) ?? {
        kind: 'autoplay' as const,
    }
    return `\n-# ${escapeMarkdown(describeWhyPlayed(t, why))}`
}

async function prefillSkipReasonReactions(
    message: { react: (emoji: string) => Promise<unknown> },
    guildId: string,
    skipReasonEmojis: string[],
): Promise<{ successCount: number; attemptedCount: number }> {
    let successCount = 0
    const attemptedCount = skipReasonEmojis.length
    for (const emoji of skipReasonEmojis) {
        try {
            await message.react(emoji)
            successCount++
        } catch (error) {
            logEmojiPrefillFailure(guildId, error)
        }
    }
    return { successCount, attemptedCount }
}

/**
 * The skip-reason reactions only mean something on an autoplay pick. When the
 * reused message moves on to a requested track, take the bot's own reactions
 * back off (removing its own needs no permission).
 */
async function clearOwnReactions(
    message: Message,
    guildId: string,
): Promise<void> {
    const own = [...(message.reactions?.cache?.values() ?? [])].filter(
        (reaction) => reaction.me,
    )
    await Promise.all(
        own.map((reaction) =>
            // The whole reaction, listeners' votes included, needs Manage
            // Messages; without it, at least take the bot's own back.
            reaction
                .remove()
                .catch(() => reaction.users.remove())
                .catch((error: unknown) => {
                    debugLog({
                        message: 'Failed to remove skip-reason reaction',
                        error,
                        data: { guildId },
                    })
                }),
        ),
    )
}

function logPartialEmojiPrefill(
    guildId: string,
    successCount: number,
    attemptedCount: number,
): void {
    if (successCount === 0 || successCount >= attemptedCount) return
    debugLog({
        message: 'Partial emoji prefill: some emojis failed to react',
        data: { guildId, successCount, attemptedCount },
    })
}

/**
 * Try to edit the previous now-playing message in place instead of sending a
 * new one. Returns true on success (caller should stop); false means the
 * cached message is gone/stale and the caller should fall back to sending.
 */
async function tryUpdateExistingNowPlayingMessage(
    queue: GuildQueue,
    channel: NonNullable<QueueMetadata['channel']>,
    previousMessage: SongInfoMessage,
    opts: {
        embed: EmbedBuilder
        track: Track
        isAutoplay: boolean
        skipReasonEmojis: string[]
        labels: NowPlayingButtonLabels
    },
): Promise<boolean> {
    const { embed, track, isAutoplay, skipReasonEmojis, labels } = opts
    try {
        const message = await channel.messages.fetch(previousMessage.messageId)
        await message.edit({
            content: null,
            embeds: [embed],
            components: createNowPlayingButtons(queue, labels),
        })
        if (!isAutoplay) await clearOwnReactions(message, queue.guild.id)
        const { successCount, attemptedCount } =
            await prefillSkipReasonReactions(
                message,
                queue.guild.id,
                skipReasonEmojis,
            )
        logPartialEmojiPrefill(queue.guild.id, successCount, attemptedCount)
        // Refresh the cached trackUrl — the message is reused but now points
        // at a new track, so skip-reason reactions must resolve to it, not
        // the previous track's recommendation.
        registerNowPlayingMessage(
            queue.guild.id,
            previousMessage.messageId,
            channel.id,
            track.url,
            isAutoplay,
            previousMessage.fromCommandReply,
        )
        debugLog({
            message: 'Updated now playing message in channel',
            data: {
                guildId: queue.guild.id,
                trackTitle: track.title,
                isAutoplay,
            },
        })
        return true
    } catch (error) {
        debugLog({
            message: 'Failed to update existing now playing message',
            error,
            data: {
                guildId: queue.guild.id,
                messageId: previousMessage.messageId,
            },
        })
        deleteSongInfoMessage(queue.guild.id)
        return false
    }
}

function leavesCommandReply(previous: SongInfoMessage, track: Track): boolean {
    return Boolean(
        previous.fromCommandReply &&
        previous.trackUrl &&
        previous.trackUrl !== track.url,
    )
}

// Messages after the controls before they count as out of sight mid-song.
const BURIED_AFTER = 3
// On a track change any message under the controls is enough: the new
// track brings them back to the bottom, so they are always the last message.
const BURIED_ON_TRACK_CHANGE = 1

async function isBuried(
    channel: NonNullable<QueueMetadata['channel']>,
    messageId: string,
    after = BURIED_AFTER,
): Promise<boolean> {
    try {
        const newer = await channel.messages.fetch({
            after: messageId,
            limit: after,
        })
        return newer.size >= after
    } catch {
        return false
    }
}

// Edits, never deletes: the old message stays as history, only its buttons
// go, so there is still one set of controls in the channel. False when the
// buttons could not be removed, so the caller must not post a second copy.
async function removeButtonsQuietly(
    channel: NonNullable<QueueMetadata['channel']>,
    messageId: string,
): Promise<boolean> {
    try {
        const message = await channel.messages.fetch(messageId)
        await message.edit({ components: [] })
        return true
    } catch (error) {
        debugLog({
            message: 'Failed to remove buttons from buried now playing message',
            error,
            data: { messageId },
        })
        return false
    }
}

/**
 * Takes an old panel out of the chat once a fresh one is posted below it:
 * deleted, so the channel is not left with a trail of dead "now playing"
 * cards (the bot can always delete its own messages). If the delete fails,
 * its buttons go instead. False when neither worked, so the caller must not
 * post a second copy of the controls.
 */
async function retireOldPanel(
    channel: NonNullable<QueueMetadata['channel']>,
    messageId: string,
): Promise<boolean> {
    try {
        const message = await channel.messages.fetch(messageId)
        await message.delete()
        return true
    } catch (error) {
        debugLog({
            message: 'Failed to delete old now playing message',
            error,
            data: { messageId },
        })
        return removeButtonsQuietly(channel, messageId)
    }
}

/**
 * One line under the card, no more: who asked for the track, or that it is an
 * autoplay pick and how many are left. Acceptance rate, album position and
 * the stream fallback used to sit here too; the panel read as a status dump
 * (feedback 11/12: "it looks old"), so they left.
 */
async function buildNowPlayingFooter(
    queue: GuildQueue,
    track: Track,
    isAutoplay: boolean,
    t: TFunction,
): Promise<string> {
    if (isAutoplay) {
        const autoplayCount = await getAutoplayCount(queue.guild.id)
        return [
            t('music.messages.autoplay'),
            t('music.messages.autoplayCount', {
                count: autoplayCount ?? 0,
                max: constants.MAX_AUTOPLAY_TRACKS ?? 50,
            }),
        ].join(' · ')
    }
    if (track.requestedBy) {
        return capitalizeFirst(
            t('music.messages.requestedBy', {
                user: track.requestedBy.username,
            }),
        )
    }
    return ''
}

/** Longest next-up title kept on the panel. */
const NEXT_TITLE_LIMIT = 80

function nextUpLine(queue: GuildQueue, t: TFunction): string {
    const upcoming = queue.tracks.toArray?.() ?? []
    const next = upcoming[0]
    if (next) {
        const raw = next.title || t('music.messages.unknownTrack')
        const title = escapeTitleBrackets(
            raw.length > NEXT_TITLE_LIMIT
                ? `${raw.slice(0, NEXT_TITLE_LIMIT - 1)}…`
                : raw,
        )
        const rest = upcoming.length - 1
        return rest > 0
            ? t('music.panel.nextUpMore', { track: title, count: rest })
            : t('music.panel.nextUp', { track: title })
    }
    if (queue.repeatMode === QueueRepeatMode.AUTOPLAY) {
        return t('music.panel.autoplayNext')
    }
    return t('music.panel.nothingNext')
}

function thumbnailOf(track: Track): string | null {
    const url = track.thumbnail
    return typeof url === 'string' && /^https?:\/\//.test(url) ? url : null
}

/** Discord caps embed titles at 256 UTF-16 units (discord.js checks .length). */
const TITLE_LIMIT = 256

/** Cuts a long title with "…", whole code points only, so an emoji is never split. */
function fitTitle(raw: string): string {
    if (raw.length <= TITLE_LIMIT) return raw
    let out = ''
    for (const char of raw) {
        if (out.length + char.length > TITLE_LIMIT - 1) break
        out += char
    }
    return `${out}…`
}

/**
 * When the playing track ends, as a Discord relative timestamp ("in 2
 * minutes"): each client counts it down on its own, so the card looks alive
 * without one extra edit. Null while paused or when the length is unknown.
 */
function endsAtLine(
    queue: GuildQueue,
    track: Track,
    t: TFunction,
): string | null {
    if (queue.node.isPaused()) return null
    const duration = track.durationMS
    if (typeof duration !== 'number' || duration <= 0) return null
    const played = queue.node.playbackTime
    const elapsed =
        typeof played === 'number' && Number.isFinite(played) ? played : 0
    const remaining = duration - elapsed
    if (remaining <= 0) return null
    const endsAt = Math.round((Date.now() + remaining) / 1000)
    return t('music.panel.endsAt', {
        time: `<t:${endsAt}:R>`,
        interpolation: { escapeValue: false },
    })
}

/**
 * "Artist · 3:30 · ends in 3 minutes" under the title. The title itself is
 * the embed title, so it reads big and links to the source.
 */
function artistLine(queue: GuildQueue, track: Track, t: TFunction): string {
    const parts = [
        escapeTrackText(track.author || t('music.messages.unknownArtist')),
    ]
    if (hasKnownDuration(track.duration)) parts.push(track.duration)
    const ends = endsAtLine(queue, track, t)
    if (ends) parts.push(ends)
    return parts.join(' · ')
}

/** The bot's own avatar (the cat), so the card carries the brand. */
function botAvatarOf(queue: GuildQueue): string | undefined {
    try {
        return queue.guild.client?.user?.displayAvatarURL() ?? undefined
    } catch {
        return undefined
    }
}

/**
 * The panel: what is playing as a big title over a full-width cover, whether
 * it is paused, and what comes next, so the card answers "what is this and
 * what's after it" without a /queue. Colored like every other now-playing
 * reply (#2998).
 */
async function buildNowPlayingEmbed(
    queue: GuildQueue,
    track: Track,
    isAutoplay: boolean,
    t: TFunction,
): Promise<EmbedBuilder> {
    const style = MUSIC_ACTION_STYLE.nowPlaying
    const isPaused = queue.node.isPaused()
    const heading = isPaused
        ? `⏸️ ${t('music.panel.paused')}`
        : `${style.emoji} ${t('music.messages.nowPlaying')}`
    const title = fitTitle(track.title || t('music.messages.unknownTrack'))
    const embed = new EmbedBuilder()
        .setColor(style.color)
        .setAuthor({ name: heading, iconURL: botAvatarOf(queue) })
        .setTitle(title)
        .setDescription(
            `${artistLine(queue, track, t)}${isAutoplay ? whyPlayedLine(track, t) : ''}\n\n⏭️ ${nextUpLine(queue, t)}${inaudibleLine(queue, t)}`,
        )
    if (typeof track.url === 'string' && /^https?:\/\//.test(track.url)) {
        embed.setURL(track.url)
    }
    const cover = thumbnailOf(track)
    if (cover) embed.setImage(cover)
    const footer = await buildNowPlayingFooter(queue, track, isAutoplay, t)
    if (footer) embed.setFooter({ text: footer })
    return embed
}

/** Panel button labels in the guild's language, for redraws outside this file. */
export async function panelLabelsForGuild(
    queue: GuildQueue,
): Promise<NowPlayingButtonLabels> {
    const t = await translatorForInteraction({
        guildId: queue.guild.id,
        guild: queue.guild,
    })
    return panelButtonLabels(t)
}

function panelButtonLabels(t: TFunction): NowPlayingButtonLabels {
    return {
        previous: t('music.panel.previous'),
        pause: t('music.panel.pause'),
        resume: t('music.panel.resume'),
        skip: t('music.panel.skip'),
        stop: t('music.panel.stop'),
        shuffle: t('music.panel.shuffle'),
        queue: t('music.panel.queue'),
        openPlayer: t('music.panel.openPlayer'),
        loop: {
            off: t('music.panel.loopOff'),
            track: t('music.panel.loopTrack'),
            queue: t('music.panel.loopQueue'),
            autoplay: t('music.panel.loopAutoplay'),
        },
    }
}

// Channels the bot cannot post in, keyed `guildId:channelId`: tried once, then
// skipped until the session ends (cleanupGuildState).
const unwritableChannels = new Set<string>()
const unwritableKey = (guildId: string, channelId: string): string =>
    `${guildId}:${channelId}`
const MISSING_ACCESS_CODES = new Set<number>([50001, 50013])

async function notifyRequesterOfMissingAccess(
    metadata: QueueMetadata,
    track: Track,
    t: TFunction,
    enabled: boolean,
): Promise<void> {
    if (!enabled) return
    try {
        const requester = track.requestedBy ?? metadata.requestedBy
        await requester?.send(t('music.messages.nowPlayingNoAccess'))
    } catch {
        // DMs may be closed; the warning log already records it
    }
}

// One send at a time per guild: two track starts at once would both see the
// same cached message as buried and each post a copy of the controls.
const sendChains = new Map<string, Promise<void>>()

function enqueueForGuild<T>(
    guildId: string,
    work: () => Promise<T>,
): Promise<T> {
    const run = (sendChains.get(guildId) ?? Promise.resolve()).then(work)
    const tail = run.then(
        () => undefined,
        () => undefined,
    )
    sendChains.set(guildId, tail)
    void tail.then(() => {
        if (sendChains.get(guildId) === tail) sendChains.delete(guildId)
    })
    return run
}

export function sendNowPlayingEmbed(
    queue: GuildQueue,
    track: Track,
    isAutoplay: boolean,
): Promise<void> {
    return enqueueForGuild(queue.guild.id, () =>
        sendNowPlayingEmbedNow(queue, track, isAutoplay),
    )
}

export type MovePanelResult = 'posted' | 'no_track' | 'no_access'

function panelChannel(
    queue: GuildQueue,
    known: QueueMetadata['channel'],
    channelId: string,
): NonNullable<QueueMetadata['channel']> | undefined {
    if (known?.id === channelId) return known
    return queue.guild.channels.cache.get(channelId) as
        NonNullable<QueueMetadata['channel']> | undefined
}

/**
 * `/control`: brings the live now-playing panel to the bottom of `channel`.
 * The new panel is posted first; only then does the old one lose its
 * buttons (it keeps its embed) and the queue's music channel become
 * `channel`, so later tracks update the panel here. When the post fails,
 * the old panel and channel stay as they were. Runs in the same per-guild
 * chain as track updates, so a track change cannot post a second panel
 * meanwhile, and the autoplay flag is read from the track it renders.
 */
export function moveNowPlayingPanel(
    queue: GuildQueue,
    channel: NonNullable<QueueMetadata['channel']>,
    isAutoplay: (track: Track) => boolean,
): Promise<MovePanelResult> {
    const guildId = queue.guild.id
    return enqueueForGuild(guildId, async () => {
        const track = queue.currentTrack
        if (!track) return 'no_track'
        const metadata = (queue.metadata ?? {}) as QueueMetadata
        if (!queue.metadata) queue.setMetadata(metadata)
        const previous = getSongInfoMessage(guildId)
        const previousChannel = metadata.channel
        const restore = () => {
            metadata.channel = previousChannel
            if (previous) {
                registerNowPlayingMessage(
                    guildId,
                    previous.messageId,
                    previous.channelId,
                    previous.trackUrl,
                    previous.isAutoplay,
                    previous.fromCommandReply,
                )
            }
        }

        metadata.channel = channel
        deleteSongInfoMessage(guildId)
        // Asked for here on purpose: try again even if an earlier post failed.
        unwritableChannels.delete(unwritableKey(guildId, channel.id))
        try {
            // /control answers the caller itself, so no DM to the requester.
            await sendNowPlayingEmbedNow(queue, track, isAutoplay(track), false)
        } catch (error) {
            restore()
            throw error
        }
        if (getSongInfoMessage(guildId)?.channelId !== channel.id) {
            restore()
            return 'no_access'
        }

        if (previous) {
            const oldChannel = panelChannel(
                queue,
                previousChannel,
                previous.channelId,
            )
            // If this fails the old buttons stay; they act on the same queue,
            // so they still work, they are just a second copy.
            if (oldChannel) {
                await retireOldPanel(oldChannel, previous.messageId)
            }
        }
        return 'posted'
    })
}

async function sendNowPlayingEmbedNow(
    queue: GuildQueue,
    track: Track,
    isAutoplay: boolean,
    notifyOnMissingAccess = true,
): Promise<void> {
    const metadata = queue.metadata as QueueMetadata | undefined
    if (!metadata?.channel) return
    if (
        unwritableChannels.has(
            unwritableKey(queue.guild.id, metadata.channel.id),
        )
    ) {
        return
    }

    const t = await translatorForInteraction({
        guildId: queue.guild.id,
        guild: queue.guild,
    })
    const embed = await buildNowPlayingEmbed(queue, track, isAutoplay, t)
    // Skip reasons tune autoplay, so only an autoplay pick asks for one.
    const skipReasonEmojis = isAutoplay ? getSkipReasonEmojis() : []
    const labels = panelButtonLabels(t)

    const previousMessage = getSongInfoMessage(queue.guild.id)
    const sameChannel =
        previousMessage && previousMessage.channelId === metadata.channel.id
    if (
        sameChannel &&
        leavesCommandReply(previousMessage, track) &&
        // A /play reply keeps "X used /play <query>" on top, so moving it to
        // another track reads as /play playing the wrong song (18/12: "kiss
        // of life sade" showing a Thalles e Júnior track 44 min later). Its
        // card stays on the asked track; the panel goes to a new message.
        (await removeButtonsQuietly(
            metadata.channel,
            previousMessage.messageId,
        ))
    ) {
        deleteSongInfoMessage(queue.guild.id)
    } else if (
        sameChannel &&
        (await isBuried(
            metadata.channel,
            previousMessage.messageId,
            BURIED_ON_TRACK_CHANGE,
        )) &&
        // Chat moved on: post the panel again at the bottom once the old
        // copy is gone, so only one message has controls. If neither the
        // delete nor the edit works, update the old message in place.
        (await retireOldPanel(metadata.channel, previousMessage.messageId))
    ) {
        deleteSongInfoMessage(queue.guild.id)
    } else if (sameChannel) {
        const updated = await tryUpdateExistingNowPlayingMessage(
            queue,
            metadata.channel,
            previousMessage,
            { embed, track, isAutoplay, skipReasonEmojis, labels },
        )
        if (updated) return
    }

    let message: Message
    try {
        message = await metadata.channel.send({
            embeds: [embed],
            components: createNowPlayingButtons(queue, labels),
        })
    } catch (error) {
        const code = extractErrorCode(error)
        if (code === undefined || !MISSING_ACCESS_CODES.has(Number(code))) {
            throw error
        }
        unwritableChannels.add(
            unwritableKey(queue.guild.id, metadata.channel.id),
        )
        warnLog({
            message:
                'Now playing message skipped: bot cannot write to the music channel',
            data: {
                guildId: queue.guild.id,
                channelId: metadata.channel.id,
                errorCode: code,
            },
        })
        await notifyRequesterOfMissingAccess(
            metadata,
            track,
            t,
            notifyOnMissingAccess,
        )
        return
    }

    const { successCount, attemptedCount } = await prefillSkipReasonReactions(
        message,
        queue.guild.id,
        skipReasonEmojis,
    )

    registerNowPlayingMessage(
        queue.guild.id,
        message.id,
        metadata.channel.id,
        track.url,
        isAutoplay,
    )
    markPanelPosted(queue.guild.id, metadata.channel.id)

    // Log first-message diagnostic: track successful vs attempted emoji prefills
    debugLog({
        message: 'Sent now playing message to channel',
        data: {
            guildId: queue.guild.id,
            trackTitle: track.title,
            isAutoplay,
            emojiPrefill: {
                successCount,
                attemptedCount,
                allSuccessful: successCount === attemptedCount,
            },
        },
    })
}

// Redraws of the panel within this window collapse into one edit: a playlist
// add fires one event per track, and a pause fires its event right before
// the button handler redraws the panel itself.
const REFRESH_DEBOUNCE_MS = 1_000
const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>()

function cancelScheduledRefresh(guildId: string): void {
    const timer = refreshTimers.get(guildId)
    if (timer) clearTimeout(timer)
    refreshTimers.delete(guildId)
}

/**
 * Redraws the panel in place for the track playing now: pause state, the
 * repeat mode and what comes next. Never moves or reposts it. False when
 * there is no panel for the current track or the edit failed.
 */
export function refreshNowPlayingPanel(queue: GuildQueue): Promise<boolean> {
    const guildId = queue.guild.id
    cancelScheduledRefresh(guildId)
    return enqueueForGuild(guildId, async () => {
        const panel = getSongInfoMessage(guildId)
        const track = queue.currentTrack
        // A bare /play reply (no trackUrl yet) is left to playerStart.
        if (!panel?.trackUrl || !track || panel.trackUrl !== track.url) {
            return false
        }
        const metadata = queue.metadata as QueueMetadata | undefined
        const channel = panelChannel(queue, metadata?.channel, panel.channelId)
        if (!channel) return false
        try {
            const t = await translatorForInteraction({
                guildId,
                guild: queue.guild,
            })
            const embed = await buildNowPlayingEmbed(
                queue,
                track,
                panel.isAutoplay ?? false,
                t,
            )
            const message = await channel.messages.fetch(panel.messageId)
            await message.edit({
                embeds: [embed],
                components: createNowPlayingButtons(
                    queue,
                    panelButtonLabels(t),
                ),
            })
            return true
        } catch (error) {
            debugLog({
                message: 'Failed to refresh now playing panel',
                error,
                data: { guildId, messageId: panel.messageId },
            })
            return false
        }
    })
}

/** Debounced {@link refreshNowPlayingPanel}, for player and queue events. */
export function scheduleNowPlayingRefresh(queue: GuildQueue): void {
    const guildId = queue.guild.id
    cancelScheduledRefresh(guildId)
    const timer = setTimeout(() => {
        refreshTimers.delete(guildId)
        void refreshNowPlayingPanel(queue)
    }, REFRESH_DEBOUNCE_MS)
    timer.unref?.()
    refreshTimers.set(guildId, timer)
}

// Messages posted under the panel before it is brought back to the bottom.
const REPOST_AFTER = BURIED_AFTER
// Waits for a burst of chat to settle, so one conversation moves it once.
const REPOST_DEBOUNCE_MS = 3_000
// A busy channel must not turn the panel into its own spam.
const REPOST_MIN_GAP_MS = 20_000

type PanelActivity = {
    channelId: string
    count: number
    lastPostAt: number
    timer?: ReturnType<typeof setTimeout>
}
const panelActivity = new Map<string, PanelActivity>()

function markPanelPosted(guildId: string, channelId: string): void {
    const previous = panelActivity.get(guildId)
    if (previous?.timer) clearTimeout(previous.timer)
    panelActivity.set(guildId, { channelId, count: 0, lastPostAt: Date.now() })
}

function clearPanelTimers(guildId: string): void {
    cancelScheduledRefresh(guildId)
    const activity = panelActivity.get(guildId)
    if (activity?.timer) clearTimeout(activity.timer)
    panelActivity.delete(guildId)
}

/**
 * Called for every message in the guild. Once enough chat piles up under the
 * panel during a song, it is posted again at the bottom and the old copy is
 * removed, so the controls stay in reach instead of scrolling away until
 * the next track.
 */
export function notePanelChannelMessage(
    message: { id: string; guildId: string | null; channelId: string },
    resolveQueue: (guildId: string) => GuildQueue | null | undefined,
): void {
    const { guildId } = message
    if (!guildId) return
    const panel = getSongInfoMessage(guildId)
    if (
        !panel?.trackUrl ||
        panel.channelId !== message.channelId ||
        panel.messageId === message.id
    ) {
        return
    }
    let activity = panelActivity.get(guildId)
    if (activity?.channelId !== panel.channelId) {
        if (activity?.timer) clearTimeout(activity.timer)
        activity = { channelId: panel.channelId, count: 0, lastPostAt: 0 }
        panelActivity.set(guildId, activity)
    }
    activity.count++
    if (activity.count < REPOST_AFTER || activity.timer) return
    const wait = Math.max(
        REPOST_DEBOUNCE_MS,
        activity.lastPostAt + REPOST_MIN_GAP_MS - Date.now(),
    )
    const scheduled = activity
    scheduled.timer = setTimeout(() => {
        scheduled.timer = undefined
        const queue = resolveQueue(guildId)
        if (!queue) return
        repostNowPlayingPanel(queue).catch((error: unknown) => {
            warnLog({
                message: 'Failed to bring the now playing panel back down',
                error,
                data: { guildId },
            })
        })
    }, wait)
    scheduled.timer.unref?.()
}

/**
 * Posts the panel for the current track again at the bottom of its channel
 * and removes the old one. Runs in the per-guild chain, so a track change
 * meanwhile cannot leave two panels. Does nothing when the track changed
 * (playerStart already handles that) or the panel moved elsewhere.
 */
export function repostNowPlayingPanel(queue: GuildQueue): Promise<boolean> {
    const guildId = queue.guild.id
    return enqueueForGuild(guildId, async () => {
        const previous = getSongInfoMessage(guildId)
        const track = queue.currentTrack
        const metadata = queue.metadata as QueueMetadata | undefined
        const channel = metadata?.channel
        if (
            !previous?.trackUrl ||
            !track ||
            previous.trackUrl !== track.url ||
            !channel ||
            channel.id !== previous.channelId
        ) {
            return false
        }
        if (!(await isBuried(channel, previous.messageId))) {
            markPanelPosted(guildId, channel.id)
            return false
        }

        deleteSongInfoMessage(guildId)
        const restore = () =>
            registerNowPlayingMessage(
                guildId,
                previous.messageId,
                previous.channelId,
                previous.trackUrl,
                previous.isAutoplay,
                previous.fromCommandReply,
            )
        try {
            await sendNowPlayingEmbedNow(
                queue,
                track,
                previous.isAutoplay ?? false,
                false,
            )
        } catch (error) {
            restore()
            throw error
        }
        const current = getSongInfoMessage(guildId)
        if (!current || current.messageId === previous.messageId) {
            restore()
            return false
        }
        await retireOldPanel(channel, previous.messageId)
        return true
    })
}
