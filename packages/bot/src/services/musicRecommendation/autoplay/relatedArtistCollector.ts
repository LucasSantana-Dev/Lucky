import type { User } from 'discord.js'
import { debugLog, warnLog } from '@lucky/shared/utils'
import { getArtistTopTracks, getSimilarArtists } from '../../../lastfm'
import { createArtistTagFetcher } from './artistTagCache'
import { cleanSearchQuery } from '../../../utils/music/searchQueryCleaner'
import {
    primaryArtistKey,
    primaryArtistName,
} from '../../../utils/music/trackNormalization'
import type { AutoplayContext } from './autoplayContext'
import { normalizeTrackKey } from './scoringUtils'
import type { ScoredTrack } from './diversitySelector'
import type { AutoplayAuditCollector } from './autoplayAudit'
import { mapWithConcurrency } from '@lucky/shared/utils/async'
import { searchLastFmQuery, spotifySearchBudgetFor } from './lastFmSeeder'
import { addSeedDerivedHits } from './seedDerivedHits'
import type { ApplyCandidates } from './seedSimilarityCollector'
import { AUTOPLAY_SEARCH_CONCURRENCY } from './searchConcurrency'

// Same boost as the seed-similar spine: these picks are seed-grounded too.
const RELATED_ARTIST_BOOST = 0.25
const SEED_ARTIST_TOP_TRACKS = 5
const SEED_ARTIST_PICKS = 2
const RELATED_ARTISTS = 4
const RELATED_ARTIST_TOP_TRACKS = 3
const LOOKUP_TIMEOUT_MS = 2000
const LOOKUP_CACHE_TTL_MS = 60 * 60 * 1000
const LOOKUP_CACHE_MAX = 200

type Pick = { artist: string; title: string; weight: number }

const lookupCache = new Map<string, { value: unknown[]; expiresAt: number }>()
// Last.fm calls still running for a key, so a refill that starts while an
// earlier one's call is late waits on it instead of firing a second one.
const lookupInFlight = new Map<string, Promise<unknown[] | null>>()

export function __resetRelatedArtistCacheForTests(): void {
    lookupCache.clear()
    lookupInFlight.clear()
}

function storeLookup(key: string, value: unknown[]): void {
    lookupCache.delete(key)
    if (lookupCache.size >= LOOKUP_CACHE_MAX) {
        const oldest = lookupCache.keys().next().value
        if (oldest !== undefined) lookupCache.delete(oldest)
    }
    lookupCache.set(key, { value, expiresAt: Date.now() + LOOKUP_CACHE_TTL_MS })
}

// Cached, time-boxed Last.fm lookup. A slow or failed call yields [] so the
// replenish pass never stalls; only non-empty results are cached. The cache
// is written when the call itself finishes, not after the race: a call that
// lost the race used to be thrown away, so a slow artist was fetched again
// (and lost again) on every refill.
async function cachedLookup<T>(
    key: string,
    fetcher: () => Promise<T[]>,
): Promise<T[]> {
    const cached = lookupCache.get(key)
    if (cached && cached.expiresAt > Date.now()) return cached.value as T[]

    let call = lookupInFlight.get(key) as Promise<T[] | null> | undefined
    if (!call) {
        call = Promise.resolve()
            .then(fetcher)
            .then((value) => {
                if (value && value.length > 0) storeLookup(key, value)
                return value
            })
            .catch(() => null)
            .finally(() => lookupInFlight.delete(key))
        lookupInFlight.set(key, call)
    }

    let timeoutId: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => {
        timeoutId = setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS)
    })
    const value = await Promise.race([call, timeout]).finally(() =>
        clearTimeout(timeoutId),
    )
    return value && value.length > 0 ? value : []
}

const topTracksOf = (artist: string, limit: number) =>
    cachedLookup(`top::${artist.toLowerCase()}::${limit}`, () =>
        getArtistTopTracks(artist, limit),
    )

const isFresh = (ctx: AutoplayContext, artist: string, title: string) =>
    !ctx.excludedKeys.has(normalizeTrackKey(title, artist))

async function buildPicks(
    ctx: AutoplayContext,
    seedArtist: string,
): Promise<Pick[]> {
    const [seedTop, related] = await Promise.all([
        topTracksOf(seedArtist, SEED_ARTIST_TOP_TRACKS),
        cachedLookup(`similar::${seedArtist.toLowerCase()}`, () =>
            getSimilarArtists(seedArtist, RELATED_ARTISTS),
        ),
    ])
    const picks: Pick[] = seedTop
        .filter((t) => isFresh(ctx, t.artist, t.title))
        .slice(0, SEED_ARTIST_PICKS)
        .map((t) => ({ ...t, weight: 1 }))

    const relatedTop = await Promise.all(
        related.map((a) => topTracksOf(a.name, RELATED_ARTIST_TOP_TRACKS)),
    )
    related.forEach((a, i) => {
        const track = relatedTop[i].find((t) => isFresh(ctx, t.artist, t.title))
        if (!track) return
        const match = Math.min(Math.max(a.match, 0), 1)
        picks.push({ ...track, weight: 0.5 + 0.5 * match })
    })
    return picks
}

/**
 * Seed artist and related artists (#2961): adds the seed artist's own top
 * tracks and the top track of each Last.fm similar artist. Tagged
 * 'seed-similar' so the selector's anchor slot can pick them. Fails open:
 * an error here must never abort the replenish pass.
 */
export async function collectRelatedArtistCandidates(
    ctx: AutoplayContext,
    requestedBy: User | null,
    candidates: Map<string, ScoredTrack>,
    auditCollector?: AutoplayAuditCollector,
): Promise<void> {
    const apply = await prepareRelatedArtistCandidates(ctx, requestedBy)
    await apply(candidates, auditCollector)
}

const NOTHING_TO_APPLY: ApplyCandidates = async () => {}

function warnCollectorFailed(error: unknown): void {
    warnLog({
        message: 'Autoplay: related-artist collector failed',
        error,
    })
}

/**
 * The network half (Last.fm lookups and searches), which never reads the
 * pool, so the refill can run it next to the seed-similar one. Never
 * rejects; the returned step adds the hits and never rejects either.
 */
export async function prepareRelatedArtistCandidates(
    ctx: AutoplayContext,
    requestedBy: User | null,
    /** True once the refill gave up on this run: no further search starts. */
    shouldStop?: () => boolean,
): Promise<ApplyCandidates> {
    try {
        const apply = await prepareRelatedArtistCandidatesUnsafe(
            ctx,
            requestedBy,
            shouldStop,
        )
        return async (candidates, auditCollector) => {
            try {
                await apply(candidates, auditCollector)
            } catch (error) {
                warnCollectorFailed(error)
            }
        }
    } catch (error) {
        warnCollectorFailed(error)
        return NOTHING_TO_APPLY
    }
}

async function prepareRelatedArtistCandidatesUnsafe(
    ctx: AutoplayContext,
    requestedBy: User | null,
    shouldStop?: () => boolean,
): Promise<ApplyCandidates> {
    const seed = ctx.anchorTrack ?? ctx.currentTrack
    const seedArtist = primaryArtistName(seed.author ?? '')
    if (!seedArtist) return NOTHING_TO_APPLY

    const picks = await buildPicks(ctx, seedArtist)
    if (picks.length === 0) return NOTHING_TO_APPLY

    const getArtistTags =
        ctx.genreContext.getArtistTags ?? createArtistTagFetcher()

    // A few searches at a time (see AUTOPLAY_SEARCH_CONCURRENCY); hits are
    // still added in pick order below.
    let failedSearches = 0
    const searched = await mapWithConcurrency(
        picks,
        AUTOPLAY_SEARCH_CONCURRENCY,
        async (pick) => {
            if (shouldStop?.()) return []
            return searchLastFmQuery(
                ctx.queue,
                cleanSearchQuery(pick.title, pick.artist),
                requestedBy,
                spotifySearchBudgetFor(ctx),
            ).catch((error: unknown) => {
                failedSearches++
                debugLog({
                    message: 'Autoplay: related-artist search failed',
                    data: { artist: pick.artist, title: pick.title },
                    error,
                })
                return []
            })
        },
    )
    // One failure only drops its pick; all of them failing is a provider
    // outage, which must stay visible.
    if (failedSearches === picks.length) {
        warnLog({
            message: 'Autoplay: every related-artist search failed',
            data: { seedArtist, searches: picks.length },
        })
    }
    return async (candidates, auditCollector) => {
        const before = candidates.size
        for (const [index, pick] of picks.entries()) {
            const tracks = searched[index] ?? []
            // One track per pick, by the pick's artist: a cover or a title-only
            // match must not take the seed-similar anchor slot.
            const pickArtist = primaryArtistKey(pick.artist)
            await addSeedDerivedHits(
                ctx,
                tracks,
                candidates,
                {
                    boost: RELATED_ARTIST_BOOST,
                    weight: pick.weight,
                    getArtistTags,
                    accept: (t) => primaryArtistKey(t.author) === pickArtist,
                    limit: 1,
                },
                auditCollector,
            )
        }

        debugLog({
            message: 'Autoplay: related-artist candidates collected',
            data: {
                seedArtist,
                picks: picks.length,
                added: candidates.size - before,
            },
        })
    }
}
