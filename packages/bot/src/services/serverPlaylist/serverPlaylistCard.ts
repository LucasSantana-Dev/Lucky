import type { TFunction } from 'i18next'
import { warnLog } from '@lucky/shared/utils'
import { isRecapRenderEnabled } from '../../config/featureFlags'
import {
    fetchCovers,
    sanitizeCardText,
} from '@lucky/shared/services/render/recapCovers'
import { requestRecapCard } from '@lucky/shared/services/render/recapRenderClient'
import type { RecapCardPayload, RecapCardTrack } from '../recap/recapCard'
import {
    SERVER_PLAYLIST_WINDOW_MS,
    type ServerPlaylistTrack,
} from './serverPlaylist'

export const SERVER_PLAYLIST_FILE_NAME = 'server-playlist.jpg'

/** /play stores titles with Markdown escaped; undo it before showing them. */
export function unescapeMarkdown(text: string): string {
    return text.replace(/\\([\\*_~`|>#[\]()-])/g, '$1')
}
/** Only the first four covers are drawn (the 2x2 mosaic). */
const MOSAIC_COVERS = 4

/** Playlist-card text, mirrors `PlaylistCard` in packages/render/src/lib.rs. */
export type PlaylistCardText = {
    name: string
    kicker: string
    stats: Array<{ value: string; label: string }>
    tracksLabel: string
}

export type PlaylistCardPayload = Omit<RecapCardPayload, 'topTracks'> & {
    heading: string
    topTracks: Array<RecapCardTrack & { likes: number }>
    playlist: PlaylistCardText
}

/**
 * The render request: the playlist as `topTracks` (plays = times asked for),
 * the mosaic's four covers and the localized text. Covers are fetched only
 * for the mosaic; a missing one leaves a plain tile.
 */
export async function buildServerPlaylistCardPayload(
    guild: { id: string; name: string },
    tracks: ServerPlaylistTrack[],
    t: TFunction,
    now = new Date(),
    fetch: typeof fetchCovers = fetchCovers,
): Promise<PlaylistCardPayload> {
    const covers = await fetch(
        tracks.slice(0, MOSAIC_COVERS).map((track) => track.thumbnail ?? null),
    )
    const requests = tracks.reduce((sum, track) => sum + track.requests, 0)
    const likes = tracks.reduce((sum, track) => sum + track.likes, 0)
    const stats = [
        {
            value: String(tracks.length),
            label: t('music.serverPlaylist.cardSongs'),
        },
    ]
    if (requests > 0) {
        stats.push({
            value: String(requests),
            label: t('music.serverPlaylist.cardRequests'),
        })
    }
    if (likes > 0) {
        stats.push({
            value: String(likes),
            label: t('music.serverPlaylist.cardLikes'),
        })
    }
    return {
        schemaVersion: 1,
        guildId: guild.id,
        from: new Date(now.getTime() - SERVER_PLAYLIST_WINDOW_MS).toISOString(),
        to: now.toISOString(),
        plays: 0,
        skips: 0,
        autoplayPlays: 0,
        listenedSeconds: 0,
        heading: t('music.serverPlaylist.cardHeading'),
        topTracks: tracks.map((track, i) => {
            const entry: RecapCardTrack & { likes: number } = {
                title: sanitizeCardText(unescapeMarkdown(track.title)),
                author: sanitizeCardText(unescapeMarkdown(track.author)),
                plays: track.requests,
                likes: track.likes,
            }
            const cover = covers[i]
            if (cover) entry.cover = cover
            return entry
        }),
        topArtists: [],
        playlist: {
            name: sanitizeCardText(guild.name, 60),
            kicker: t('music.serverPlaylist.cardKicker'),
            stats,
            tracksLabel: t('music.serverPlaylist.cardTracks'),
        },
    }
}

/**
 * The playlist's cover image, or null when rendering is off or failed: the
 * message then goes out as the text list alone. Never throws.
 */
export async function renderServerPlaylistCard(
    guild: { id: string; name: string },
    tracks: ServerPlaylistTrack[],
    t: TFunction,
): Promise<Buffer | null> {
    if (!isRecapRenderEnabled()) return null
    try {
        const payload = await buildServerPlaylistCardPayload(guild, tracks, t)
        const result = await requestRecapCard(payload)
        if (result.ok) return result.jpeg
        warnLog({
            message: 'server playlist: card render failed',
            data: { guildId: guild.id, reason: result.reason },
        })
    } catch (error) {
        warnLog({
            message: 'server playlist: card build failed',
            data: {
                guildId: guild.id,
                error: error instanceof Error ? error.message : String(error),
            },
        })
    }
    return null
}
