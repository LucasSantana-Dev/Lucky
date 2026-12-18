import { api } from './api'

/**
 * The track history page in one GraphQL request: the first page of plays and,
 * on the first load, the stats, instead of two REST calls. "Load more" asks
 * for the next page only (`withStats: false` drops the stats via @include).
 */
export const TRACK_HISTORY_PAGE_QUERY = /* GraphQL */ `
    query TrackHistoryPage(
        $guildId: ID!
        $limit: Int!
        $offset: Int!
        $withStats: Boolean!
    ) {
        guild(id: $guildId) {
            stats @include(if: $withStats) {
                totalTracks
                totalPlayTime
                topArtists {
                    artist
                    plays
                }
                topTracks {
                    trackId
                    title
                    author
                    url
                    thumbnail
                    plays
                }
            }
            trackHistory(limit: $limit, offset: $offset) {
                total
                entries {
                    trackId
                    title
                    author
                    duration
                    url
                    thumbnail
                    playedAt
                    playedBy
                    playedByName
                }
            }
        }
    }
`

export interface HistoryTrack {
    trackId: string
    title: string
    author: string
    duration: string
    url: string
    timestamp: number
    playedBy?: string
    playedByName?: string | null
    thumbnail?: string
}

export interface HistoryStats {
    totalTracks: number
    totalPlayTime: number
    topArtists: Array<{ artist: string; plays: number }>
    topTracks: Array<{
        trackId: string
        title: string
        author?: string
        url?: string
        thumbnail?: string
        plays: number
    }>
}

export interface TrackHistoryPageData {
    history: HistoryTrack[]
    total: number
    stats: HistoryStats | null
}

interface GqlTrack {
    trackId: string
    title: string
    author: string
    duration: string
    url: string
    thumbnail: string | null
    playedAt: string
    playedBy: string | null
    playedByName: string | null
}

interface GqlStats extends Omit<HistoryStats, 'topTracks'> {
    topTracks: Array<{
        trackId: string
        title: string
        author: string
        url: string
        thumbnail: string | null
        plays: number
    }>
}

interface GqlResult {
    guild: {
        stats?: GqlStats | null
        trackHistory: { total: number; entries: GqlTrack[] } | null
    } | null
}

export async function fetchTrackHistoryPage(params: {
    guildId: string
    limit: number
    offset: number
    withStats: boolean
}): Promise<TrackHistoryPageData> {
    const res = await api.graphql<GqlResult>(TRACK_HISTORY_PAGE_QUERY, params)
    const page = res.data.data?.guild?.trackHistory
    // GraphQL answers 200 with `errors` when a field is denied; the page is
    // useless without its history, so that is a failure like a REST 403.
    if (!page) {
        throw new Error(
            res.data.errors?.[0]?.message ?? 'Track history unavailable',
        )
    }
    const stats = res.data.data?.guild?.stats ?? null
    return {
        total: page.total,
        history: page.entries.map((e) => ({
            trackId: e.trackId,
            title: e.title,
            author: e.author,
            duration: e.duration,
            url: e.url,
            timestamp: Date.parse(e.playedAt),
            playedBy: e.playedBy ?? undefined,
            playedByName: e.playedByName,
            thumbnail: e.thumbnail ?? undefined,
        })),
        stats: stats && {
            ...stats,
            topTracks: stats.topTracks.map((t) => ({
                ...t,
                thumbnail: t.thumbnail ?? undefined,
            })),
        },
    }
}
