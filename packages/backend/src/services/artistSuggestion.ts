import { z } from 'zod'
import {
    type SpotifyArtist,
    captureException,
    debugLog,
    errorLog,
    getPrismaClient,
    searchSpotifyArtists,
    getSpotifyRelatedArtists,
    warnLog,
} from '@lucky/shared/utils'
import { withTimeout } from '@lucky/shared/utils/async'
import { TtlCache } from '@lucky/shared/utils/cache'
import {
    artistKeyVariants,
    normalizeArtistKey,
    staleLegacyKeys,
} from '@lucky/shared/utils/artistKey'
import { spotifyLinkService } from '@lucky/shared/services'
import { POPULAR_ARTISTS } from '../constants/popularArtists'
import { AppError } from '../errors/AppError'
import {
    getSpotifyClientToken,
    isSpotifyAuthConfigured,
} from './SpotifyAuthService'

export interface ArtistSuggestion extends SpotifyArtist {}

// Popular-artist searches return look-alikes next to the real artist
// (karaoke, piano covers, tributes). Besides the exact name, keep only
// artists popular enough to be real acts and that have a photo.
const POPULAR_RELATED_MIN_POPULARITY = 50
// Preferences saved from the bot carry no photo; look them up on Spotify,
// a few per request, and remember the answer (also when nothing matched).
const MAX_IMAGE_LOOKUPS_PER_REQUEST = 12
const IMAGE_LOOKUP_TTL_MS = 24 * 60 * 60 * 1000

/** Name comparison that also ignores accents, since names typed in the bot
 * often drop them ("marilia mendonça" for "Marília Mendonça"). */
function sameArtistName(a: string, b: string): boolean {
    const fold = (name: string) =>
        normalizeArtistKey(name.normalize('NFD').replaceAll(/\p{M}/gu, ''))
    return fold(a) === fold(b)
}

/** Keeps the search results that are the queried artist itself or a
 * well-known act with a photo. Exported for tests. */
export function pickPopularResults(
    query: string,
    artists: SpotifyArtist[],
): SpotifyArtist[] {
    return artists.filter(
        (artist) =>
            sameArtistName(artist.name, query) ||
            (artist.popularity >= POPULAR_RELATED_MIN_POPULARITY &&
                Boolean(artist.imageUrl)),
    )
}

/**
 * Configuration for ArtistSuggestionService caching behavior.
 */
export interface ArtistSuggestionServiceConfig {
    maxSuggestions?: number
    fallbackCacheTtlSeconds?: number
    userTopArtistsCacheTtlSeconds?: number
}

const DEFAULT_CONFIG: Required<ArtistSuggestionServiceConfig> = {
    maxSuggestions: 150,
    fallbackCacheTtlSeconds: 60 * 60, // 1 hour
    userTopArtistsCacheTtlSeconds: 15 * 60, // 15 minutes
}

/**
 * Service to fetch artist suggestions through a three-tier lookup strategy:
 * 1. User's saved preferred artists (from database)
 * 2. User's Spotify top artists (if Spotify is linked)
 * 3. Popular artists fallback (static list)
 *
 * Handles Redis caching to minimize Spotify API calls.
 */
export class ArtistSuggestionService {
    private maxSuggestions: number
    private fallbackCacheTtlSeconds: number
    private userTopArtistsCacheTtlSeconds: number
    private fallbackCacheKey = 'artist:suggestions:fallback:v2'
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
    private readonly artistImageCache = new TtlCache<string>({
        ttlMs: IMAGE_LOOKUP_TTL_MS,
        maxEntries: 5000,
    })
    private fallbackRefresh: Promise<SpotifyArtist[]> | null = null

    constructor(config: ArtistSuggestionServiceConfig = {}) {
        const merged = { ...DEFAULT_CONFIG, ...config }
        this.maxSuggestions = merged.maxSuggestions
        this.fallbackCacheTtlSeconds = merged.fallbackCacheTtlSeconds
        this.userTopArtistsCacheTtlSeconds =
            merged.userTopArtistsCacheTtlSeconds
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
     * Fetch artist suggestions through the three-tier lookup strategy.
     * Returns up to maxSuggestions artists in priority order.
     */
    async getSuggestions(
        discordUserId: string,
        guildId?: string,
    ): Promise<ArtistSuggestion[]> {
        if (!isSpotifyAuthConfigured()) {
            throw new Error('Spotify not configured')
        }

        const suggestions = new Map<string, ArtistSuggestion>()

        // Tier 1: User's saved preferred artists
        await this.runTier('preferred', () =>
            this.loadPreferredArtists(discordUserId, guildId, suggestions),
        )
        if (suggestions.size >= this.maxSuggestions) {
            return Array.from(suggestions.values())
        }

        // Tier 2: User's Spotify top artists
        await this.runTier('spotify-top', () =>
            this.loadSpotifyTopArtists(discordUserId, suggestions),
        )
        if (suggestions.size >= this.maxSuggestions) {
            return Array.from(suggestions.values())
        }

        // Tier 3: Popular artists fallback
        await this.runTier('popular', () =>
            this.loadPopularArtistsFallback(suggestions),
        )

        return Array.from(suggestions.values()).slice(0, this.maxSuggestions)
    }

    /**
     * Run one suggestion tier under a hard deadline. Each `loadX` already
     * swallows its own errors (mutating the shared suggestions map), so this
     * wrapper only ever catches a {@link withTimeout} timeout — at which point
     * the tier is skipped and the request proceeds with whatever was collected,
     * guaranteeing the endpoint returns rather than hanging.
     */
    private async runTier(
        tier: string,
        run: () => Promise<void>,
    ): Promise<void> {
        const startedAt = Date.now()
        try {
            await withTimeout(run(), this.tierTimeoutMs, `suggestions:${tier}`)
            debugLog({
                message: 'Suggestion tier completed',
                data: { tier, ms: Date.now() - startedAt },
            })
        } catch (error) {
            warnLog({
                message: 'Suggestion tier timed out and was skipped',
                error,
                data: { tier, ms: Date.now() - startedAt },
            })
        }
    }

    /**
     * Load user's saved preferred artists from database.
     */
    private async loadPreferredArtists(
        discordUserId: string,
        guildId: string | undefined,
        suggestions: Map<string, ArtistSuggestion>,
    ): Promise<void> {
        try {
            const db = getPrismaClient()
            const preferred = await db.userArtistPreference.findMany({
                where: {
                    discordUserId,
                    preference: 'prefer',
                    ...(guildId ? { guildId } : {}),
                },
                orderBy: { createdAt: 'desc' },
            })
            const images = await this.lookupMissingImages(
                preferred
                    .filter((pref) => !pref.imageUrl)
                    .map((pref) => pref.artistName),
            )
            for (const pref of preferred) {
                if (suggestions.size >= this.maxSuggestions) break
                const id = pref.spotifyId ?? `pref:${pref.artistKey}`
                if (suggestions.has(id)) continue
                suggestions.set(id, {
                    id,
                    name: pref.artistName,
                    imageUrl:
                        pref.imageUrl ||
                        images.get(normalizeArtistKey(pref.artistName)) ||
                        null,
                    popularity: 0,
                    genres: [],
                })
            }
        } catch (error) {
            errorLog({
                message: 'Failed to load preferred artists for suggestions',
                error,
            })
        }
    }

    /**
     * Finds a Spotify photo for artists saved without one (exact name match
     * only). Best-effort: a failed lookup just leaves the initial.
     */
    private async lookupMissingImages(
        names: string[],
    ): Promise<Map<string, string>> {
        const found = new Map<string, string>()
        const pending: string[] = []
        for (const name of names) {
            const key = normalizeArtistKey(name)
            const cached = this.artistImageCache.get(key)
            if (cached !== undefined) {
                if (cached) found.set(key, cached)
            } else if (!pending.includes(name)) {
                pending.push(name)
            }
        }
        if (pending.length === 0) return found

        const token = await getSpotifyClientToken()
        if (!token) return found
        await Promise.all(
            pending
                .slice(0, MAX_IMAGE_LOOKUPS_PER_REQUEST)
                .map(async (name) => {
                    const key = normalizeArtistKey(name)
                    try {
                        const results = await searchSpotifyArtists(
                            token,
                            name,
                            5,
                        )
                        const match = results.find(
                            (artist) =>
                                sameArtistName(artist.name, name) &&
                                artist.imageUrl,
                        )
                        this.artistImageCache.set(key, match?.imageUrl ?? '')
                        if (match?.imageUrl) found.set(key, match.imageUrl)
                    } catch (error) {
                        debugLog({
                            message: 'Spotify artist image lookup failed',
                            data: { name, error: String(error) },
                        })
                    }
                }),
        )
        return found
    }

    /**
     * Load user's Spotify top artists if they have linked their account.
     */
    private async loadSpotifyTopArtists(
        discordUserId: string,
        suggestions: Map<string, ArtistSuggestion>,
    ): Promise<void> {
        try {
            const link =
                await spotifyLinkService.getValidAccessToken(discordUserId)
            if (!link) return

            const cachedTop = this.userTopArtistsCache.get(discordUserId)

            if (cachedTop && cachedTop.length > 0) {
                for (const artist of cachedTop) {
                    if (suggestions.size >= this.maxSuggestions) break
                    suggestions.set(artist.id, artist)
                }
            } else {
                // Fetch from Spotify
                const topArtists = await this.fetchSpotifyTopArtists(link)
                for (const artist of topArtists) {
                    if (suggestions.size >= this.maxSuggestions) break
                    if (!suggestions.has(artist.id)) {
                        suggestions.set(artist.id, artist)
                    }
                }

                if (topArtists.length > 0) {
                    this.userTopArtistsCache.set(discordUserId, topArtists)
                }
            }
        } catch (error) {
            errorLog({ message: 'Failed to load Spotify top artists', error })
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
    private async loadPopularArtistsFallback(
        suggestions: Map<string, ArtistSuggestion>,
    ): Promise<void> {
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

            for (const artist of fallback) {
                if (suggestions.size >= this.maxSuggestions) break
                if (!suggestions.has(artist.id)) {
                    suggestions.set(artist.id, artist)
                }
            }
        } catch (error) {
            errorLog({
                message: 'Failed to load popular artists fallback',
                error,
            })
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
     * Fetch popular artists from Spotify by searching for each popular artist name.
     * Returns up to maxSuggestions unique artists.
     */
    private async fetchPopularArtists(): Promise<SpotifyArtist[]> {
        const clientToken = await getSpotifyClientToken()
        if (!clientToken) {
            throw new Error('Failed to get Spotify client token')
        }

        const out: SpotifyArtist[] = []
        const seen = new Set<string>()

        for (const query of POPULAR_ARTISTS) {
            if (out.length >= this.maxSuggestions) break
            try {
                const artists = await searchSpotifyArtists(
                    clientToken,
                    query,
                    6,
                )
                for (const artist of pickPopularResults(query, artists)) {
                    if (out.length >= this.maxSuggestions) break
                    if (!seen.has(artist.id)) {
                        seen.add(artist.id)
                        out.push(artist)
                    }
                }
            } catch (error) {
                // continue to next query — but leave a trace (#1285)
                debugLog({
                    message: 'Spotify popular-artist search failed',
                    data: { query, error: String(error) },
                })
            }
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
    ): Promise<ArtistSuggestion[]> {
        if (!discordUserId) {
            throw AppError.unauthorized()
        }
        if (!isSpotifyAuthConfigured()) {
            throw AppError.serviceUnavailable('Spotify not configured')
        }

        try {
            const suggestions = await this.getSuggestions(discordUserId)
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

    async handleSearchArtists(query: unknown): Promise<SpotifyArtist[]> {
        const q = typeof query === 'string' ? query.trim() : ''
        if (!q) {
            throw AppError.badRequest('Missing query parameter q')
        }
        if (!isSpotifyAuthConfigured()) {
            throw AppError.serviceUnavailable('Spotify not configured')
        }
        const token = await getSpotifyClientToken()
        if (!token) {
            throw AppError.serviceUnavailable('Failed to get Spotify token')
        }
        return searchSpotifyArtists(token, q, 12)
    }

    async handleGetRelatedArtists(
        artistId: string | undefined,
    ): Promise<SpotifyArtist[]> {
        if (!artistId) {
            throw AppError.badRequest('Missing artistId parameter')
        }
        if (!isSpotifyAuthConfigured()) {
            throw AppError.serviceUnavailable('Spotify not configured')
        }
        const token = await getSpotifyClientToken()
        if (!token) {
            throw AppError.serviceUnavailable('Failed to get Spotify token')
        }
        return getSpotifyRelatedArtists(token, artistId)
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
        return db.userArtistPreference.findMany({
            where: { discordUserId, ...(guild ? { guildId: guild } : {}) },
            orderBy: { createdAt: 'desc' },
        })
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

        const { guildId, artistName, spotifyId, imageUrl, preference } =
            parsed.data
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
                    spotifyId: item.artistId,
                    imageUrl: item.imageUrl,
                    preference: item.preference,
                },
                create: {
                    discordUserId,
                    guildId,
                    artistKey,
                    artistName: item.artistName,
                    spotifyId: item.artistId,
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
