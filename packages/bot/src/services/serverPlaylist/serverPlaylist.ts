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

export type ServerPlaylistTrack = {
    title: string
    author: string
    requests: number
    likes: number
    score: number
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
    const [groups, votes] = await Promise.all([
        db.trackHistory.groupBy({
            by: ['title', 'author', 'isAutoplay'],
            where: { guildId, playedAt: { gte: since } },
            _count: { _all: true },
            orderBy: { _count: { title: 'desc' } },
            take: HISTORY_GROUPS,
        }),
        db.userTrackFeedback.findMany({
            where: { guildId, feedback: 'like', expiresAt: { gt: now } },
            select: { trackKey: true },
        }),
    ])

    const likes = new Map<string, number>()
    for (const { trackKey } of votes) {
        likes.set(trackKey, (likes.get(trackKey) ?? 0) + 1)
    }

    const byKey = new Map<string, ServerPlaylistTrack>()
    for (const group of groups) {
        const key = normalizeTrackKey(group.title, group.author)
        if (key.startsWith('::') || key.endsWith('::')) continue
        const entry = byKey.get(key) ?? {
            title: group.title,
            author: group.author,
            requests: 0,
            likes: likes.get(key) ?? 0,
            score: 0,
        }
        if (!group.isAutoplay) entry.requests += group._count._all
        byKey.set(key, entry)
    }

    return [...byKey.values()]
        .map((track) => ({
            ...track,
            score: track.requests + LIKE_WEIGHT * track.likes,
        }))
        .filter((track) => track.score >= MIN_TRACK_SCORE)
        .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
        .slice(0, size)
}
