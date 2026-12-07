import { z } from 'zod'
import {
    type SpotifyArtist,
    captureException,
    debugLog,
    errorLog,
    findDeezerArtist,
    findDeezerArtistPicture,
    getDeezerRelatedArtists,
    searchDeezerArtists,
    type DeezerCatalogArtist,
    getPrismaClient,
    searchSpotifyArtists,
    getSpotifyRelatedArtists,
    getSimilarArtistsByName,
    isSpotifyBlocked,
    pickArtistMatch,
    warnLog,
} from '@lucky/shared/utils'
import { mapWithConcurrency, withTimeout } from '@lucky/shared/utils/async'
import { TtlCache } from '@lucky/shared/utils/cache'
import {
    artistKeyVariants,
    normalizeArtistKey,
    staleLegacyKeys,
} from '@lucky/shared/utils/artistKey'
import { spotifyLinkService } from '@lucky/shared/services'
import { POPULAR_ARTISTS } from '../constants/popularArtists'
import { AppError } from '../errors/AppError'
import { capitalizeArtistName, primaryArtistFromAuthor } from './artistNames'
import {
    getSpotifyClientToken,
    isSpotifyAuthConfigured,
} from './SpotifyAuthService'

export interface ArtistSuggestion extends SpotifyArtist {}

/**
 * Configuration for ArtistSuggestionService caching behavior.
 */
export interface ArtistSuggestionServiceConfig {
    maxSuggestions?: number
    fallbackCacheTtlSeconds?: number
    userTopArtistsCacheTtlSeconds?: number
    /** How long a load waits for Spotify name lookups (see the comment above HISTORY_CACHE_MS). */
    lookupBudgetMs?: number
}

export interface ArtistPhoto {
    name: string
    imageUrl: string | null
}

const DEFAULT_CONFIG: Required<ArtistSuggestionServiceConfig> = {
    maxSuggestions: 150,
    fallbackCacheTtlSeconds: 60 * 60, // 1 hour
    userTopArtistsCacheTtlSeconds: 15 * 60, // 15 minutes
    lookupBudgetMs: 1500,
}

// History window and size for the "what this person and this server ask
// for" tier. A request made by the person counts 3 times one made by someone
// else in the server; autoplay picks never count (see #3433).
const HISTORY_DAYS = 180
const HISTORY_GROUPS = 80
const HISTORY_ARTISTS = 40
const OWN_REQUEST_WEIGHT = 3
// Top history artists used as seeds for the "similar" tier.
const SIMILAR_SEEDS = 3
const SIMILAR_PER_SEED = 15
// Spotify searches in flight at once when resolving names.
const RESOLVE_CONCURRENCY = 6
// How long a page load waits for Spotify name lookups (the default of
// lookupBudgetMs in DEFAULT_CONFIG above). What is not back by
// then keeps resolving in the background and shows on the next load, so the
// page never waits on a cold cache (the 2.90.0 Discover took several
// seconds: ~40 searches, then ~90 for similar artists, one tier after the
// other).
// The history ranking is two GROUP BY over 180 days; recomputed at most
// this often per person and server.
const HISTORY_CACHE_MS = 10 * 60 * 1000
// Artist search and "similar to" sizes for the taste page.
const SEARCH_LIMIT = 20
const RELATED_LIMIT = 25
// Ids of artists that came from Deezer, so they never pass for a Spotify id.
const DEEZER_ID_PREFIX = 'deezer:'

/** The column holds Spotify ids only: a Deezer id is stored as null. */
function spotifyIdOf(id: string): string | null {
    return id.startsWith(DEEZER_ID_PREFIX) ? null : id
}

function fromDeezerArtist(artist: DeezerCatalogArtist): SpotifyArtist {
    return {
        id: `${DEEZER_ID_PREFIX}${artist.id}`,
        name: artist.name,
        imageUrl: artist.imageUrl,
        // Spotify's 0 to 100 scale, from fans: 10 M fans or more is 100.
        popularity: Math.min(
            100,
            Math.round((Math.log10(Math.max(artist.fans, 1)) / 7) * 100),
        ),
        genres: [],
    }
}

/**
 * Collects suggestions in tier order. One entry per artist: a second sighting
 * (same Spotify id or same artistKey) is dropped, but fills in a missing
 * photo. Blocked artists never get in.
 */
class SuggestionCollector {
    private readonly byId = new Map<string, ArtistSuggestion>()
    private readonly byKey = new Map<string, ArtistSuggestion>()

    constructor(
        private readonly max: number,
        private readonly blockedKeys: ReadonlySet<string>,
    ) {}

    get size(): number {
        return this.byId.size
    }

    get full(): boolean {
        return this.byId.size >= this.max
    }

    add(artist: ArtistSuggestion): void {
        const key = normalizeArtistKey(artist.name)
        if (key && this.blockedKeys.has(key)) return
        const seen = this.byId.get(artist.id) ?? (key && this.byKey.get(key))
        if (seen) {
            if (!seen.imageUrl && artist.imageUrl) {
                seen.imageUrl = artist.imageUrl
            }
            return
        }
        if (this.full) return
        const entry = { ...artist }
        this.byId.set(entry.id, entry)
        if (key) this.byKey.set(key, entry)
    }

    addAll(artists: readonly ArtistSuggestion[]): void {
        for (const artist of artists) this.add(artist)
    }

    list(): ArtistSuggestion[] {
        return Array.from(this.byId.values())
    }
}

/**
 * Artist suggestions for the Discover tab, in tier order:
 * 1. Artists this person and this server actually ask for (track history,
 *    human requests only), matched to their Spotify profile
 * 2. Artists similar to the top few of those (Last.fm similar, on Spotify)
 * 3. The person's Spotify top artists (if Spotify is linked)
 * 4. Popular artists fallback (static list, one exact match per name)
 *
 * Duplicates across tiers are merged by Spotify id and by artistKey. Artists
 * the person already prefers or blocks here are left out: the page lists
 * them on their own tabs.
 */
export class ArtistSuggestionService {
    private maxSuggestions: number
    private fallbackCacheTtlSeconds: number
    private userTopArtistsCacheTtlSeconds: number
    private lookupBudgetMs: number
    private fallbackCacheKey = 'artist:suggestions:fallback:v3'
    // Per-tier deadline. A cache miss used to mean an unbounded synchronous
    // Spotify fetch with no timeout anywhere, so the Discover tab spun forever.
    // Each tier (including the Postgres read) is now bounded; on timeout the
    // tier is skipped and whatever was already collected is returned.
    private readonly tierTimeoutMs = 5000
    // Caches moved off Redis (being decommissioned; an unhealthy client meant a
    // miss on every load) into bounded in-memory TTL caches. Suggestions are
    // regenerable/ephemeral, so this is the right trade per the Redis-removal
    // ADRs (single-instance; revisit if Lucky scales out).
    private readonly userTopArtistsCache: TtlCache<SpotifyArtist[]>
    private readonly fallbackCache: TtlCache<SpotifyArtist[]>
    // Last good popular list, kept past the TTL. Once the cache expires the
    // refetch (~20 sequential Spotify searches) runs longer than the tier
    // deadline, so the request served nothing and got a 503 (LUCKY-7C).
    // Serve this copy and refresh in the background instead.
    private staleFallback: SpotifyArtist[] = []
    private fallbackRefresh: Promise<SpotifyArtist[]> | null = null
    // Name (artistKey) to its Spotify profile, or null when Spotify has no
    // good match. History authors and saved names repeat on every load, so a
    // day of caching keeps Discover to a handful of searches.
    private readonly nameCache = new TtlCache<{ artist: SpotifyArtist | null }>(
        { ttlMs: 24 * 60 * 60 * 1000, maxEntries: 5000 },
    )
    // Similar artists per seed Spotify id. Filled even when the tier ran past
    // its deadline, so the next load gets it.
    private readonly similarCache = new TtlCache<SpotifyArtist[]>({
        ttlMs: 24 * 60 * 60 * 1000,
        maxEntries: 2000,
    })
    private readonly similarInFlight = new Set<string>()
    // Name (artistKey) to Deezer's picture, or null when Deezer has none, so
    // a ranking reloaded during the day costs no Deezer call.
    private readonly deezerPictureCache = new TtlCache<{
        imageUrl: string | null
    }>({ ttlMs: 24 * 60 * 60 * 1000, maxEntries: 5000 })
    // Name lookups already running, shared by every caller.
    private readonly resolveInFlight = new Map<
        string,
        Promise<SpotifyArtist | null>
    >()
    // Ranked history names per person and server (HISTORY_CACHE_MS).
    private readonly historyCache = new TtlCache<string[]>({
        ttlMs: HISTORY_CACHE_MS,
        maxEntries: 2000,
    })

    constructor(config: ArtistSuggestionServiceConfig = {}) {
        const merged = { ...DEFAULT_CONFIG, ...config }
        this.maxSuggestions = merged.maxSuggestions
        this.fallbackCacheTtlSeconds = merged.fallbackCacheTtlSeconds
        this.userTopArtistsCacheTtlSeconds =
            merged.userTopArtistsCacheTtlSeconds
        this.lookupBudgetMs = merged.lookupBudgetMs
        this.userTopArtistsCache = new TtlCache<SpotifyArtist[]>({
            ttlMs: this.userTopArtistsCacheTtlSeconds * 1000,
            maxEntries: 1000,
        })
        this.fallbackCache = new TtlCache<SpotifyArtist[]>({
            ttlMs: this.fallbackCacheTtlSeconds * 1000,
            maxEntries: 1,
        })
    }

    /**
     * Fetch artist suggestions in tier order (see the class comment).
     * Returns up to maxSuggestions artists.
     */
    async getSuggestions(
        discordUserId: string,
        guildId?: string,
    ): Promise<ArtistSuggestion[]> {
        if (!isSpotifyAuthConfigured()) {
            throw new Error('Spotify not configured')
        }

        // Independent reads run together; the popular list is cached.
        const [prefs, fromHistory, spotifyTop, popular] = await Promise.all([
            this.runTier('preferences', () =>
                this.loadPreferenceRows(discordUserId, guildId),
            ),
            this.runTier('history', () =>
                this.loadHistoryArtists(discordUserId, guildId),
            ),
            this.runTier('spotify-top', () =>
                this.loadSpotifyTopArtists(discordUserId),
            ),
            this.runTier('popular', () => this.loadPopularArtistsFallback()),
        ])
        const collector = new SuggestionCollector(
            this.maxSuggestions,
            new Set(prefs.map((p) => p.artistKey)),
        )
        collector.addAll(fromHistory)
        collector.addAll(this.cachedSimilarArtists(fromHistory))
        collector.addAll(spotifyTop)
        collector.addAll(popular)
        return collector.list()
    }

    /**
     * Run one suggestion tier under a hard deadline. Each `loadX` already
     * swallows its own errors and returns what it found, so this wrapper only
     * ever catches a {@link withTimeout} timeout: the tier is skipped (an
     * empty list) and the request proceeds with whatever was collected,
     * guaranteeing the endpoint returns rather than hanging. A late tier
     * still warms the caches for the next load.
     */
    private async runTier<T>(
        tier: string,
        run: () => Promise<T[]>,
    ): Promise<T[]> {
        const startedAt = Date.now()
        try {
            const result = await withTimeout(
                run(),
                this.tierTimeoutMs,
                `suggestions:${tier}`,
            )
            debugLog({
                message: 'Suggestion tier completed',
                data: { tier, ms: Date.now() - startedAt },
            })
            return result
        } catch (error) {
            warnLog({
                message: 'Suggestion tier timed out and was skipped',
                error,
                data: { tier, ms: Date.now() - startedAt },
            })
            return []
        }
    }

    /**
     * The Spotify profile for a name, cached by artistKey. Null when the
     * search finds no profile with that name (see pickArtistMatch).
     */
    private resolveArtist(
        token: string,
        name: string,
    ): Promise<SpotifyArtist | null> {
        const key = normalizeArtistKey(name)
        if (!key) return Promise.resolve(null)
        const cached = this.nameCache.get(key)
        if (cached) return Promise.resolve(cached.artist)
        const running = this.resolveInFlight.get(key)
        if (running) return running
        const lookup = this.lookupArtist(token, name, key).finally(() => {
            this.resolveInFlight.delete(key)
        })
        this.resolveInFlight.set(key, lookup)
        return lookup
    }

    private async lookupArtist(
        token: string,
        name: string,
        key: string,
    ): Promise<SpotifyArtist | null> {
        try {
            const results = (await searchSpotifyArtists(token, name, 5)) ?? []
            const artist = pickArtistMatch(name, results)
            // An empty result is also what a failed request looks like, so
            // only a real "no profile by that name" answer is remembered.
            if (artist || results.length > 0) {
                this.nameCache.set(key, { artist })
            }
            return artist
        } catch (error) {
            debugLog({
                message: 'Spotify artist lookup failed',
                data: { name, error: String(error) },
            })
            return null
        }
    }

    private async resolveArtists(
        names: readonly string[],
    ): Promise<(SpotifyArtist | null)[]> {
        if (names.length === 0) return []
        const token = await getSpotifyClientToken()
        if (!token) return names.map(() => null)
        return mapWithConcurrency(names, RESOLVE_CONCURRENCY, (name) =>
            this.resolveArtist(token, name),
        )
    }

    /**
     * Spotify profiles for names, waiting at most lookupBudgetMs. Names
     * still being looked up after that come back as null now and are cached
     * for the next load, which the lookup keeps running in the background
     * to fill.
     */
    private async resolveWithinBudget(
        names: readonly string[],
    ): Promise<(SpotifyArtist | null)[]> {
        if (names.length === 0) return []
        const all = this.resolveArtists(names).catch((error: unknown) => {
            debugLog({
                message: 'Background artist lookup failed',
                data: { error: String(error) },
            })
            return names.map(() => null)
        })
        let timer: ReturnType<typeof setTimeout> | undefined
        const budget = new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), this.lookupBudgetMs)
            timer.unref?.()
        })
        const done = await Promise.race([all, budget])
        clearTimeout(timer)
        if (done) return done
        return names.map((name) => {
            const key = normalizeArtistKey(name)
            return (key && this.nameCache.get(key)?.artist) || null
        })
    }

    /** The person's saved preferences (prefer and block) for this server. */
    private async loadPreferenceRows(
        discordUserId: string,
        guildId: string | undefined,
    ): Promise<
        {
            artistKey: string
            artistName: string
            spotifyId: string | null
            imageUrl: string | null
            preference: string
        }[]
    > {
        try {
            const db = getPrismaClient()
            const rows = await db.userArtistPreference.findMany({
                where: {
                    discordUserId,
                    ...(guildId ? { guildId } : {}),
                },
                orderBy: { createdAt: 'desc' },
            })
            return rows ?? []
        } catch (error) {
            errorLog({
                message: 'Failed to load preferred artists for suggestions',
                error,
            })
            return []
        }
    }

    /**
     * Artists from human requests: the person's own (any server) weigh
     * OWN_REQUEST_WEIGHT, the rest of this server's weigh 1. Authors are
     * cleaned to their main artist, merged by artistKey and matched to
     * Spotify; a name Spotify does not know is left out, since it would show
     * up with no photo.
     */
    private async loadHistoryArtists(
        discordUserId: string,
        guildId: string | undefined,
    ): Promise<ArtistSuggestion[]> {
        try {
            const cacheKey = `${discordUserId}:${guildId ?? ''}`
            let names = this.historyCache.get(cacheKey)
            if (!names) {
                names = await this.rankHistoryNames(discordUserId, guildId)
                this.historyCache.set(cacheKey, names)
            }
            const resolved = await this.resolveWithinBudget(names)
            return resolved.filter((a): a is SpotifyArtist => a !== null)
        } catch (error) {
            errorLog({
                message: 'Failed to load history artists for suggestions',
                error,
            })
            return []
        }
    }

    /**
     * Main artists of the human requests, best first. In a server, only that
     * server's rows are read (the guildId + playedAt index); the person's
     * own requests there weigh OWN_REQUEST_WEIGHT.
     */
    private async rankHistoryNames(
        discordUserId: string,
        guildId: string | undefined,
    ): Promise<string[]> {
        const db = getPrismaClient()
        const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000)
        const base = { isAutoplay: false, playedAt: { gte: since } }
        const groupByAuthor = (where: Record<string, unknown>) =>
            db.trackHistory.groupBy({
                by: ['author'],
                where: { ...base, ...where },
                _count: { _all: true },
                orderBy: [{ _count: { author: 'desc' } }],
                take: HISTORY_GROUPS,
            })
        const [own, server] = await Promise.all([
            groupByAuthor({
                playedBy: discordUserId,
                ...(guildId ? { guildId } : {}),
            }),
            guildId ? groupByAuthor({ guildId }) : Promise.resolve([]),
        ])

        const scores = new Map<string, { name: string; score: number }>()
        const tally = (
            rows: { author: string; _count: { _all: number } }[],
            weight: number,
        ) => {
            for (const row of rows ?? []) {
                const name = primaryArtistFromAuthor(row.author)
                const key = normalizeArtistKey(name)
                if (!key) continue
                const entry = scores.get(key) ?? { name, score: 0 }
                entry.score += row._count._all * weight
                scores.set(key, entry)
            }
        }
        tally(own, OWN_REQUEST_WEIGHT)
        tally(server, 1)

        return Array.from(scores.values())
            .sort((a, b) => b.score - a.score)
            .slice(0, HISTORY_ARTISTS)
            .map((e) => e.name)
    }

    /**
     * Artists similar to the top history artists, from cache only, each seed
     * taking turns so none takes all the slots. A seed not cached yet is
     * fetched in the background (Last.fm plus ~30 Spotify searches) and
     * shows on the next load.
     */
    private cachedSimilarArtists(
        history: readonly SpotifyArtist[],
    ): ArtistSuggestion[] {
        const seeds = history.slice(0, SIMILAR_SEEDS)
        const lists: SpotifyArtist[][] = []
        for (const seed of seeds) {
            const cached = this.similarCache.get(seed.id)
            if (cached) lists.push(cached)
            else this.warmSimilar(seed.id)
        }
        const out: ArtistSuggestion[] = []
        const longest = Math.max(0, ...lists.map((l) => l.length))
        for (let i = 0; i < longest; i++) {
            for (const list of lists) {
                const artist = list[i]
                if (artist) out.push(artist)
            }
        }
        return out
    }

    private warmSimilar(seedId: string): void {
        if (this.similarInFlight.has(seedId)) return
        this.similarInFlight.add(seedId)
        void (async () => {
            try {
                const token = await getSpotifyClientToken()
                if (!token) return
                const related =
                    (await getSpotifyRelatedArtists(
                        token,
                        seedId,
                        SIMILAR_PER_SEED,
                    )) ?? []
                const top = related.slice(0, SIMILAR_PER_SEED)
                if (top.length > 0) this.similarCache.set(seedId, top)
            } catch (error) {
                debugLog({
                    message: 'Similar artists warm-up failed',
                    data: { seedId, error: String(error) },
                })
            } finally {
                this.similarInFlight.delete(seedId)
            }
        })()
    }

    /**
     * Saved rows as the Preferred and Blocked tabs show them. A row without
     * a photo (saved by the bot from a track author, or typed by hand) gets
     * the photo of its Spotify match, and its name is shown with Spotify's
     * spelling when the two are the same artistKey ("marilia mendonça" to
     * "Marília Mendonça" is not, so it is capitalized instead). Nothing is
     * written back: the stored key and name stay what the autoplay matches.
     */
    private async withDisplayInfo<
        Row extends { artistName: string; imageUrl: string | null },
    >(rows: Row[]): Promise<Row[]> {
        if (!isSpotifyAuthConfigured()) {
            return rows.map((row) => ({
                ...row,
                artistName: capitalizeArtistName(row.artistName),
            }))
        }
        const missing = [
            ...new Set(
                rows.filter((r) => !r.imageUrl).map((r) => r.artistName),
            ),
        ]
        const matches = new Map<string, SpotifyArtist | null>()
        const found = await this.resolveWithinBudget(missing)
        missing.forEach((name, i) => matches.set(name, found[i] ?? null))
        return rows.map((row) => {
            const match = matches.get(row.artistName)
            const sameArtist =
                match &&
                normalizeArtistKey(match.name) ===
                    normalizeArtistKey(row.artistName)
            return {
                ...row,
                artistName: sameArtist
                    ? match.name
                    : capitalizeArtistName(row.artistName),
                imageUrl: row.imageUrl ?? match?.imageUrl ?? null,
            }
        })
    }

    /**
     * Load user's Spotify top artists if they have linked their account.
     */
    private async loadSpotifyTopArtists(
        discordUserId: string,
    ): Promise<ArtistSuggestion[]> {
        try {
            const link =
                await spotifyLinkService.getValidAccessToken(discordUserId)
            if (!link) return []

            const cachedTop = this.userTopArtistsCache.get(discordUserId)
            if (cachedTop && cachedTop.length > 0) return cachedTop

            const topArtists = await this.fetchSpotifyTopArtists(link)
            if (topArtists.length > 0) {
                this.userTopArtistsCache.set(discordUserId, topArtists)
            }
            return topArtists
        } catch (error) {
            errorLog({ message: 'Failed to load Spotify top artists', error })
            return []
        }
    }

    /**
     * Fetch user's top artists from Spotify API across multiple time ranges.
     */

    private async fetchSpotifyTopArtists(
        accessToken: string,
    ): Promise<SpotifyArtist[]> {
        const collected: SpotifyArtist[] = []
        const seen = new Set<string>()
        const timeRanges = ['short_term', 'medium_term', 'long_term'] as const

        const promises = timeRanges.map((range) =>
            fetch(
                `https://api.spotify.com/v1/me/top/artists?limit=50&time_range=${range}`,
                {
                    headers: {
                        Authorization: `Bearer ${accessToken}`,
                    },
                    signal: AbortSignal.timeout(8_000),
                },
            ),
        )
        const results = await Promise.allSettled(promises)

        for (let i = 0; i < results.length; i++) {
            const result = results[i]
            const timeRange = timeRanges[i]

            if (result.status === 'rejected') {
                if (
                    result.reason instanceof DOMException &&
                    result.reason.name === 'TimeoutError'
                ) {
                    warnLog({
                        message: `Spotify top artists fetch timed out for time_range=${timeRange}`,
                        error: result.reason,
                    })
                } else {
                    errorLog({
                        message: `Failed to fetch Spotify top artists for time_range=${timeRange}`,
                        error: result.reason,
                    })
                }
                continue
            }

            const res = result.value
            if (!res.ok) continue

            try {
                const data = (await res.json()) as {
                    items?: unknown[]
                }
                if (!Array.isArray(data.items)) continue

                for (const item of data.items) {
                    const artist = item as {
                        id?: string
                        name?: string
                        images?: { url: string }[]
                        popularity?: number
                        genres?: string[]
                    }
                    if (artist.id && artist.name) {
                        const entry: SpotifyArtist = {
                            id: artist.id,
                            name: artist.name,
                            imageUrl: artist.images?.[0]?.url ?? null,
                            popularity: artist.popularity ?? 0,
                            genres: artist.genres ?? [],
                        }
                        if (!seen.has(artist.id)) {
                            seen.add(artist.id)
                            collected.push(entry)
                        }
                    }
                }
            } catch (error) {
                errorLog({
                    message: `Failed to parse Spotify response for time_range=${timeRange}`,
                    error,
                })
            }
        }

        return collected
    }

    /**
     * Load popular artists fallback list, with caching to minimize Spotify API calls.
     */
    private async loadPopularArtistsFallback(): Promise<ArtistSuggestion[]> {
        try {
            let fallback = this.fallbackCache.get(this.fallbackCacheKey)

            if (!fallback && this.staleFallback.length > 0) {
                fallback = this.staleFallback
                this.refreshFallback().catch((error) => {
                    errorLog({
                        message: 'Failed to refresh popular artists fallback',
                        error,
                    })
                })
            }

            if (!fallback) {
                fallback = await this.refreshFallback()
            }
            return fallback
        } catch (error) {
            errorLog({
                message: 'Failed to load popular artists fallback',
                error,
            })
            return []
        }
    }

    /**
     * Refetch the popular list and store it. Concurrent callers share one
     * in-flight fetch, so an expired cache costs one round of searches.
     */
    private refreshFallback(): Promise<SpotifyArtist[]> {
        if (this.fallbackRefresh) return this.fallbackRefresh

        // An empty or failed sweep re-arms the last good list for another TTL,
        // so a Spotify outage costs one sweep per TTL, not one per request.
        // A refresh dropped by resetCachesForTests writes nothing.
        const store = (artists: SpotifyArtist[]): void => {
            if (this.fallbackRefresh !== refresh) return
            const list = artists.length > 0 ? artists : this.staleFallback
            if (list.length > 0) {
                this.fallbackCache.set(this.fallbackCacheKey, list)
                this.staleFallback = list
            }
        }
        const refresh: Promise<SpotifyArtist[]> = this.fetchPopularArtists()
            .then(
                (artists) => {
                    store(artists)
                    return artists
                },
                (error: unknown) => {
                    store([])
                    throw error
                },
            )
            .finally(() => {
                if (this.fallbackRefresh === refresh) {
                    this.fallbackRefresh = null
                }
            })
        this.fallbackRefresh = refresh
        return refresh
    }

    /**
     * Fetch popular artists from Spotify: one profile per name in the list,
     * the exact match (pickArtistMatch). Taking every search hit used to fill
     * Discover with tribute acts and namesakes ("Taylor Swift Tribute",
     * "Weekend", "Billie Eilish O'Connell") that look like duplicates.
     */
    private async fetchPopularArtists(): Promise<SpotifyArtist[]> {
        const clientToken = await getSpotifyClientToken()
        if (!clientToken) {
            throw new Error('Failed to get Spotify client token')
        }

        // Searched fresh (not through nameCache) so a refresh picks up new
        // photos and profile changes once the fallback TTL runs out.
        const found = await mapWithConcurrency(
            POPULAR_ARTISTS,
            RESOLVE_CONCURRENCY,
            async (query) => {
                try {
                    const hits = await searchSpotifyArtists(
                        clientToken,
                        query,
                        5,
                    )
                    return pickArtistMatch(query, hits ?? [])
                } catch (error) {
                    debugLog({
                        message: 'Spotify popular-artist search failed',
                        data: { query, error: String(error) },
                    })
                    return null
                }
            },
        )
        const out: SpotifyArtist[] = []
        const seen = new Set<string>()
        for (const artist of found) {
            if (!artist || seen.has(artist.id)) continue
            seen.add(artist.id)
            out.push(artist)
        }
        return out
    }

    /**
     * Prewarm the popular artists cache at startup.
     * This prevents the first user request from hitting rate limits.
     */
    async prewarmCache(): Promise<void> {
        try {
            if (!isSpotifyAuthConfigured()) {
                return
            }

            if (this.fallbackCache.get(this.fallbackCacheKey)) {
                return
            }

            // Populate the in-memory fallback cache at startup so the first
            // Discover request hits a warm cache instead of the ~20-call
            // Spotify search (which would otherwise blow the per-tier deadline).
            await this.refreshFallback()
        } catch (error) {
            errorLog({ message: 'Failed to prewarm suggestions cache', error })
        }
    }

    /** Clear the in-memory caches. Test-only — keeps suites isolated. */
    resetCachesForTests(): void {
        this.userTopArtistsCache.clear()
        this.fallbackCache.clear()
        this.staleFallback = []
        this.fallbackRefresh = null
        this.nameCache.clear()
        this.historyCache.clear()
        this.similarCache.clear()
        this.resolveInFlight.clear()
        this.similarInFlight.clear()
    }

    // Route handlers — handle validation and return responses or throw errors

    // Stored key first, then legacy (pre-Unicode) candidates from both the
    // sent key and the artist name. Empty when the name has no letters.
    private keyVariants(artistKey: string, artistName: string): string[] {
        const variants = artistKeyVariants(artistKey || artistName)
        if (variants.length === 0) return []
        return [...new Set([...variants, ...artistKeyVariants(artistName)])]
    }

    // One read for every legacy candidate in the request. A legacy row is
    // replaced only when its own artistName normalizes to the new key, so an
    // unrelated artist whose key equals the ASCII form is left alone.
    private async legacyCleanup(
        db: ReturnType<typeof getPrismaClient>,
        discordUserId: string,
        guildId: string,
        variantsList: string[][],
    ) {
        const legacyKeys = variantsList.flatMap((v) => v.slice(1))
        if (legacyKeys.length === 0) return []
        const rows = await db.userArtistPreference.findMany({
            where: { discordUserId, guildId, artistKey: { in: legacyKeys } },
            select: { artistKey: true, artistName: true },
        })
        const stale = variantsList.flatMap(([key]) =>
            staleLegacyKeys(rows, key ?? ''),
        )
        if (stale.length === 0) return []
        return [
            db.userArtistPreference.deleteMany({
                where: { discordUserId, guildId, artistKey: { in: stale } },
            }),
        ]
    }

    async handleGetSuggestions(
        discordUserId: string | undefined,
        guildId?: unknown,
    ): Promise<ArtistSuggestion[]> {
        if (!discordUserId) {
            throw AppError.unauthorized()
        }
        if (!isSpotifyAuthConfigured()) {
            throw AppError.serviceUnavailable('Spotify not configured')
        }

        try {
            const suggestions = await this.getSuggestions(
                discordUserId,
                typeof guildId === 'string' && guildId ? guildId : undefined,
            )
            if (suggestions.length === 0) {
                throw AppError.serviceUnavailable(
                    'Artist suggestions temporarily unavailable',
                )
            }
            return suggestions
        } catch (error) {
            if (error instanceof AppError) {
                throw error
            }
            // getSuggestions swallows its own per-tier timeouts (see runTier),
            // so anything reaching here is a genuinely unexpected failure —
            // capture it for alerting (errorHandler only captures the 500
            // path, and we're about to convert this to an AppError), while
            // still returning 503 so the client sees a retryable status.
            warnLog({
                message: 'Unexpected error in artist suggestions',
                error,
            })
            captureException(error as Error, {
                context: 'artist-suggestions-unexpected',
            })
            throw AppError.serviceUnavailable(
                'Artist suggestions temporarily unavailable',
            )
        }
    }

    /**
     * Photos for the names in a ranking (history authors such as "Taylor
     * Swift - Topic" are cleaned first). Deezer is the catalog of record
     * (Luk, 2026-12-06): it answers first, with no per-account quota, and
     * Spotify only fills what Deezer has no picture for. Always answers: a
     * name with no match or a slow lookup gets imageUrl null, and the page
     * shows initials instead. Both answers are cached for a day.
     */
    async handleGetArtistPhotos(
        names: readonly string[],
    ): Promise<ArtistPhoto[]> {
        const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
        if (unique.length === 0) return []
        const lookups = unique.map(
            (name) => primaryArtistFromAuthor(name) || name,
        )
        const photos: ArtistPhoto[] = unique.map((name) => ({
            name,
            imageUrl: null,
        }))
        await this.fillPhotosFromDeezer(photos, lookups)
        await this.fillPhotosFromSpotify(photos, lookups)
        return photos
    }

    /** Spotify's photo for every name Deezer left empty. */
    private async fillPhotosFromSpotify(
        photos: ArtistPhoto[],
        lookups: readonly string[],
    ): Promise<void> {
        // While Spotify is 429-blocked every search would be refused anyway.
        if (!isSpotifyAuthConfigured() || isSpotifyBlocked()) return
        const missing = photos.flatMap((photo, i) =>
            photo.imageUrl ? [] : [{ photo, lookup: lookups[i] as string }],
        )
        if (missing.length === 0) return
        try {
            const found = await withTimeout(
                this.resolveArtists(missing.map((m) => m.lookup)),
                this.tierTimeoutMs,
                'ranking:photos',
            )
            missing.forEach(({ photo }, i) => {
                photo.imageUrl = found[i]?.imageUrl ?? null
            })
        } catch (error) {
            warnLog({ message: 'Ranking artist photos timed out', error })
        }
    }

    /**
     * Deezer's picture for every photo still empty, exact names only, within
     * the tier deadline; whatever is still missing stays null.
     */
    private async fillPhotosFromDeezer(
        photos: ArtistPhoto[],
        lookups: readonly string[],
    ): Promise<void> {
        const missing = photos.flatMap((photo, i) =>
            photo.imageUrl ? [] : [{ photo, lookup: lookups[i] as string }],
        )
        if (missing.length === 0) return
        const deadline = new AbortController()
        const timer = setTimeout(() => deadline.abort(), this.tierTimeoutMs)
        timer.unref?.()
        try {
            await mapWithConcurrency(
                missing,
                RESOLVE_CONCURRENCY,
                async ({ photo, lookup }) => {
                    const key = normalizeArtistKey(lookup)
                    if (!key) return
                    const cached = this.deezerPictureCache.get(key)
                    if (cached) {
                        photo.imageUrl = cached.imageUrl
                        return
                    }
                    if (deadline.signal.aborted) return
                    const imageUrl = await findDeezerArtistPicture(
                        lookup,
                        deadline.signal,
                    )
                    // A cut-off lookup is not an answer: asked again next time.
                    if (deadline.signal.aborted && !imageUrl) return
                    this.deezerPictureCache.set(key, { imageUrl })
                    photo.imageUrl = imageUrl
                },
            )
        } finally {
            clearTimeout(timer)
        }
    }

    async handleSearchArtists(query: unknown): Promise<SpotifyArtist[]> {
        const q = typeof query === 'string' ? query.trim() : ''
        if (!q) {
            throw AppError.badRequest('Missing query parameter q')
        }
        // Deezer first (Luk, 6/12: Deezer is the main catalog): no quota,
        // ~300 ms. Spotify only when Deezer has nothing.
        const fromDeezer = (await searchDeezerArtists(q, SEARCH_LIMIT)).map(
            fromDeezerArtist,
        )
        if (fromDeezer.length > 0) return fromDeezer
        if (!isSpotifyAuthConfigured()) {
            throw AppError.serviceUnavailable('Spotify not configured')
        }
        const token = await getSpotifyClientToken()
        if (!token) {
            throw AppError.serviceUnavailable('Failed to get Spotify token')
        }
        return searchSpotifyArtists(token, q, SEARCH_LIMIT)
    }

    /**
     * Artists like this one. Deezer's "fans also like" first (one search and
     * one call, no quota); the old path (Last.fm similar names, each looked
     * up on Spotify, or Spotify's related) only when Deezer has nothing.
     * An id from a Deezer search ("deezer:123") skips the name lookup.
     */
    async handleGetRelatedArtists(
        artistId: string | undefined,
        artistName?: unknown,
    ): Promise<SpotifyArtist[]> {
        if (!artistId) {
            throw AppError.badRequest('Missing artistId parameter')
        }
        const name =
            typeof artistName === 'string' && artistName.trim()
                ? artistName.trim()
                : undefined
        const cacheKey = `related:${artistId}`
        const cached = this.similarCache.get(cacheKey)
        if (cached) return cached

        const fromDeezer = await this.relatedFromDeezer(artistId, name)
        if (fromDeezer.length > 0) {
            this.similarCache.set(cacheKey, fromDeezer)
            return fromDeezer
        }
        if (artistId.startsWith(DEEZER_ID_PREFIX) && !name) return []

        if (!isSpotifyAuthConfigured()) {
            throw AppError.serviceUnavailable('Spotify not configured')
        }
        const token = await getSpotifyClientToken()
        if (!token) {
            throw AppError.serviceUnavailable('Failed to get Spotify token')
        }
        const spotifyId = artistId.startsWith(DEEZER_ID_PREFIX)
            ? null
            : artistId
        const related =
            (name
                ? await getSimilarArtistsByName(token, name, RELATED_LIMIT)
                : spotifyId
                  ? await getSpotifyRelatedArtists(
                        token,
                        spotifyId,
                        RELATED_LIMIT,
                    )
                  : []) ?? []
        if (related.length > 0) {
            this.similarCache.set(cacheKey, related)
        }
        return related
    }

    private async relatedFromDeezer(
        artistId: string,
        name: string | undefined,
    ): Promise<SpotifyArtist[]> {
        const deezerId = artistId.startsWith(DEEZER_ID_PREFIX)
            ? artistId.slice(DEEZER_ID_PREFIX.length)
            : name
              ? (await findDeezerArtist(name))?.id
              : undefined
        if (!deezerId) return []
        const selfKey = name ? normalizeArtistKey(name) : ''
        return (await getDeezerRelatedArtists(deezerId, RELATED_LIMIT))
            .filter((a) => normalizeArtistKey(a.name) !== selfKey)
            .map(fromDeezerArtist)
    }

    async handleGetPreferredArtists(
        discordUserId: string | undefined,
        guildId: unknown,
    ): Promise<unknown[]> {
        if (!discordUserId) {
            throw AppError.unauthorized()
        }
        const db = getPrismaClient()
        const guild = typeof guildId === 'string' ? guildId : undefined
        const rows = await db.userArtistPreference.findMany({
            where: { discordUserId, ...(guild ? { guildId: guild } : {}) },
            orderBy: { createdAt: 'desc' },
        })
        return this.withDisplayInfo(rows)
    }

    async handleSavePreferredArtist(
        discordUserId: string | undefined,
        body: unknown,
    ): Promise<unknown> {
        if (!discordUserId) {
            throw AppError.unauthorized()
        }

        const schema = z.object({
            guildId: z.string().min(1),
            artistKey: z.string().min(1),
            artistName: z.string().min(1),
            spotifyId: z.string().nullable().optional(),
            imageUrl: z.string().nullable().optional(),
            preference: z.enum(['prefer', 'block']).default('prefer'),
        })

        const parsed = schema.safeParse(body)
        if (!parsed.success) {
            throw AppError.badRequest(parsed.error.message)
        }

        const { guildId, artistName, imageUrl, preference } = parsed.data
        const spotifyId = parsed.data.spotifyId
            ? spotifyIdOf(parsed.data.spotifyId)
            : parsed.data.spotifyId
        const variants = this.keyVariants(parsed.data.artistKey, artistName)
        const [artistKey] = variants
        if (!artistKey) {
            throw AppError.badRequest('Artist key is empty after normalization')
        }
        const db = getPrismaClient()
        // Cleanup and upsert commit together, so a failed upsert keeps the
        // legacy row.
        const cleanup = await this.legacyCleanup(db, discordUserId, guildId, [
            variants,
        ])
        const upsert = db.userArtistPreference.upsert({
            where: {
                discordUserId_guildId_artistKey: {
                    discordUserId,
                    guildId,
                    artistKey,
                },
            },
            update: { artistName, spotifyId, imageUrl, preference },
            create: {
                discordUserId,
                guildId,
                artistKey,
                artistName,
                spotifyId,
                imageUrl,
                preference,
            },
        })
        const results = await db.$transaction([...cleanup, upsert])
        return results[results.length - 1]
    }

    async handleBatchSavePreferences(
        discordUserId: string | undefined,
        body: unknown,
    ): Promise<unknown[]> {
        if (!discordUserId) {
            throw AppError.unauthorized()
        }

        const schema = z.object({
            guildId: z.string().min(1),
            items: z.array(
                z.object({
                    artistId: z.string().min(1),
                    artistKey: z.string().min(1),
                    artistName: z.string().min(1),
                    imageUrl: z.string().nullable(),
                    preference: z.enum(['prefer', 'block']),
                }),
            ),
        })

        const parsed = schema.safeParse(body)
        if (!parsed.success) {
            throw AppError.badRequest(parsed.error.message)
        }

        const { guildId, items } = parsed.data
        const resolved = items
            .map((item) => ({
                item,
                variants: this.keyVariants(item.artistKey, item.artistName),
            }))
            .filter(({ variants }) => variants.length > 0)
        const db = getPrismaClient()
        const cleanup = await this.legacyCleanup(
            db,
            discordUserId,
            guildId,
            resolved.map(({ variants }) => variants),
        )
        const upserts = resolved.map(({ item, variants: [artistKey = ''] }) =>
            db.userArtistPreference.upsert({
                where: {
                    discordUserId_guildId_artistKey: {
                        discordUserId,
                        guildId,
                        artistKey,
                    },
                },
                update: {
                    artistName: item.artistName,
                    spotifyId: spotifyIdOf(item.artistId),
                    imageUrl: item.imageUrl,
                    preference: item.preference,
                },
                create: {
                    discordUserId,
                    guildId,
                    artistKey,
                    artistName: item.artistName,
                    spotifyId: spotifyIdOf(item.artistId),
                    imageUrl: item.imageUrl,
                    preference: item.preference,
                },
            }),
        )
        const results = await db.$transaction([...cleanup, ...upserts])
        return results.slice(cleanup.length)
    }

    async handleDeletePreferredArtist(
        discordUserId: string | undefined,
        artistKey: string | undefined,
        guildId: unknown,
    ): Promise<void> {
        if (!discordUserId) {
            throw AppError.unauthorized()
        }
        if (!artistKey) {
            throw AppError.badRequest('Missing artistKey parameter')
        }
        const guild = typeof guildId === 'string' ? guildId : undefined
        if (!guild) {
            throw AppError.badRequest('Missing guildId query param')
        }
        const db = getPrismaClient()
        await db.userArtistPreference.delete({
            where: {
                discordUserId_guildId_artistKey: {
                    discordUserId,
                    guildId: guild,
                    artistKey,
                },
            },
        })
    }
}
