import { SearchResult, Track } from 'discord-player'
import type {
    Player,
    QueryCacheProvider,
    SearchQueryType,
} from 'discord-player'
import type { User } from 'discord.js'

const HOUR_MS = 60 * 60 * 1000
const MAX_LINKS = 2_000
// Apart from the links: a text search brings about 20 of them, so with one
// shared limit some 95 searches (six autoplay refills) pushed each other out
// long before their time was up.
const MAX_TEXT_SEARCHES = 500

// Text searches worth remembering, with the source every hit must come from:
// when the engine fails, discord-player asks the other extractors and labels
// their hits with the engine that was asked for.
// SoundCloud's hits carry an access key of their own, so they are kept less.
const TEXT_SEARCHES: Partial<
    Record<SearchQueryType, { source: string; ttlMs: number }>
> = {
    youtubeSearch: { source: 'youtube', ttlMs: 6 * HOUR_MS },
    soundcloudSearch: { source: 'soundcloud', ttlMs: HOUR_MS },
}

type Entries = Map<string, { tracks: Track[]; expiresAt: number }>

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
    if (!TEXT_SEARCHES[type as SearchQueryType]) return null
    return `${type}:${query.trim().toLowerCase()}`
}

function read(entries: Entries, key: string): Track[] | undefined {
    const entry = entries.get(key)
    if (!entry) return undefined
    if (entry.expiresAt > Date.now()) return entry.tracks
    entries.delete(key)
    return undefined
}

function store(
    entries: Entries,
    max: number,
    key: string,
    tracks: Track[],
    ttlMs: number,
): void {
    entries.delete(key)
    if (entries.size >= max) {
        const oldest = entries.keys().next().value
        if (oldest !== undefined) entries.delete(oldest)
    }
    entries.set(key, { tracks, expiresAt: Date.now() + ttlMs })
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
    private readonly links: Entries = new Map()
    private readonly texts: Entries = new Map()

    /** Read late: the player is built with the cache already in hand. */
    constructor(private readonly player: () => Player) {}

    /** Part of the interface; discord-player itself never reads it. */
    async getData(): ReturnType<QueryCacheProvider<Track>['getData']> {
        return []
    }

    async addData(result: SearchResult): Promise<void> {
        const tracks = result.tracks.map((track) => copyTrack(track, null))
        for (const track of tracks) {
            store(this.links, MAX_LINKS, track.url, [track], HOUR_MS)
        }
        const key = textKey(result.queryType, result.query)
        const text = TEXT_SEARCHES[result.queryType as SearchQueryType]
        if (
            key &&
            text &&
            tracks.length > 0 &&
            tracks.every((track) => track.source === text.source)
        ) {
            store(this.texts, MAX_TEXT_SEARCHES, key, tracks, text.ttlMs)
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
        const found =
            read(this.links, query) ?? (key ? read(this.texts, key) : undefined)
        return new SearchResult(this.player(), {
            query,
            queryType: type,
            requestedBy: user,
            playlist: null,
            extractor: found?.[0]?.extractor,
            tracks: found?.map((track) => copyTrack(track, user)),
        })
    }
}
