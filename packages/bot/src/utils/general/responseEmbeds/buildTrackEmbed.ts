import { EmbedBuilder } from 'discord.js'
import type { TFunction } from 'i18next'
import { translatorFor } from '../../../i18n'
import type { User } from 'discord.js'
import type { Track } from 'discord-player'
import type { TrackMetadata } from '@lucky/shared/types'
import { detectSource, formatTrackLine } from '../../music/nowPlayingEmbed'
import { trackSource } from '../../music/trackFields'
import {
    MUSIC_ACTION_STYLE,
    type MusicAction,
} from '../../music/musicActionStyle'
import { formatDurationClock } from '../formatDuration'
import {
    describeWhyPlayed,
    readWhyPlayed,
    type WhyPlayed,
} from '../../../services/musicRecommendation/autoplay/whyPlayed'

export type TrackEmbedKind = 'queued' | 'playing' | 'recommended' | 'history'

export type TrackData = {
    title?: string
    author?: string
    url?: string
    thumbnail?: string
    duration?: string
    source?: string | null
    /** Why autoplay picked this track, when present. */
    recommendationReason?: string
    /** The same, as data for a readable sentence. */
    recommendationWhy?: WhyPlayed
}

const ACTION_OF_KIND: Record<TrackEmbedKind, MusicAction> = {
    playing: 'nowPlaying',
    queued: 'queued',
    recommended: 'recommended',
    history: 'history',
}

type TrackDataSource = Pick<
    Track<TrackMetadata>,
    'title' | 'author' | 'url' | 'thumbnail' | 'durationMS' | 'source'
> &
    Partial<Pick<Track<TrackMetadata>, 'metadata'>>

type PlayerTrackDataSource = Pick<
    Track<unknown>,
    'title' | 'author' | 'url' | 'thumbnail' | 'durationMS' | 'source'
> &
    Partial<Pick<Track<unknown>, 'metadata'>>

export type TrackEmbedOptions = {
    /**
     * A pre-rendered playback progress bar (e.g. discord-player's
     * `queue.node.createProgressBar()`). Rendered as its own field so a user
     * can see how far into the track playback is. Null/undefined for tracks
     * with no live position (queued/recommended/history, or a livestream).
     */
    progressBar?: string | null
    /** Translator for the server's language. English when absent. */
    t?: TFunction
}

/** Discord rejects an embed title that is empty or over 256 characters. */
const EMBED_TITLE_LIMIT = 256

function embedTitle(title: string | undefined, fallback: string): string {
    const text = title?.trim() || fallback
    if (text.length <= EMBED_TITLE_LIMIT) return text
    // Track titles arrive markdown-escaped: never leave a lone backslash
    // before the ellipsis, nor half of an emoji's surrogate pair.
    const cut = text
        .slice(0, EMBED_TITLE_LIMIT - 1)
        .replace(/[\uD800-\uDBFF]$/, '')
        .replace(/\\+$/, '')
    return `${cut}\u2026`
}

export function buildTrackEmbed(
    track: TrackData,
    kind: TrackEmbedKind,
    requestedBy?: Pick<User, 'tag' | 'displayAvatarURL'>,
    options?: TrackEmbedOptions,
): EmbedBuilder {
    const t = options?.t ?? translatorFor('en')
    const label = t(`music.commands.trackEmbed.kind.${kind}`)
    const badge = detectSource(track)
    const style = MUSIC_ACTION_STYLE[ACTION_OF_KIND[kind]]

    const embed = new EmbedBuilder()
        .setAuthor({ name: `${style.emoji} ${label}` })
        .setColor(style.color)
        .setTimestamp()

    if (requestedBy) {
        embed.setFooter({
            text: t('music.commands.trackEmbed.requestedBy', {
                user: requestedBy.tag,
            }),
            iconURL: requestedBy.displayAvatarURL({ size: 64 }),
        })
    }

    if (track.thumbnail) embed.setThumbnail(track.thumbnail)

    embed.setTitle(
        embedTitle(track.title, t('music.commands.trackEmbed.unknownTrack')),
    )
    if (track.url) embed.setURL(track.url)
    embed.setDescription(
        t('music.commands.trackEmbed.by', {
            author:
                track.author?.trim() ||
                t('music.commands.trackEmbed.unknownArtist'),
        }),
    )

    const fields: { name: string; value: string; inline: boolean }[] = []
    if (track.duration && track.duration !== '0:00') {
        fields.push({
            name: t('music.commands.trackEmbed.duration'),
            value: track.duration,
            inline: true,
        })
    }
    fields.push({
        name: t('music.commands.trackEmbed.source'),
        value: `${badge.emoji} ${badge.label}`,
        inline: true,
    })

    if (track.recommendationReason || track.recommendationWhy) {
        fields.push({
            name: t('music.commands.trackEmbed.why'),
            value: describeWhyPlayed(
                t,
                track.recommendationWhy ?? { kind: 'autoplay' },
            ),
            inline: false,
        })
    }

    if (options?.progressBar) {
        fields.push({
            name: t('music.commands.trackEmbed.progress'),
            value: options.progressBar,
            inline: false,
        })
    }

    embed.addFields(fields)
    return embed
}

/**
 * The reply of a playback command (/skip, /pause, /seek...): the status on the
 * author line and the track on one line under it. Requester, artwork and
 * source are left to the now-playing message, which updates at the same time.
 */
export function buildCommandTrackEmbed(
    track: PlayerTrackDataSource,
    statusLabel: string,
    _requestedBy: Pick<User, 'tag' | 'displayAvatarURL'>,
    action: MusicAction = 'nowPlaying',
): EmbedBuilder {
    const trackData = playerTrackToData(track)
    return new EmbedBuilder()
        .setAuthor({ name: statusLabel })
        .setColor(MUSIC_ACTION_STYLE[action].color)
        .setDescription(formatTrackLine(trackData))
}

export function playerTrackToData(track: PlayerTrackDataSource): TrackData {
    return trackToData({
        title: track.title,
        author: track.author,
        url: track.url,
        thumbnail: track.thumbnail,
        durationMS: track.durationMS,
        source: track.source,
        metadata: normalizeTrackMetadata(track.metadata),
    })
}

export function trackToData(track: TrackDataSource): TrackData {
    const recommendationReason = track.metadata?.recommendationReason
    const recommendationWhy = readWhyPlayed(track.metadata?.recommendationWhy)

    return {
        title: track.title,
        author: track.author,
        url: track.url,
        thumbnail: track.thumbnail,
        duration: track.durationMS
            ? formatDurationClock(Math.floor(track.durationMS / 1000))
            : undefined,
        source: trackSource(track) ?? null,
        ...(recommendationReason ? { recommendationReason } : {}),
        ...(recommendationWhy ? { recommendationWhy } : {}),
    }
}

function normalizeTrackMetadata(metadata: unknown): TrackMetadata | null {
    if (
        typeof metadata !== 'object' ||
        metadata === null ||
        !('recommendationReason' in metadata) ||
        typeof metadata.recommendationReason !== 'string'
    ) {
        return null
    }

    return {
        recommendationReason: metadata.recommendationReason,
        ...('recommendationWhy' in metadata
            ? { recommendationWhy: metadata.recommendationWhy }
            : {}),
    }
}
