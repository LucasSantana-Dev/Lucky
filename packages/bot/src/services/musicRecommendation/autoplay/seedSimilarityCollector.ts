import type { User } from 'discord.js'
import { debugLog, warnLog } from '@lucky/shared/utils'
import { getSimilarTracks } from '../../../lastfm'
import { createArtistTagFetcher } from './artistTagCache'
import {
    cleanSearchQuery,
    cleanTitle,
    splitArtistAndSong,
} from '../../../utils/music/searchQueryCleaner'
import type { AutoplayContext } from './autoplayContext'
import type { ScoredTrack } from './diversitySelector'
import type { AutoplayAuditCollector } from './autoplayAudit'
import { mapWithConcurrency } from '@lucky/shared/utils/async'
import { searchLastFmQuery, spotifySearchBudgetFor } from './lastFmSeeder'
import { addSeedDerivedHits } from './seedDerivedHits'
import { AUTOPLAY_SEARCH_CONCURRENCY } from './searchConcurrency'
import {
    normalizeText,
    primaryArtistKey,
    primaryArtistName,
} from '../../../utils/music/trackNormalization'
import { getDeezerArtistRadio } from '../../../deezer/deezerApi'

// Boost applied to every seed-similar candidate. Sits above the lastfm-similar
// boost (0.2) so the seed-grounded spine outranks weaker collateral sources
// when scores are otherwise close.
const SEED_SIMILAR_BOOST = 0.25
// Cap the number of similar tracks we look up + search per pass to bound
// Last.fm calls (~5 req/s public limit) and replenish latency.
const MAX_SEED_SIMILAR = 10
// Hard ceiling on the Last.fm similar fetch so a slow/hanging request never
// stalls the replenish pass; on timeout we fall through to the other sources.
const SEED_SIMILAR_TIMEOUT_MS = 2000
const SIMILAR_CACHE_TTL_MS = 60 * 60 * 1000
const SIMILAR_CACHE_MAX = 200

type SimilarTrack = {
    artist: string
    title: string
    match: number
    // Deezer picks exist because Spotify or Last.fm fell short: they are
    // resolved without spending the refill's Spotify searches.
    fromDeezer?: true
}

// Below this many Last.fm suggestions the spine tops up from Deezer's artist
// radio, so a Last.fm outage, a 403 or an artist Last.fm barely knows still
// grounds autoplay on the song playing, with no Spotify call.
const MIN_SIMILAR_BEFORE_DEEZER = 5
// Deezer gives an order, not a score: its picks weigh like a middling
// Last.fm match (weight 0.75 below).
const DEEZER_MATCH = 0.5
// The radio mixes in the seed artist's own songs; a couple is enough.
const MAX_DEEZER_SAME_ARTIST = 2
// An empty budget: searchLastFmQuery then skips Spotify and goes to YouTube.
// Frozen: claimSpotifySearch never decrements a budget at 0.
const NO_SPOTIFY_SEARCHES = Object.freeze({ remaining: 0 }) as {
    remaining: number
}

// Per-seed-track cache of Last.fm similar lookups. Keyed by artist::title so a
// repeated seed (deep-dive, loop) reuses the result for ~1h instead of hitting
// Last.fm every cycle. Only non-empty results are cached so a transient
// timeout/failure is retried on the next pass.
const similarCache = new Map<
    string,
    { tracks: SimilarTrack[]; expiresAt: number }
>()

const similarInFlight = new Map<string, Promise<SimilarTrack[] | null>>()

function storeSimilar(key: string, tracks: SimilarTrack[]): void {
    // Drop any existing (expired) entry for this key first so the size
    // check reflects live capacity: Map.set updates in place without
    // reordering, which would otherwise leave the cache under capacity
    // when refreshing a non-oldest expired entry.
    similarCache.delete(key)
    if (similarCache.size >= SIMILAR_CACHE_MAX) {
        const oldest = similarCache.keys().next().value
        if (oldest) similarCache.delete(oldest)
    }
    similarCache.set(key, {
        tracks,
        expiresAt: Date.now() + SIMILAR_CACHE_TTL_MS,
    })
}

// Resolves to null when Last.fm times out or errors, so callers can tell a
// failed lookup from a genuine "no similar tracks". The cache is filled when
// Last.fm answers, even after this refill gave up waiting, so a slow seed is
// ready for the next refill instead of timing out again every time.
async function fetchSeedSimilar(
    artist: string,
    title: string,
): Promise<SimilarTrack[] | null> {
    const key = `${artist.toLowerCase()}::${title.toLowerCase()}`
    const cached = similarCache.get(key)
    if (cached && cached.expiresAt > Date.now()) return cached.tracks

    let call = similarInFlight.get(key)
    if (!call) {
        call = getSimilarTracks(artist, cleanTitle(title), MAX_SEED_SIMILAR)
            .then((tracks) => {
                if (tracks && tracks.length > 0) storeSimilar(key, tracks)
                return tracks
            })
            .catch(() => null)
            .finally(() => similarInFlight.delete(key))
        similarInFlight.set(key, call)
    }

    let timeoutId: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => {
        timeoutId = setTimeout(() => resolve(null), SEED_SIMILAR_TIMEOUT_MS)
    })
    return Promise.race([call, timeout]).finally(() => {
        if (timeoutId) clearTimeout(timeoutId)
    })
}

/**
 * Songs from Deezer's radio for the seed's artist, minus the seed itself and
 * all but MAX_DEEZER_SAME_ARTIST of the artist's own. Tries the author first,
 * then the artist named in an "Artist - Song" upload title.
 */
export async function fetchDeezerSimilar(
    author: string,
    title: string,
): Promise<SimilarTrack[]> {
    const fromAuthor = await deezerPicks(primaryArtistName(author), [title])
    if (fromAuthor.length > 0) return fromAuthor
    const parsed = splitArtistAndSong(title, author)
    if (!parsed?.artist?.trim()) return []
    if (primaryArtistKey(parsed.artist) === primaryArtistKey(author)) return []
    return deezerPicks(parsed.artist, [title, parsed.song])
}

async function deezerPicks(
    artistName: string,
    seedTitles: string[],
): Promise<SimilarTrack[]> {
    if (!artistName.trim()) return []
    const radio = await getDeezerArtistRadio(artistName)
    const artistKey = primaryArtistKey(artistName)
    const seedTitleKeys = new Set(
        seedTitles.map((t) => normalizeText(cleanTitle(t))),
    )
    let sameArtist = 0
    const picks: SimilarTrack[] = []
    for (const track of radio) {
        const isSeedArtist = primaryArtistKey(track.artist) === artistKey
        if (
            isSeedArtist &&
            seedTitleKeys.has(normalizeText(cleanTitle(track.title)))
        ) {
            continue
        }
        if (isSeedArtist && ++sameArtist > MAX_DEEZER_SAME_ARTIST) continue
        picks.push({
            artist: track.artist,
            title: track.title,
            match: DEEZER_MATCH,
            fromDeezer: true,
        })
        if (picks.length >= MAX_SEED_SIMILAR) break
    }
    return picks
}

function withDeezerTopUp(
    lastFm: SimilarTrack[],
    deezer: SimilarTrack[],
): SimilarTrack[] {
    const seen = new Set(
        lastFm.map(
            (s) =>
                `${primaryArtistKey(s.artist)}::${normalizeText(cleanTitle(s.title))}`,
        ),
    )
    const merged = [...lastFm]
    for (const s of deezer) {
        if (merged.length >= MAX_SEED_SIMILAR) break
        const key = `${primaryArtistKey(s.artist)}::${normalizeText(cleanTitle(s.title))}`
        if (seen.has(key)) continue
        seen.add(key)
        merged.push(s)
    }
    return merged
}

async function fetchSeedSimilarForTrack(
    author: string,
    title: string,
): Promise<SimilarTrack[]> {
    const lastFm = await fetchLastFmSimilarForTrack(author, title)
    if (lastFm.length >= MIN_SIMILAR_BEFORE_DEEZER) return lastFm
    const deezer = await fetchDeezerSimilar(author, title).catch(() => [])
    return withDeezerTopUp(lastFm, deezer)
}

async function fetchLastFmSimilarForTrack(
    author: string,
    title: string,
): Promise<SimilarTrack[]> {
    const similar = (await fetchSeedSimilar(author, title)) ?? []
    if (similar.length > 0) return similar
    // A YouTube upload's author is the channel ("MoonWalker777"), which
    // Last.fm does not know, so the lookup above finds nothing. Its title
    // usually carries "Artist - Song": retry with those. Matters most while
    // Spotify is down and /play lands on YouTube (2026-10-19).
    const parsed = splitArtistAndSong(title, author)
    if (!parsed) return similar
    const fromTitle = await fetchSeedSimilar(parsed.artist, parsed.song)
    // A timeout or error is not a "no match": stop here instead of chaining
    // a third lookup onto a slow Last.fm.
    if (fromTitle === null) return []
    if (fromTitle.length > 0) return fromTitle
    // "Song - Artist" uploads: with no author overlap the parser reads the
    // title as "Artist - Song", so the pair above comes out swapped.
    return (await fetchSeedSimilar(parsed.song, parsed.artist)) ?? []
}

/**
 * Seed-similarity spine: grounds autoplay on Last.fm `track.getSimilar` for the
 * currently-playing track, independent of whether any user has linked Last.fm.
 *
 * This is the tag-independent backbone source — `collectLastFmCandidates` only
 * runs for users with a linked Last.fm account, and the deprecated Spotify
 * recommendations endpoint returns little for this app, so without this source
 * an unlinked session collapses to genre-top-tracks (mainstream) and drifts.
 *
 * Guardrails: the fetch is wrapped in a 2s timeout + a ~1h per-seed cache and
 * capped to MAX_SEED_SIMILAR lookups; on empty/timeout it simply returns so the
 * other collectors and the broad fallback still run (never stalls the queue).
 */
export async function collectSeedSimilarCandidates(
    ctx: AutoplayContext,
    requestedBy: User | null,
    candidates: Map<string, ScoredTrack>,
    auditCollector?: AutoplayAuditCollector,
): Promise<void> {
    const apply = await prepareSeedSimilarCandidates(ctx, requestedBy)
    await apply(candidates, auditCollector)
}

/** Adds the hits a prepare step found to the pool, in a fixed order. */
export type ApplyCandidates = (
    candidates: Map<string, ScoredTrack>,
    auditCollector?: AutoplayAuditCollector,
) => Promise<void>

const NOTHING_TO_APPLY: ApplyCandidates = async () => {}

/**
 * The network half of collectSeedSimilarCandidates: the Last.fm lookup and
 * every search, none of which reads the pool. Split out so the refill can
 * run it next to the related-artist one; the returned step adds the hits.
 */
export async function prepareSeedSimilarCandidates(
    ctx: AutoplayContext,
    requestedBy: User | null,
    /** True once the refill gave up on this run: no further search starts. */
    shouldStop?: () => boolean,
): Promise<ApplyCandidates> {
    const seed = ctx.anchorTrack ?? ctx.currentTrack
    const seedArtist = seed.author?.trim()
    const seedTitle = seed.title?.trim()
    if (!seedArtist || !seedTitle) return NOTHING_TO_APPLY

    const similar = await fetchSeedSimilarForTrack(seedArtist, seedTitle)
    if (similar.length === 0) return NOTHING_TO_APPLY

    const getArtistTags =
        ctx.genreContext.getArtistTags ?? createArtistTagFetcher()

    // No early-out on pool size: this is the seed-similarity SPINE, so the
    // current-track anchor must always land — even when collectRecommendation-
    // Candidates already filled the pool from (possibly drifted) history seeds.
    // `similar` is already capped at MAX_SEED_SIMILAR by the fetch; the larger
    // pool only widens the diverse-selection choice downstream.
    // The searches run a few at a time (see AUTOPLAY_SEARCH_CONCURRENCY);
    // the hits are still added in Last.fm's order below.
    let failedSearches = 0
    const searched = await mapWithConcurrency(
        similar,
        AUTOPLAY_SEARCH_CONCURRENCY,
        async (s) => {
            if (shouldStop?.()) return []
            return searchLastFmQuery(
                ctx.queue,
                cleanSearchQuery(s.title, s.artist),
                requestedBy,
                s.fromDeezer
                    ? NO_SPOTIFY_SEARCHES
                    : spotifySearchBudgetFor(ctx),
            ).catch((error: unknown) => {
                failedSearches++
                debugLog({
                    message: 'Autoplay: seed-similar search failed',
                    data: { artist: s.artist, title: s.title },
                    error,
                })
                return []
            })
        },
    )
    // One failure only drops its pick; all of them failing is a provider
    // outage, which must stay visible.
    if (failedSearches === similar.length) {
        warnLog({
            message: 'Autoplay: every seed-similar search failed',
            data: { seedArtist, seedTitle, searches: similar.length },
        })
    }
    return async (candidates, auditCollector) => {
        for (const [index, s] of similar.entries()) {
            const tracks = searched[index] ?? []
            // Last.fm returns `match` on a 0..1 scale. Weight by it but keep
            // seed-similar competitive — the weight is clamped to [0.5, 1.0]
            // (never weighted below 0.5 even on a weak match), so the spine
            // still grounds a thin pool.
            const weight = 0.5 + 0.5 * Math.min(Math.max(s.match, 0), 1)
            // The search is text-only: its other hits are lyric re-uploads and
            // look-alike titles by unrelated channels. Keep one hit by the
            // similar artist; anything else is word matching, not relatedness
            // (#3042).
            const similarArtist = primaryArtistKey(s.artist)
            await addSeedDerivedHits(
                ctx,
                tracks,
                candidates,
                {
                    boost: SEED_SIMILAR_BOOST,
                    weight,
                    getArtistTags,
                    accept: (t) => primaryArtistKey(t.author) === similarArtist,
                    limit: 1,
                },
                auditCollector,
            )
        }

        debugLog({
            message: 'Autoplay: seed-similar candidates collected',
            data: {
                seedArtist,
                seedTitle,
                similarCount: similar.length,
                total: candidates.size,
                source: 'seed-similar',
            },
        })
    }
}
