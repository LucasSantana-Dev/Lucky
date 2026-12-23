import {
    QueryType,
    type GuildQueue,
    type SearchResult,
    type Track,
} from 'discord-player'
import type { User } from 'discord.js'
import { lastFmLinkService } from '@lucky/shared/services'
import { logAndSwallow, logAndWarn } from '@lucky/shared/utils/error'
import { warnLog } from '@lucky/shared/utils'
import { TimeoutError, withTimeout } from '@lucky/shared/utils/async'
import {
    consumeLastFmSeedSlice,
    consumeBlendedSeedSlice,
    isLovedSeed,
    LASTFM_SEED_COUNT,
} from './lastFmSeeds'
import { getSimilarTracks, getTagTopTracks } from '../../../lastfm'
import { createArtistTagFetcher } from './artistTagCache'
import {
    cleanSearchQuery,
    cleanTitle,
} from '../../../utils/music/searchQueryCleaner'
import type { AutoplayContext, SpotifySearchBudget } from './autoplayContext'
import {
    claimSpotifySearch,
    resetAutoplaySpotifyWindowForTests,
    spotifySearchBudgetFor,
} from './spotifySearchBudget'
import {
    calculateRecommendationScore,
    getGenreFamilies,
} from './candidateScorer'
import { normalizeTrackKey } from './scoringUtils'
import {
    shouldIncludeCandidate,
    upsertScoredCandidate,
} from './candidateCollector'
import type { QueueMetadata } from '../../../types/QueueMetadata'
import { isHostedYoutubeEnabled } from '../../../config/featureFlags'
import {
    SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS,
    TEXT_SEARCH_BLOCKED_EXTRACTORS,
} from '../../../functions/music/commands/play/handlers/resolveProvider'
import {
    deezerSearchText,
    dressWithDeezer,
    findDeezerMatch,
} from '../../../functions/music/commands/play/handlers/deezerCatalogMatch'
import type { ScoredTrack } from './diversitySelector'
import type { AutoplayAuditCollector } from './autoplayAudit'
import { isByArtist, withoutAutoplayEchoes } from './lastFmHits'
import {
    YOUTUBE_ARM_TIMEOUT_MS,
    isYoutubeSearchStalled,
    recordYoutubeSearch,
} from './youtubeSearchBreaker'

const LASTFM_SCORE_BOOST = 0.2
const LOVED_SEED_EXTRA_BOOST = 0.1
const MAX_SIMILAR_LOOKUPS = 15
const SEARCH_RESULTS_LIMIT = 8
const MAX_AUTOPLAY_DURATION_MS = 10 * 60 * 1000
const SOUNDCLOUD_PREVIEW_MS = 31_000
const AUTOPLAY_BUFFER_SIZE = 8
// A YouTube hit this far from Deezer's length is another cut of the song
// (extended, intro, a mix with a skit), not the one Deezer named.
const DEEZER_DURATION_TOLERANCE_MS = 20_000
// Ceiling for one whole text search (Deezer lookup plus up to three engines).
// A healthy one takes 1-2 s (10 seed searches, four at a time, finish in
// 4-5 s); an engine that never answers used to hold the refill until its
// 30 s deadline (LUCKY-8G).
export const SEARCH_QUERY_TIMEOUT_MS = 5_000

const SPOTIFY_SEARCH_WINDOW = 20
const SPOTIFY_SEARCH_MIN_SAMPLES = 10
const SPOTIFY_SEARCH_EMPTY_RATE_THRESHOLD = 0.8
const SPOTIFY_SEARCH_WARN_COOLDOWN_MS = 5 * 60 * 1000

export {
    MAX_SPOTIFY_SEARCHES_PER_REPLENISH,
    claimSpotifySearch,
    spotifySearchBudgetFor,
} from './spotifySearchBudget'

// Rolling window of recent SPOTIFY_SEARCH outcomes (true = had results).
let spotifySearchResults: boolean[] = []
let spotifySearchWarnedAt = 0

/**
 * Tracks whether recent SPOTIFY_SEARCH calls (from both `searchLastFmQuery`
 * and `collectBroadFallbackCandidates`) came back empty.
 *
 * `discord-player-spotify`'s `search()` swallows API errors and returns an
 * empty result instead of throwing, so a Spotify outage looks identical to a
 * genuine "no match" and the `engines exhausted` warn below never fires for
 * it (#2134, #2207). This gives that degraded state its own signal: both
 * outcomes stay in the rolling window, and once at least
 * SPOTIFY_SEARCH_MIN_SAMPLES calls have landed and the empty rate crosses
 * SPOTIFY_SEARCH_EMPTY_RATE_THRESHOLD, warn once (rate-limited by
 * SPOTIFY_SEARCH_WARN_COOLDOWN_MS). Keeping successes in the window means an
 * intermittent outage still registers, and a short run of ordinary no-match
 * queries does not.
 */
export function recordSpotifySearchResult(
    hadResults: boolean,
    now: number = Date.now(),
): void {
    spotifySearchResults.push(hadResults)
    if (spotifySearchResults.length > SPOTIFY_SEARCH_WINDOW) {
        spotifySearchResults.shift()
    }

    const total = spotifySearchResults.length
    if (total < SPOTIFY_SEARCH_MIN_SAMPLES) return

    const emptyCount = spotifySearchResults.filter((r) => !r).length
    if (emptyCount / total < SPOTIFY_SEARCH_EMPTY_RATE_THRESHOLD) return

    if (now - spotifySearchWarnedAt < SPOTIFY_SEARCH_WARN_COOLDOWN_MS) return
    spotifySearchWarnedAt = now

    warnLog({
        message: `Autoplay: Spotify search returned nothing for ${emptyCount} of the last ${total} queries`,
    })
}

/** Test hook: clears the rolling window and the warn cooldown. */
export function resetSpotifySearchTracking(): void {
    spotifySearchResults = []
    spotifySearchWarnedAt = 0
    resetAutoplaySpotifyWindowForTests()
}

export async function collectLastFmCandidates(
    ctx: AutoplayContext,
    requestedBy: User,
    candidates: Map<string, ScoredTrack>,
    contributionWeights?: Map<string, number>,
    auditCollector?: AutoplayAuditCollector,
): Promise<void> {
    const metadata = ctx.queue.metadata as QueueMetadata
    const vcMemberIds = metadata?.vcMemberIds ?? []

    const otherUserIds = vcMemberIds.filter((id) => id !== requestedBy.id)

    let seedSlice: { artist: string; title: string }[] = []
    if (otherUserIds.length > 0) {
        const linkedUsers = await Promise.all(
            [requestedBy.id, ...otherUserIds].map(async (id) => {
                const link = await lastFmLinkService.getByDiscordId(id)
                return link?.lastFmUsername ? id : null
            }),
        )
        const linkedUserIds = linkedUsers.filter(
            (id) => id !== null,
        ) as string[]

        if (linkedUserIds.length > 1) {
            seedSlice = await consumeBlendedSeedSlice(
                linkedUserIds,
                LASTFM_SEED_COUNT,
                contributionWeights,
            )
        } else if (linkedUserIds.length === 1) {
            seedSlice = await consumeLastFmSeedSlice(
                linkedUserIds[0],
                LASTFM_SEED_COUNT,
            )
        }
    } else {
        seedSlice = await consumeLastFmSeedSlice(
            requestedBy.id,
            LASTFM_SEED_COUNT,
        )
    }

    seedSlice = withoutAutoplayEchoes(seedSlice, ctx.persistentHistory)
    if (seedSlice.length === 0) return

    const getArtistTags =
        ctx.genreContext.getArtistTags ?? createArtistTagFetcher()
    const currentTrackTags = ctx.genreContext.currentTrackTags ?? []
    const sessionGenreFamilies =
        ctx.genreContext.sessionGenreFamilies ?? new Set<string>()
    const currentTrackFamilies = getGenreFamilies(currentTrackTags)
    const spotifyBudget = spotifySearchBudgetFor(ctx)
    // Profile tracks are the listener's library, not the session's seed, so
    // the flat Last.fm boost only applies when the hit shares a genre family
    // with the session. Fail closed: unknown on either side means no boost
    // (the track stays in the pool, #2956).
    const earnsProfileBoost = (tags: string[]): boolean => {
        const families = getGenreFamilies(tags)
        if (families.size === 0) return false
        for (const family of families) {
            if (
                sessionGenreFamilies.has(family) ||
                currentTrackFamilies.has(family)
            ) {
                return true
            }
        }
        return false
    }

    for (const seed of seedSlice) {
        if (candidates.size >= AUTOPLAY_BUFFER_SIZE) break
        const isLoved = isLovedSeed(requestedBy.id, seed.artist, seed.title)
        const lovedBoost = isLoved ? LOVED_SEED_EXTRA_BOOST : 0
        const query = cleanSearchQuery(seed.title, seed.artist)
        const tracks = await searchLastFmQuery(
            ctx.queue,
            query,
            requestedBy,
            spotifyBudget,
            (t) => isByArtist(t, seed.artist),
        )
        for (const track of tracks) {
            if (
                !shouldIncludeCandidate(
                    track,
                    ctx.excludedUrls,
                    ctx.excludedKeys,
                    candidates,
                )
            )
                continue
            const normalizedKey = normalizeTrackKey(track.title, track.author)
            const dislikedWeight = ctx.dislikedWeights.get(normalizedKey)
            if (dislikedWeight !== undefined && dislikedWeight > 0.5) continue
            const tags = await getArtistTags(track.author)
            const rec = calculateRecommendationScore({
                candidate: track,
                currentTrack: ctx.currentTrack,
                recentArtists: ctx.recentArtists,
                likedWeights: ctx.likedWeights,
                likedArtistWeights: ctx.likedArtistWeights,
                dislikedArtistWeights: ctx.dislikedArtistWeights,
                preferredArtistKeys: ctx.preferredArtistKeys,
                blockedArtistKeys: ctx.blockedArtistKeys,
                autoplayMode: ctx.autoplayMode,
                artistFrequency: ctx.artistFrequency,
                recentArtistIndices: ctx.recentArtistIndices,
                seedArtistStreak: ctx.seedArtistStreak,
                autoplayOnlyArtistPicks: ctx.autoplayOnlyArtistPicks,
                implicitDislikeKeys: ctx.implicitDislikeKeys,
                implicitLikeKeys: ctx.implicitLikeKeys,
                dislikedWeights: ctx.dislikedWeights,
                sessionMood: ctx.sessionMood,
                // Seeds are the user's Last.fm profile, not the session seed,
                // so these are not inside the session's safe radius: keep the
                // strict genre guard (ADR 2026-06-07, addendum 2026-09-29).
                seedDerived: false,
                genreContext: {
                    candidateTags: tags,
                    currentTrackTags,
                    sessionGenreFamilies,
                },
                replayFrequentTrackIds: ctx.replayFrequentTrackIds,
                replayFrequentArtists: ctx.replayFrequentArtists,
            })
            upsertScoredCandidate(
                candidates,
                track,
                {
                    score: earnsProfileBoost(tags)
                        ? rec.score + LASTFM_SCORE_BOOST + lovedBoost
                        : rec.score,
                    source: isLoved ? 'lastfm-loved' : 'lastfm-profile',
                    signals: rec.signals,
                    veto: rec.veto,
                },
                auditCollector,
            )
            // One song per Last.fm entry: stop at the first hit that
            // survives, a vetoed one leaves room for the next upload.
            if (!rec.veto) break
        }

        const similar = await getSimilarTracks(
            seed.artist,
            cleanTitle(seed.title),
        )
        for (const s of similar.slice(0, MAX_SIMILAR_LOOKUPS)) {
            const query = cleanSearchQuery(s.title, s.artist)
            const tracks = await searchLastFmQuery(
                ctx.queue,
                query,
                requestedBy,
                spotifyBudget,
                (t) => isByArtist(t, s.artist),
            )
            for (const track of tracks) {
                if (
                    !shouldIncludeCandidate(
                        track,
                        ctx.excludedUrls,
                        ctx.excludedKeys,
                        candidates,
                    )
                )
                    continue
                const normalizedKey = normalizeTrackKey(
                    track.title,
                    track.author,
                )
                const dislikedWeight = ctx.dislikedWeights.get(normalizedKey)
                if (dislikedWeight !== undefined && dislikedWeight > 0.5)
                    continue
                const tags = await getArtistTags(track.author)
                const rec = calculateRecommendationScore({
                    candidate: track,
                    currentTrack: ctx.currentTrack,
                    recentArtists: ctx.recentArtists,
                    likedWeights: ctx.likedWeights,
                    likedArtistWeights: ctx.likedArtistWeights,
                    dislikedArtistWeights: ctx.dislikedArtistWeights,
                    preferredArtistKeys: ctx.preferredArtistKeys,
                    blockedArtistKeys: ctx.blockedArtistKeys,
                    autoplayMode: ctx.autoplayMode,
                    artistFrequency: ctx.artistFrequency,
                    recentArtistIndices: ctx.recentArtistIndices,
                    seedArtistStreak: ctx.seedArtistStreak,
                    autoplayOnlyArtistPicks: ctx.autoplayOnlyArtistPicks,
                    implicitDislikeKeys: ctx.implicitDislikeKeys,
                    implicitLikeKeys: ctx.implicitLikeKeys,
                    dislikedWeights: ctx.dislikedWeights,
                    sessionMood: ctx.sessionMood,
                    seedDerived: false,
                    genreContext: {
                        candidateTags: tags,
                        currentTrackTags,
                        sessionGenreFamilies,
                    },
                    replayFrequentTrackIds: ctx.replayFrequentTrackIds,
                    replayFrequentArtists: ctx.replayFrequentArtists,
                })
                upsertScoredCandidate(
                    candidates,
                    track,
                    {
                        score:
                            (rec.score +
                                (earnsProfileBoost(tags)
                                    ? LASTFM_SCORE_BOOST
                                    : 0)) *
                            (0.5 + 0.5 * Math.min(Math.max(s.match, 0), 1)),
                        source: 'lastfm-similar',
                        signals: rec.signals,
                        veto: rec.veto,
                    },
                    auditCollector,
                )
                // One song per Last.fm entry: stop at the first hit that
                // survives, a vetoed one leaves room for the next upload.
                if (!rec.veto) break
            }
            if (candidates.size >= AUTOPLAY_BUFFER_SIZE) break
        }
    }

    // Sparse-artist fallback: if similar tracks yielded < 3 candidates,
    // use the current track's dominant genre tag to find tracks in-genre.
    if (candidates.size < 3 && seedSlice.length > 0) {
        const dominantTags = await getArtistTags(ctx.currentTrack.author)
        const dominantTag = dominantTags[0]
        if (dominantTag) {
            const tagTracks = await getTagTopTracks(dominantTag, 20).catch(
                () => [],
            )
            for (const t of tagTracks.slice(0, 5)) {
                const tagQuery = cleanSearchQuery(t.title, t.artist)
                const found = await searchLastFmQuery(
                    ctx.queue,
                    tagQuery,
                    requestedBy,
                    spotifyBudget,
                    (hit) => isByArtist(hit, t.artist),
                )
                for (const track of found) {
                    if (
                        !shouldIncludeCandidate(
                            track,
                            ctx.excludedUrls,
                            ctx.excludedKeys,
                            candidates,
                        )
                    )
                        continue
                    const normalizedKey = normalizeTrackKey(
                        track.title,
                        track.author,
                    )
                    const dislikedWeight =
                        ctx.dislikedWeights.get(normalizedKey)
                    if (dislikedWeight !== undefined && dislikedWeight > 0.5)
                        continue
                    const tags = await getArtistTags(track.author)
                    const rec = calculateRecommendationScore({
                        candidate: track,
                        currentTrack: ctx.currentTrack,
                        recentArtists: ctx.recentArtists,
                        likedWeights: ctx.likedWeights,
                        likedArtistWeights: ctx.likedArtistWeights,
                        dislikedArtistWeights: ctx.dislikedArtistWeights,
                        preferredArtistKeys: ctx.preferredArtistKeys,
                        blockedArtistKeys: ctx.blockedArtistKeys,
                        autoplayMode: ctx.autoplayMode,
                        artistFrequency: ctx.artistFrequency,
                        recentArtistIndices: ctx.recentArtistIndices,
                        seedArtistStreak: ctx.seedArtistStreak,
                        autoplayOnlyArtistPicks: ctx.autoplayOnlyArtistPicks,
                        implicitDislikeKeys: ctx.implicitDislikeKeys,
                        implicitLikeKeys: ctx.implicitLikeKeys,
                        dislikedWeights: ctx.dislikedWeights,
                        sessionMood: ctx.sessionMood,
                        genreContext: {
                            candidateTags: tags,
                            currentTrackTags,
                            sessionGenreFamilies,
                        },
                        replayFrequentTrackIds: ctx.replayFrequentTrackIds,
                        replayFrequentArtists: ctx.replayFrequentArtists,
                    })
                    upsertScoredCandidate(
                        candidates,
                        track,
                        {
                            score: rec.score + LASTFM_SCORE_BOOST,
                            source: 'lastfm-genre-fallback',
                            signals: rec.signals,
                            veto: rec.veto,
                        },
                        auditCollector,
                    )
                    // One song per Last.fm entry: stop at the first hit that
                    // survives, a vetoed one leaves room for the next upload.
                    if (!rec.veto) break
                }
                if (candidates.size >= 3) break
            }
        }
    }
}

// Only the Spotify arm is metered; the other engines are always allowed.
function mayUseEngine(
    engine: QueryType,
    spotifyBudget?: SpotifySearchBudget,
): boolean {
    return (
        engine !== QueryType.SPOTIFY_SEARCH || claimSpotifySearch(spotifyBudget)
    )
}

function searchOptionsFor(engine: QueryType, requestedBy: User | null) {
    return {
        // A session restored after a restart has no requester (#3072).
        ...(requestedBy ? { requestedBy } : {}),
        searchEngine: engine,
        // SpotifyExtractor claims every plain-text query whatever the
        // engine, so without this the YouTube and AUTO arms were
        // Spotify searches too: when Spotify returned nothing, every
        // arm did, and autoplay found no candidates (2026-10-19).
        // youtubei claims any text too, so the SoundCloud arm blocks it.
        ...(engine === QueryType.SPOTIFY_SEARCH
            ? {}
            : {
                  blockExtractors:
                      engine === QueryType.SOUNDCLOUD_SEARCH
                          ? SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS
                          : TEXT_SEARCH_BLOCKED_EXTRACTORS,
              }),
    }
}

function recordSpotifyOutcome(engine: QueryType, hadResults: boolean): void {
    if (engine === QueryType.SPOTIFY_SEARCH) {
        recordSpotifySearchResult(hadResults)
    }
}

const asksYoutube = (engine: QueryType): boolean =>
    engine === QueryType.YOUTUBE_SEARCH || engine === QueryType.AUTO

/** Whether YouTube was already silent for the query at hand. */
type ArmState = { youtubeSilent: boolean }

const skipsYoutube = (state: ArmState): boolean =>
    state.youtubeSilent || isYoutubeSearchStalled()

/** One engine's search; a YouTube one gives up early and is recorded. */
async function searchEngineArm(
    queue: GuildQueue,
    query: string,
    engine: QueryType,
    requestedBy: User | null,
    state: ArmState,
): Promise<SearchResult> {
    const search = queue.player.search(
        query,
        searchOptionsFor(engine, requestedBy),
    )
    if (!asksYoutube(engine)) return search
    try {
        // Only silence is recorded here: the player turns a refused search
        // into an empty result, and youtubeSearchGuard sees the real answer.
        return await withTimeout(
            search,
            YOUTUBE_ARM_TIMEOUT_MS,
            'autoplay YouTube search',
        )
    } catch (error) {
        if (error instanceof TimeoutError) {
            recordYoutubeSearch(error)
            state.youtubeSilent = true
        }
        throw error
    }
}

/** Not over the autoplay cap, and not one of SoundCloud's 30 s previews. */
function hasPlayableLength(track: Track, engine: QueryType): boolean {
    if (!track.durationMS) return true
    if (track.durationMS > MAX_AUTOPLAY_DURATION_MS) return false
    return (
        engine !== QueryType.SOUNDCLOUD_SEARCH ||
        track.durationMS > SOUNDCLOUD_PREVIEW_MS
    )
}

function nearDeezerLength(track: Track, deezerMs: number | null): boolean {
    if (!deezerMs || !track.durationMS) return true
    return Math.abs(track.durationMS - deezerMs) <= DEEZER_DURATION_TOLERANCE_MS
}

/**
 * Deezer is the catalog of record (Luk, 2026-12-06): a Last.fm song is named
 * on Deezer, YouTube is searched with Deezer's "Artist Title", and the first
 * upload that passes `accept` (checked on the upload's own channel, so a
 * re-upload by an unrelated channel still fails it), has Deezer's length and
 * is the same song is shown under Deezer's title, artist and cover. Spotify
 * is not asked, which keeps its development-mode quota for the reserve.
 * While YouTube does not answer, the same song is looked up on SoundCloud.
 * Null when Deezer has no match or no such upload exists; the engine list
 * then runs as before.
 */
async function searchThroughDeezer(
    queue: GuildQueue,
    query: string,
    requestedBy: User | null,
    state: ArmState,
    accept?: (track: Track) => boolean,
): Promise<Track | null> {
    const match = await findDeezerMatch(query)
    if (!match) return null
    const engine = skipsYoutube(state)
        ? QueryType.SOUNDCLOUD_SEARCH
        : QueryType.YOUTUBE_SEARCH
    try {
        const result = await searchEngineArm(
            queue,
            deezerSearchText(match),
            engine,
            requestedBy,
            state,
        )
        const found = result.tracks.find(
            (t) =>
                hasPlayableLength(t, engine) &&
                (!accept || accept(t)) &&
                nearDeezerLength(t, match.durationMs) &&
                dressWithDeezer(t, match),
        )
        return found ?? null
    } catch (err) {
        logAndSwallow(err, 'lastFmSeeder.searchThroughDeezer', { query })
        return null
    }
}

/**
 * Text search for autoplay candidates, bounded by SEARCH_QUERY_TIMEOUT_MS.
 * A search that runs late counts as no result, not as a failure: callers
 * keep their "every search failed" warning for searches that threw. The
 * late search is left to finish; the timeout is logged so it stays visible.
 */
export async function searchLastFmQuery(
    ...args: Parameters<typeof searchLastFmQueryUnbounded>
): Promise<Track[]> {
    try {
        return await withTimeout(
            searchLastFmQueryUnbounded(...args),
            SEARCH_QUERY_TIMEOUT_MS,
            'searchLastFmQuery',
        )
    } catch (error) {
        if (!(error instanceof TimeoutError)) throw error
        warnLog({
            message: 'Autoplay: text search timed out, counted as no result',
            data: { query: args[1], timeoutMs: SEARCH_QUERY_TIMEOUT_MS },
        })
        return []
    }
}

async function searchLastFmQueryUnbounded(
    queue: GuildQueue,
    query: string,
    requestedBy: User | null,
    spotifyBudget?: SpotifySearchBudget,
    // Hits that fail this do not count: with none left the next engine runs,
    // so a YouTube page of re-uploads does not end the search (#3515).
    accept?: (track: Track) => boolean,
): Promise<Track[]> {
    // HOSTED_YOUTUBE_ENABLED (decisions/2026-09-27-music-first-positioning.md
    // point 3): no extractor is registered to serve YOUTUBE_SEARCH when
    // disabled, so drop it from the arm list instead of paying for a
    // guaranteed miss. AUTO also defaults to a YouTube search for a plain-text
    // query, so it is just as much a guaranteed
    // miss here; swap it for SOUNDCLOUD_SEARCH instead of dropping the last
    // arm entirely.
    const engines: QueryType[] = isHostedYoutubeEnabled()
        ? [QueryType.SPOTIFY_SEARCH, QueryType.YOUTUBE_SEARCH, QueryType.AUTO]
        : [QueryType.SPOTIFY_SEARCH, QueryType.SOUNDCLOUD_SEARCH]
    const state: ArmState = { youtubeSilent: false }
    if (isHostedYoutubeEnabled()) {
        const named = await searchThroughDeezer(
            queue,
            query,
            requestedBy,
            state,
            accept,
        )
        if (named) return [named]
    }
    let hadError = false
    for (const listed of engines) {
        const useSoundcloud = asksYoutube(listed) && skipsYoutube(state)
        const engine = useSoundcloud ? QueryType.SOUNDCLOUD_SEARCH : listed
        if (!mayUseEngine(engine, spotifyBudget)) continue
        try {
            const result = await searchEngineArm(
                queue,
                query,
                engine,
                requestedBy,
                state,
            )
            // Raw API count, same meaning as in candidateFallback: a hit
            // whose tracks all exceed the duration cap is not an outage.
            recordSpotifyOutcome(engine, result.tracks.length > 0)
            const tracks = result.tracks
                .filter(
                    (t) =>
                        hasPlayableLength(t, engine) && (!accept || accept(t)),
                )
                .slice(0, SEARCH_RESULTS_LIMIT)
            if (tracks.length > 0) return tracks
        } catch (err) {
            recordSpotifyOutcome(engine, false)
            // Debug per engine — a single engine failing while another
            // succeeds is normal fallback, not worth alerting on.
            hadError = true
            logAndSwallow(err, 'lastFmSeeder.searchLastFmQuery', {
                query,
                engine: String(engine),
            })
        }
        // SoundCloud stands in for every YouTube arm: once is enough.
        if (useSoundcloud) break
    }
    if (hadError) {
        // Warn once engines are exhausted with no result AND at least one
        // engine actually threw (not just "no match") — an empty result
        // with zero errors is a genuine "no match", not a failure worth
        // surfacing (#2134). This can fire when only *some* engines threw
        // and the rest simply found nothing, hence "at least one", not "all".
        logAndWarn(
            new Error('No engine produced results; at least one threw'),
            'lastFmSeeder.searchLastFmQuery.exhausted',
            { query },
        )
    }
    return []
}
