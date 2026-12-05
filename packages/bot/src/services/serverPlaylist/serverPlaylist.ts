import { getPrismaClient } from '@lucky/shared/utils'
import { normalizeTrackKey } from '../../utils/music/trackNormalization'

const DAY_MS = 24 * 60 * 60 * 1000
/** Track history is swept at 30 days, so this is all the history there is. */
export const SERVER_PLAYLIST_WINDOW_MS = 30 * DAY_MS
/** A 👍 weighs two requests: one click is a stronger signal than one /play. */
export const LIKE_WEIGHT = 2
/** Below this score a song was asked for once and never liked: not a favorite. */
export const MIN_TRACK_SCORE = 2
export const SERVER_PLAYLIST_SIZE = 10
/** History rows read per guild, grouped by song. Bounds the query. */
const HISTORY_GROUPS = 500
/** Rows read per song to find its artwork: replays share a title. */
const THUMBNAIL_ROWS_PER_TRACK = 5

export type ServerPlaylistTrack = {
    title: string
    author: string
    requests: number
    likes: number
    score: number
    /** Latest artwork the guild played for it; the card's mosaic uses it. */
    thumbnail?: string | null
}

/**
 * The guild's favorites over the last 30 days: songs members asked for
 * (autoplay picks do not count as requests) and songs they liked with 👍,
 * ranked by requests + 2 × likes. A liked autoplay pick counts through its
 * likes. Ties break by title so the order is stable.
 */
export async function getServerPlaylist(
    guildId: string,
    now = new Date(),
    size = SERVER_PLAYLIST_SIZE,
): Promise<ServerPlaylistTrack[]> {
    const db = getPrismaClient()
    const since = new Date(now.getTime() - SERVER_PLAYLIST_WINDOW_MS)
    const where = { guildId, playedAt: { gte: since } }
    const group = (extra: object) =>
        db.trackHistory.groupBy({
            by: ['title', 'author'],
            where: { ...where, ...extra },
            _count: { _all: true },
            orderBy: { _count: { title: 'desc' } },
            take: HISTORY_GROUPS,
        })
    // Requests and every play are read apart, so a guild that lets autoplay
    // run for days cannot push its requests out of the bounded read. The
    // second read only supplies names for liked autoplay picks.
    const [requested, played, votes] = await Promise.all([
        group({ isAutoplay: false }),
        group({}),
        db.userTrackFeedback.groupBy({
            by: ['trackKey'],
            where: { guildId, feedback: 'like', expiresAt: { gt: now } },
            _count: { _all: true },
        }),
    ])

    const likes = new Map<string, number>()
    for (const vote of votes) likes.set(vote.trackKey, vote._count._all)

    const byKey = new Map<string, ServerPlaylistTrack>()
    const entryFor = (title: string, author: string) => {
        const key = normalizeTrackKey(title, author)
        if (key.startsWith('::') || key.endsWith('::')) return null
        let entry = byKey.get(key)
        if (!entry) {
            entry = {
                title,
                author,
                requests: 0,
                likes: likes.get(key) ?? 0,
                score: 0,
            }
            byKey.set(key, entry)
        }
        return entry
    }
    for (const row of requested) {
        const entry = entryFor(row.title, row.author)
        if (entry) entry.requests += row._count._all
    }
    for (const row of played) entryFor(row.title, row.author)

    const ranked = [...byKey.values()]
        .map((track) => ({
            ...track,
            score: track.requests + LIKE_WEIGHT * track.likes,
        }))
        .filter((track) => track.score >= MIN_TRACK_SCORE)
        .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
        .slice(0, size)
    return withThumbnails(guildId, since, ranked)
}

/**
 * The latest artwork of each ranked song, read in one bounded query. A failed
 * read leaves the songs without art: the card falls back to plain tiles.
 */
async function withThumbnails(
    guildId: string,
    since: Date,
    tracks: ServerPlaylistTrack[],
): Promise<ServerPlaylistTrack[]> {
    if (tracks.length === 0) return tracks
    try {
        const rows = await getPrismaClient().trackHistory.findMany({
            where: {
                guildId,
                playedAt: { gte: since },
                thumbnail: { not: null },
                title: { in: [...new Set(tracks.map((t) => t.title))] },
            },
            select: { title: true, author: true, thumbnail: true },
            orderBy: { playedAt: 'desc' },
            take: tracks.length * THUMBNAIL_ROWS_PER_TRACK,
        })
        const art = new Map<string, string>()
        for (const row of rows) {
            const key = normalizeTrackKey(row.title, row.author)
            if (row.thumbnail && !art.has(key)) art.set(key, row.thumbnail)
        }
        return tracks.map((track) => ({
            ...track,
            thumbnail:
                art.get(normalizeTrackKey(track.title, track.author)) ?? null,
        }))
    } catch {
        return tracks
    }
}
