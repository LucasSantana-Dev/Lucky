import { SearchResult, Track } from 'discord-player'
import type {
    Player,
    QueryCacheProvider,
    SearchQueryType,
} from 'discord-player'
import type { User } from 'discord.js'

const TTL_MS = 60 * 60 * 1000
const MAX_ENTRIES = 2_000

// Text searches worth remembering, with the source every hit must come from:
// when the engine fails, discord-player asks the other extractors and labels
// their hits with the engine that was asked for.
const TEXT_SOURCES: Partial<Record<SearchQueryType, string>> = {
    youtubeSearch: 'youtube',
    soundcloudSearch: 'soundcloud',
}

type WithMetadataRequest = { __reqMetadataFn: () => Promise<never> }

/** The same song as a new track: own id, no marks, no requester but `user`. */
function copyTrack(track: Track, user: User | null): Track {
    const copy = new Track(track.player, {
        title: track.title,
        author: track.author,
        url: track.url,
        thumbnail: track.thumbnail,
        duration: track.duration,
        views: track.views,
        queryType: track.queryType ?? undefined,
        raw: track.raw as never,
        live: track.live,
        cleanTitle: track.cleanTitle,
        requestedBy: user,
        requestMetadata: (track as unknown as WithMetadataRequest)
            .__reqMetadataFn,
    })
    // The constructor escapes the title (again) and rebuilds the description.
    copy.title = track.title
    copy.description = track.description
    copy.extractor = track.extractor
    return copy
}

function textKey(
    type: SearchQueryType | `ext:${string}` | null | undefined,
    query: string,
): string | null {
    if (!TEXT_SOURCES[type as SearchQueryType]) return null
    return `${type}:${query.trim().toLowerCase()}`
}

/**
 * Replaces discord-player's search cache, which hands out the one Track
 * object it stored for up to 5 h: a link pasted after autoplay (or another
 * server) had found the same song came back with the first person's name, the
 * autoplay mark and the same id. This one gives a copy per search.
 *
 * It also remembers text searches. Autoplay looks up the same similar songs
 * on every refill while the seed stays the same, and YouTube answers a burst
 * of searches with a 403.
 */
export class SearchCache implements QueryCacheProvider<Track> {
    private readonly entries = new Map<
        string,
        { tracks: Track[]; expiresAt: number }
    >()

    /** Read late: the player is built with the cache already in hand. */
    constructor(private readonly player: () => Player) {}

    /** Part of the interface; discord-player itself never reads it. */
    async getData(): ReturnType<QueryCacheProvider<Track>['getData']> {
        return []
    }

    async addData(result: SearchResult): Promise<void> {
        const tracks = result.tracks.map((track) => copyTrack(track, null))
        for (const track of tracks) this.store(track.url, [track])
        const key = textKey(result.queryType, result.query)
        const source = TEXT_SOURCES[result.queryType as SearchQueryType]
        if (
            key &&
            tracks.length > 0 &&
            tracks.every((track) => track.source === source)
        ) {
            this.store(key, tracks)
        }
    }

    async resolve({
        query,
        queryType,
        requestedBy,
    }: Parameters<
        QueryCacheProvider<Track>['resolve']
    >[0]): Promise<SearchResult> {
        const user = requestedBy ?? null
        const type = queryType as SearchQueryType
        const key = textKey(type, query)
        const found = this.read(query) ?? (key ? this.read(key) : undefined)
        return new SearchResult(this.player(), {
            query,
            queryType: type,
            requestedBy: user,
            playlist: null,
            extractor: found?.[0]?.extractor,
            tracks: found?.map((track) => copyTrack(track, user)),
        })
    }

    private read(key: string): Track[] | undefined {
        const entry = this.entries.get(key)
        if (!entry) return undefined
        if (entry.expiresAt > Date.now()) return entry.tracks
        this.entries.delete(key)
        return undefined
    }

    private store(key: string, tracks: Track[]): void {
        this.entries.delete(key)
        if (this.entries.size >= MAX_ENTRIES) {
            const oldest = this.entries.keys().next().value
            if (oldest !== undefined) this.entries.delete(oldest)
        }
        this.entries.set(key, { tracks, expiresAt: Date.now() + TTL_MS })
    }
}
