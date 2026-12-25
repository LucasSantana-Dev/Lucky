import type { Track, GuildQueue } from 'discord-player'
import type { User } from 'discord.js'
import { debugLog, errorLog, warnLog } from '@lucky/shared/utils'
import { withTimeout } from '../../../handlers/player/withTimeout'
import type { AutoplayContext, SpotifySearchBudget } from './autoplayContext'
import { AutoplayAuditCollector } from './autoplayAudit'
import type { SourceCount } from './autoplayAudit'
import { recommendationFeedbackService } from '../feedbackService'
import { recordRecommendationOutcome } from '../../../services/musicRecommendation/recommendationTelemetry'
import {
    trackHistoryService,
    guildSettingsService,
    spotifyLinkService,
    premiumService,
    type TrackHistoryEntry,
} from '@lucky/shared/services'
import {
    getArtistPopularity,
    getArtistGenres,
} from '../../../spotify/spotifyApi'
import { detectSessionMood } from './sessionMood'
import {
    collectRecommendationCandidates,
    SERTANEJO_TAGS,
} from './candidateCollector'
import type { SkipStateProvider } from './skipStateProvider'
import {
    createArtistTagFetcher,
    hasGenreTag,
    type ArtistTagFetcher,
} from './artistTagCache'
import { getGenreFamilies, RECENCY_WINDOW_TRACKS } from './candidateScorer'
import {
    ARTIST_FEEDBACK_WEIGHT_CAP,
    buildArtistFeedbackWeights,
    normalizeText,
    seedFirstTier,
} from './scoringUtils'
import {
    buildExcludedUrls,
    buildExcludedKeys,
    selectDiverseCandidates,
    addSelectedTracks,
    purgeDuplicatesOfCurrentTrack,
    type ScoredTrack,
} from './diversitySelector'
import { collectLastFmCandidates, spotifySearchBudgetFor } from './lastFmSeeder'
import {
    prepareSeedSimilarCandidates,
    type ApplyCandidates,
} from './seedSimilarityCollector'
import { prepareRelatedArtistCandidates } from './relatedArtistCollector'
import {
    collectTasteArtistCandidates,
    TASTE_ARTISTS_PER_PASS,
} from './tasteArtistCollector'
import { pickTasteArtistsForPass, rankTasteArtists } from './tasteArtists'
import { normalizeArtistKey } from '@lucky/shared/utils/artistKey'
import { isAnchorTrack, selectAnchorSeeds } from './anchorSeeds'
import { serializeBasis } from './recommendationBasis'
import { cleanAuthor } from '../../../utils/music/searchQueryCleaner'
import {
    normalizeTrackKey,
    primaryArtistKey,
} from '../../../utils/music/trackNormalization'
import type { QueueMetadata } from '../../../types/QueueMetadata'
import { autoplayHistoryReplayTracksTotal } from '../../../utils/monitoring/prometheus'
import {
    collectBroadFallbackCandidates,
    collectGenreCandidates,
    interleaveByArtist,
} from '../candidateFallback'
import { buildVcContributionWeights } from './vcWeights'
import { getRejectionCounts } from './candidateContracts'
import { getRequestedBy } from './requester'
import { getAllHistoryTracks } from '../../../utils/music/historyTracks'
import {
    dedupeReplayPool,
    leastRecentFirst,
    preferRequested,
    recentlyPlayedKeys,
    resolvePersistentHistoryReplay,
} from './persistentHistoryReplay'
import { spotifyTasteOfMembers } from '../../../spotify/spotifyListeningTaste'
import { artistRoomInWindow } from './artistShare'
import { resolveStationFallback } from './stationFallback'
import { markRefillSettled, markRefillStarted } from './refillInFlight'
import { refillFromFocus } from './focusRefill'
import { getSessionFocus } from './sessionFocus'

// Autoplay backfill target. Reduced from 8→2 to prevent over-queueing: when
// too many songs are queued ahead, most get evicted before playerStart without
// recording terminal telemetry events, leaving recommendations stuck pending.
// Queue just-in-time (1-2 songs) so most picks get a chance to emit playerStart
// or playerSkip/playerFinish. Premium guilds get 2× to handle longer sessions.
// See PremiumService.isPremium and issue #1585.
const AUTOPLAY_BUFFER_SIZE = 2
const AUTOPLAY_BUFFER_SIZE_PREMIUM = 4
const HISTORY_SEED_LIMIT = 3
// Per-cycle budget for the broad fallback Spotify search: two queries each
// with their own network round-trips. Caps the tail so the cycle p95 stays
// under 8s (#2870).
const BROAD_FALLBACK_TIMEOUT_MS = 4_000
// Two artist searches; YouTube answers in about a second each.
const TASTE_TIMEOUT_MS = 4_000
// Wall-clock budget, from the moment the seed-similar and related-artist
// searches start, before the refill goes on without whichever has not
// answered. Healthy refills finish them in 4-5 s (total 5-8 s); skip bursts
// took 20-27 s and hit the 30 s deadline (LUCKY-8G). 12 s is above twice the
// healthy case and leaves 18 s for the rest of the refill.
const SEED_SEARCHES_BUDGET_MS = 12_000
// After the budget the searches in flight may still run for one search
// timeout (5 s, SEARCH_QUERY_TIMEOUT_MS in lastFmSeeder.ts) plus a second.
const SEED_SEARCHES_GRACE_MS = 6_000
// How many in-session history tracks to replay when every collector returns
// empty (#2870). The song heard longest ago leads, see enqueueAndFinalize.
const HISTORY_REPLAY_LIMIT = 2
const MAX_TRACKS_PER_ARTIST = 2
const MAX_TRACKS_PER_SOURCE = 3
// 'similar' mode popularity re-rank: a mild gradient (popularity/100 × weight)
// applied POST-selection to the genre-safe candidates, so well-known songs are
// favoured over obscure name-matches without pulling in new (off-genre) tracks.
const SIMILAR_POPULARITY_WEIGHT = 0.12
const POPULARITY_RERANK_HEAD = 5
// Flat boost for the discover/popular mode thresholds.
const POPULARITY_MODE_BOOST = 0.12

/**
 * Post-selection popularity boost for a candidate, by autoplay mode. Applied to
 * already-selected (genre-safe, de-duped) candidates only, so it reorders
 * vetted tracks without introducing new (off-genre) ones.
 * - popular:  flat boost for high-popularity (≥70) artists
 * - discover: flat boost for low-popularity (≤40) artists
 * - similar:  mild gradient favouring well-known artists (tie-breaker)
 */
export function popularityBoost(
    mode: 'similar' | 'discover' | 'popular',
    popularity: number,
): number {
    if (mode === 'popular') return popularity >= 70 ? POPULARITY_MODE_BOOST : 0
    if (mode === 'discover') return popularity <= 40 ? POPULARITY_MODE_BOOST : 0
    return (popularity / 100) * SIMILAR_POPULARITY_WEIGHT
}

// Concurrency lock: prevents duplicate queue insertions when playerStart and
// playerFinish events fire within milliseconds (playerStart + playerFinish) cannot both read
// the same exclusion sets and independently select the same track.
export const REPLENISH_DEADLINE_MS = 30_000
const replenishLocks = new Map<string, Promise<boolean>>()

// Per-guild counter for query diversity across multiple replenish calls.
const replenishCounters = new Map<string, number>()

// Session mood cache: recomputed only after 3+ new tracks play, preventing
// per-cycle mood flips from transient history changes.
const sessionMoodCache = new Map<
    string,
    { mood: import('./sessionMood').SessionMood; historyLen: number }
>()

/**
 * Mark queued autoplay recommendations that won't be played as "rejected"
 * to prevent them from staying pending forever. Called when:
 * 1. purging duplicate variations of current track
 * 2. replacing an old autoplay cycle with a new one
 *
 * These recommendations never reach playerStart, so they must be explicitly
 * rejected to get accurate telemetry coverage (target: ≥80% terminal events).
 */
async function cancelPendingRecommendations(
    queue: GuildQueue,
    tracksToCancel: Track[],
): Promise<void> {
    if (!tracksToCancel?.length) return

    const cancellationWrites = tracksToCancel.map((track) => {
        const isAutoplay =
            (track.metadata as { isAutoplay?: boolean } | undefined)
                ?.isAutoplay === true
        if (isAutoplay) {
            // Record as 'rejected' since these tracks never got a chance to play
            return recordRecommendationOutcome({
                guildId: queue.guild.id,
                trackId: track.id,
                outcome: 'rejected',
            })
        }
        return Promise.resolve()
    })

    await Promise.all(cancellationWrites).catch((err) => {
        errorLog({
            message: 'Error recording cancelled recommendation outcomes',
            error: err,
        })
    })
}

/**
 * Resolves false when the refill failed (already logged), so a caller that
 * can retry knows to. It never rejects: several callers are event listeners
 * with no catch of their own.
 */
export function replenishQueue(
    queue: GuildQueue,
    finishedTrack?: Track,
    skipStateProvider?: SkipStateProvider,
    options: {
        /**
         * Checked again right before tracks are added: false when a /stop or
         * /clear landed while the refill was searching. Such a run adds
         * nothing and resolves true, since it did not fail.
         */
        shouldEnqueue?: () => boolean
    } = {},
): Promise<boolean> {
    const guildId = queue.guild.id
    const prev = replenishLocks.get(guildId) ?? Promise.resolve()
    // Bounded so one hung DB or Redis call cannot hold the guild's chain, and
    // with it waitForReplenish, forever (#2981). The orphaned run may still
    // finish later; the next refill re-derives its state from the queue.
    const next = prev.then(() => {
        // Flipped on timeout so the orphaned run skips its queue write and
        // cannot enqueue against stale state next to the retry.
        const run: ReplenishRun = {
            cancelled: false,
            shouldEnqueue: options.shouldEnqueue,
        }
        return withTimeout(
            _replenishQueue(queue, finishedTrack, skipStateProvider, run),
            REPLENISH_DEADLINE_MS,
            'replenishQueue',
        ).catch((error) => {
            run.cancelled = true
            // The steps that finished; the one that hung is the next one
            // (a timed-out run never writes its audit, LUCKY-8G).
            errorLog({
                message: 'Autoplay refill exceeded its deadline',
                error,
                data: { guildId, phasesDone: run.phasesDone?.() ?? '' },
            })
            return false
        })
    })
    const lock = next.catch(() => false)
    replenishLocks.set(guildId, lock)
    // Counted from the call, so a refill queued behind another one also
    // keeps the queue from reading as abandoned (refillInFlight.ts).
    markRefillStarted(guildId)
    void lock.then((ok) => markRefillSettled(guildId, ok))
    return next
}

/**
 * Settles once no refill is queued for this guild, including any queued
 * while it was waiting. Resolves false when the last refill failed, so the
 * caller can leave its retry running instead of marking a stop.
 */
export async function waitForReplenish(guildId: string): Promise<boolean> {
    let lock: Promise<boolean> | undefined
    let succeeded: boolean
    do {
        lock = replenishLocks.get(guildId)
        succeeded = (await lock) ?? true
    } while (replenishLocks.get(guildId) !== lock)
    return succeeded
}

type ReplenishRun = {
    cancelled: boolean
    shouldEnqueue?: () => boolean
    /** Steps finished so far, for the deadline log. */
    phasesDone?: () => string
}

function isWanted(run: ReplenishRun): boolean {
    return run.shouldEnqueue?.() !== false
}

async function _replenishQueue(
    queue: GuildQueue,
    finishedTrack?: Track,
    skipStateProvider?: SkipStateProvider,
    run: ReplenishRun = { cancelled: false },
): Promise<boolean> {
    const startTime = Date.now()
    const guildId = queue.guild.id
    // Steps before the audit collector exists; replayed into it below.
    const earlyPhases: Array<[string, number]> = []
    let lapStartedAt = startTime
    const lap = (name: string): number => {
        const now = Date.now()
        const ms = now - lapStartedAt
        lapStartedAt = now
        earlyPhases.push([name, ms])
        return ms
    }
    run.phasesDone = () =>
        earlyPhases.map(([name, ms]) => `${name}=${ms}`).join(' ')
    const sourcesCounts: Record<string, SourceCount> = {
        recommendation: 0,
        seedSimilar: 0,
        lastfm: 0,
        fallback: 0,
        genre: 0,
        taste: 0,
    }

    try {
        debugLog({
            message: 'Replenishing queue',
            data: { guildId, queueSize: queue.tracks.size },
        })

        const gatingResult = await evaluateGatingChecks(queue, finishedTrack)
        if (!gatingResult) return true
        lap('gate')
        const { currentTrack, missingTracks } = gatingResult

        // /play dj, artist and genre: only songs of what was asked for. When
        // an artist or genre has none, nothing else fills in (the caller
        // retries); a DJ session falls back to the normal autoplay.
        const focus = getSessionFocus(queue)
        const wanted = run.shouldEnqueue
        // A focus set or dropped during the search makes these picks stale.
        run.shouldEnqueue = () =>
            getSessionFocus(queue) === focus && wanted?.() !== false
        if (focus) {
            const added = await refillFromFocus(
                queue,
                focus,
                currentTrack,
                missingTracks,
                () => !run.cancelled && isWanted(run),
            )
            lap('focus')
            if (added > 0 || !isWanted(run)) return true
            if (focus.kind !== 'dj') return false
        }

        const {
            allHistoryTracks,
            sessionMood,
            historyTracks,
            requestedBy,
            vcMemberIds,
            allMemberIds,
        } = await extractSeedAndSessionMood(
            queue,
            currentTrack,
            skipStateProvider,
        )
        lap('session')
        const {
            likedWeights,
            dislikedWeights,
            likedArtistWeights,
            dislikedArtistWeights,
            persistentHistory,
            guildSettings,
            implicitDislikeKeys: _implicitDislikeKeys,
            implicitLikeKeys,
            mergedImplicitDislikeKeys,
            preferredArtistKeys,
            blockedArtistKeys,
            contributionWeights,
            autoplayMode,
            replayFrequency,
        } = await fetchFeedbackAndHistoryData(
            queue,
            requestedBy,
            vcMemberIds,
            allMemberIds,
            allHistoryTracks,
        )
        lap('feedback')
        const {
            excludedUrls,
            excludedKeys,
            recentArtists,
            recentArtistIndices,
            artistFrequency,
            seedArtistStreak,
            autoplayOnlyArtistPicks,
        } = buildExclusionAndDerivedSignals(
            queue,
            currentTrack,
            allHistoryTracks,
            historyTracks,
            persistentHistory,
        )
        // Seed and genre-anchor only on tracks people asked for or kept
        // (#2934): skipped or unvetted autoplay picks must not steer the
        // next picks, or the session drifts one pick at a time.
        const anchorSignals = {
            likedWeights,
            implicitLikeKeys,
            implicitDislikeKeys: mergedImplicitDislikeKeys,
        }
        const seedTracks = selectAnchorSeeds(
            currentTrack,
            allHistoryTracks,
            anchorSignals,
            HISTORY_SEED_LIMIT + 1,
        )
        const anchorTrack = seedTracks[0]
        const anchorHistory = allHistoryTracks.filter((t) =>
            isAnchorTrack(t, anchorSignals),
        )
        // Built once and shared with the collectors below, as before the
        // decomposition: the fetcher carries a per-pass memo cache.
        const getArtistTags = await buildArtistTagFetcher(requestedBy)
        const { currentTrackTags, sessionGenreFamilies, blockSertanejo } =
            await buildGenreTagContext(
                queue,
                anchorTrack,
                anchorHistory,
                guildSettings,
                getArtistTags,
            )
        lap('tags')
        const autoplayContext: AutoplayContext = {
            queue,
            excludedUrls,
            excludedKeys,
            dislikedWeights,
            likedWeights,
            likedArtistWeights,
            dislikedArtistWeights,
            preferredArtistKeys,
            blockedArtistKeys,
            currentTrack,
            anchorTrack,
            recentArtists,
            autoplayMode,
            artistFrequency,
            implicitDislikeKeys: mergedImplicitDislikeKeys,
            implicitLikeKeys,
            sessionMood,
            genreContext: {
                getArtistTags,
                currentTrackTags,
                sessionGenreFamilies,
            },
            replayFrequentTrackIds: replayFrequency?.trackIds ?? new Set(),
            replayFrequentArtists: replayFrequency?.artists ?? new Set(),
            recentArtistIndices,
            seedArtistStreak,
            autoplayOnlyArtistPicks,
            tasteMemberIds: allMemberIds,
            persistentHistory,
            auditCollector: auditCollectorWith(earlyPhases),
            artistRoom: artistRoomInWindow(
                [
                    ...queue.tracks.toArray().reverse(),
                    currentTrack,
                    ...allHistoryTracks.filter((t) => t !== currentTrack),
                ],
                missingTracks,
            ),
        }

        const audit = autoplayContext.auditCollector
        if (audit) run.phasesDone = () => audit.phaseSummary()

        const { candidates, sourcesCounts: finalSourcesCounts } =
            await collectAllCandidates(
                autoplayContext,
                seedTracks,
                requestedBy,
                blockSertanejo,
                guildSettings,
                contributionWeights,
                { missingTracks, isCancelled: () => run.cancelled },
            )

        debugLog({
            message: 'Autoplay: candidate pool ready',
            data: {
                guildId,
                candidateCount: candidates.size,
                missingTracks,
                autoplayMode,
                currentTrack: currentTrack.title,
            },
        })

        Object.assign(sourcesCounts, finalSourcesCounts)

        lapStartedAt = Date.now()
        const enriched = await selectAndRerankCandidates(
            candidates,
            missingTracks,
            sessionMood,
            currentTrack,
            autoplayMode,
            requestedBy,
            {
                reserveAnchor: !hasQueuedSeedSimilarPick(queue),
                artistRoom: autoplayContext.artistRoom,
            },
        )
        autoplayContext.auditCollector?.recordPhase(
            'select',
            Date.now() - lapStartedAt,
        )

        if (run.cancelled) {
            debugLog({
                message: 'Autoplay: refill passed its deadline, not enqueueing',
                data: { guildId },
            })
            return false
        }
        if (!isWanted(run)) {
            debugLog({
                message: 'Autoplay: refill no longer wanted, not enqueueing',
                data: { guildId },
            })
            return true
        }

        await enqueueAndFinalize(
            autoplayContext,
            enriched,
            candidates,
            requestedBy,
            sourcesCounts,
            startTime,
            {
                session: allHistoryTracks,
                persisted: persistentHistory,
                isCancelled: () => run.cancelled || !isWanted(run),
            },
        )
        return true
    } catch (error) {
        errorLog({ message: 'Error replenishing queue:', error })
        return false
    }
}

function auditCollectorWith(
    phases: Array<[string, number]>,
): AutoplayAuditCollector {
    const collector = new AutoplayAuditCollector()
    for (const [name, ms] of phases) collector.recordPhase(name, ms)
    return collector
}

/**
 * Evaluate gating checks: currentTrack presence, purge duplicates, buffer size,
 * skip-rate circuit breaker. Returns {currentTrack, missingTracks} or null.
 */
export async function evaluateGatingChecks(
    queue: GuildQueue,
    finishedTrack?: Track,
): Promise<{ currentTrack: Track; missingTracks: number } | null> {
    const currentTrack = queue.currentTrack ?? finishedTrack ?? null
    if (!currentTrack) return null

    // Record evicted duplicate recommendations as rejected to improve telemetry
    // coverage. These tracks never get a chance to emit playerStart.
    const purgedTracks = purgeDuplicatesOfCurrentTrack(queue, currentTrack)
    await cancelPendingRecommendations(queue, purgedTracks)

    const bufferSize = (await premiumService.isPremium(queue.guild.id))
        ? AUTOPLAY_BUFFER_SIZE_PREMIUM
        : AUTOPLAY_BUFFER_SIZE
    const autoplayInQueue = [...queue.tracks.toArray()].filter(
        (t) =>
            (t.metadata as { isAutoplay?: boolean } | undefined)?.isAutoplay ===
            true,
    ).length
    const missingTracks = bufferSize - autoplayInQueue
    if (missingTracks <= 0) return null

    return { currentTrack, missingTracks }
}

/**
 * Extract seed tracks, session mood, history, and member context.
 */
export async function extractSeedAndSessionMood(
    queue: GuildQueue,
    currentTrack: Track,
    skipStateProvider?: SkipStateProvider,
): Promise<{
    allHistoryTracks: Track[]
    sessionMood: import('./sessionMood').SessionMood
    historyTracks: Track[]
    seedTracks: Track[]
    requestedBy: User | null
    vcMemberIds: string[]
    allMemberIds: string[]
}> {
    const allHistoryTracks = getAllHistoryTracks(queue)
    const replenishGuildId = queue.guild.id
    const guildMoodCache = sessionMoodCache.get(replenishGuildId)
    const sessionMood =
        guildMoodCache &&
        Math.abs(allHistoryTracks.length - guildMoodCache.historyLen) < 3
            ? guildMoodCache.mood
            : (() => {
                  const mood = detectSessionMood(
                      allHistoryTracks,
                      skipStateProvider?.() ?? 0,
                  )
                  sessionMoodCache.set(replenishGuildId, {
                      mood,
                      historyLen: allHistoryTracks.length,
                  })
                  return mood
              })()
    const historyTracks = allHistoryTracks.slice(0, HISTORY_SEED_LIMIT)
    const seedTracks = [currentTrack, ...historyTracks].slice(
        0,
        HISTORY_SEED_LIMIT + 1,
    )
    const requestedBy = getRequestedBy(queue, currentTrack)
    const metadata = queue.metadata as QueueMetadata | undefined
    const vcMemberIds = metadata?.vcMemberIds ?? []
    const allMemberIds = Array.from(
        new Set([...(requestedBy?.id ? [requestedBy.id] : []), ...vcMemberIds]),
    )

    return {
        allHistoryTracks,
        sessionMood,
        historyTracks,
        seedTracks,
        requestedBy,
        vcMemberIds,
        allMemberIds,
    }
}

function mergeMaxWeights(maps: Map<string, number>[]): Map<string, number> {
    const merged = new Map<string, number>()
    for (const map of maps) {
        for (const [key, weight] of map) {
            merged.set(key, Math.max(merged.get(key) ?? 0, weight))
        }
    }
    return merged
}

function unionKeys(sets: Set<string>[]): Set<string> {
    return new Set(sets.flatMap((set) => [...set]))
}

// Skip/stop artist dislikes (#2933) stack on voted ones under the same cap.
function addCappedWeights(
    base: Map<string, number>,
    extra: Map<string, number>,
): Map<string, number> {
    const merged = new Map(base)
    for (const [key, weight] of extra) {
        merged.set(
            key,
            Math.min(
                (merged.get(key) ?? 0) + weight,
                ARTIST_FEEDBACK_WEIGHT_CAP,
            ),
        )
    }
    return merged
}

const MAX_FEEDBACK_MEMBERS = 10

/**
 * Fetch feedback and history data: liked/disliked weights, persistent history,
 * guild settings, implicit signals, preferred/blocked artists, replay frequency.
 */
export async function fetchFeedbackAndHistoryData(
    queue: GuildQueue,
    requestedBy: User | null,
    vcMemberIds: string[],
    allMemberIds: string[],
    allHistoryTracks: Track[],
): Promise<{
    likedWeights: Map<string, number>
    dislikedWeights: Map<string, number>
    likedArtistWeights: Map<string, number>
    dislikedArtistWeights: Map<string, number>
    persistentHistory: TrackHistoryEntry[]
    guildSettings: {
        autoplayMode?: 'similar' | 'discover' | 'popular'
        blockSertanejo?: boolean
        autoplayGenres?: string[]
    } | null
    implicitDislikeKeys: Set<string>
    implicitLikeKeys: Set<string>
    mergedImplicitDislikeKeys: Set<string>
    preferredArtistKeys: Set<string>
    blockedArtistKeys: Set<string>
    contributionWeights: Map<string, number>
    autoplayMode: 'similar' | 'discover' | 'popular'
    replayFrequency: { trackIds: Set<string>; artists: Set<string> }
}> {
    // Every listener's votes count, not just the requester's (#2933). Each id
    // costs several DB reads per refill, so a crowded channel is capped (the
    // requester comes first). An empty id keeps the old single-lookup
    // behaviour when nobody is known.
    const feedbackUserIds =
        allMemberIds.length > 0
            ? allMemberIds.slice(0, MAX_FEEDBACK_MEMBERS)
            : ['']
    const [
        likedWeights,
        dislikedWeights,
        persistentHistory,
        guildSettings,
        implicitDislikeKeys,
        implicitLikeKeys,
        allPreferredSets,
        allBlockedSets,
        replayFrequency,
    ] = await Promise.all([
        Promise.all(
            feedbackUserIds.map((id) =>
                recommendationFeedbackService.getLikedTrackWeights(
                    queue.guild.id,
                    id,
                ),
            ),
        ).then(mergeMaxWeights),
        Promise.all(
            feedbackUserIds.map((id) =>
                recommendationFeedbackService.getDislikedTrackWeights(
                    queue.guild.id,
                    id,
                ),
            ),
        ).then(mergeMaxWeights),
        trackHistoryService.getTrackHistory(queue.guild.id, 150),
        guildSettingsService.getGuildSettings(queue.guild.id),
        Promise.all(
            feedbackUserIds.map((id) =>
                recommendationFeedbackService.getImplicitDislikeKeys(id),
            ),
        ).then(unionKeys),
        Promise.all(
            feedbackUserIds.map((id) =>
                recommendationFeedbackService.getImplicitLikeKeys(id),
            ),
        ).then(unionKeys),
        Promise.all(
            allMemberIds.map((id) =>
                recommendationFeedbackService.getPreferredArtistKeys(
                    queue.guild.id,
                    id,
                ),
            ),
        ),
        Promise.all(
            allMemberIds.map((id) =>
                recommendationFeedbackService.getBlockedArtistKeys(
                    queue.guild.id,
                    id,
                ),
            ),
        ),
        // Async wrapper so even a synchronous throw (e.g. method absent on
        // a partial service double) degrades to the empty no-boost result
        (async () => {
            try {
                return await trackHistoryService.getReplayFrequentTracks(
                    queue.guild.id,
                )
            } catch {
                return {
                    trackIds: new Set<string>(),
                    artists: new Set<string>(),
                }
            }
        })(),
    ])

    // Merge guild-scoped implicit dislike keys with user-level keys so skip
    // signals always reach the scorer, even when requestedBy is undefined.
    const guildImplicitDislikeKeys =
        recommendationFeedbackService.getGuildImplicitDislikeKeys(
            queue.guild.id,
        )
    const mergedImplicitDislikeKeys = new Set([
        ...implicitDislikeKeys,
        ...guildImplicitDislikeKeys,
    ])

    const preferredArtistKeys = new Set(allPreferredSets.flatMap((s) => [...s]))
    const blockedArtistKeys = new Set(allBlockedSets.flatMap((s) => [...s]))
    const contributionWeights =
        vcMemberIds.length > 1
            ? buildVcContributionWeights(allHistoryTracks, vcMemberIds)
            : new Map<string, number>()
    const autoplayMode = guildSettings?.autoplayMode ?? 'similar'
    if (persistentHistory.length === 0) {
        debugLog({
            message:
                'Autoplay: no play history yet for this guild (first session or history window empty)',
            data: { guildId: queue.guild.id },
        })
    }

    return {
        likedWeights,
        dislikedWeights,
        likedArtistWeights: buildArtistFeedbackWeights(likedWeights),
        dislikedArtistWeights: addCappedWeights(
            buildArtistFeedbackWeights(dislikedWeights),
            recommendationFeedbackService.getGuildImplicitArtistDislikeWeights(
                queue.guild.id,
            ),
        ),
        persistentHistory,
        guildSettings,
        implicitDislikeKeys,
        implicitLikeKeys,
        mergedImplicitDislikeKeys,
        preferredArtistKeys,
        blockedArtistKeys,
        contributionWeights,
        autoplayMode,
        replayFrequency,
    }
}

/**
 * Build exclusion sets and derived signal maps: excludedUrls, excludedKeys,
 * recentArtists, recentArtistIndices, artistFrequency.
 */
export function buildExclusionAndDerivedSignals(
    queue: GuildQueue,
    currentTrack: Track,
    allHistoryTracks: Track[],
    historyTracks: Track[],
    persistentHistory: TrackHistoryEntry[],
): {
    excludedUrls: Set<string>
    excludedKeys: Set<string>
    recentArtists: Set<string>
    recentArtistIndices: Map<string, number>
    artistFrequency: Map<string, number>
    seedArtistStreak: number
    autoplayOnlyArtistPicks: Map<string, number>
} {
    const excludedUrls = buildExcludedUrls(
        queue,
        currentTrack,
        allHistoryTracks,
        persistentHistory,
    )
    const excludedKeys = buildExcludedKeys(
        queue,
        currentTrack,
        allHistoryTracks,
        persistentHistory,
    )
    debugLog({
        message: 'Autoplay: exclusion sets built',
        data: {
            guildId: queue.guild.id,
            excludedUrlCount: excludedUrls.size,
            excludedKeyCount: excludedKeys.size,
            queueHistoryTracks: allHistoryTracks.length,
            seedHistoryTracks: historyTracks.length,
            persistentHistory: persistentHistory.length,
        },
    })
    const recentArtists = buildRecentArtists(currentTrack, historyTracks)
    // Recency-decay needs the real recent queue, not the 3-track seed sample
    // (HISTORY_SEED_LIMIT) — otherwise the linear-decay window never fills and
    // every recent artist gets a near-max penalty. Feed it the fuller history.
    const recentArtistIndices = buildRecentArtistIndices(
        currentTrack,
        allHistoryTracks,
    )
    const artistFrequency = buildArtistFrequency(persistentHistory)
    const seedArtistStreak = countSeedArtistStreak(
        currentTrack,
        allHistoryTracks,
    )

    const autoplayOnlyArtistPicks = buildAutoplayOnlyArtistPicks(
        currentTrack,
        allHistoryTracks,
    )

    return {
        excludedUrls,
        excludedKeys,
        recentArtists,
        recentArtistIndices,
        artistFrequency,
        seedArtistStreak,
        autoplayOnlyArtistPicks,
    }
}

function isAutoplayPick(track: Track): boolean {
    return (
        (track.metadata as { isAutoplay?: boolean } | undefined)?.isAutoplay ===
        true
    )
}

/**
 * Session artists that only autoplay has picked, keyed by primary artist with
 * the pick count (current track included). An artist anyone asked for in the
 * session is dropped: that is a person's taste, not autoplay feeding on its
 * own picks.
 */
export function buildAutoplayOnlyArtistPicks(
    currentTrack: Track,
    allHistoryTracks: Track[],
): Map<string, number> {
    const picks = new Map<string, number>()
    const requested = new Set<string>()
    for (const track of [currentTrack, ...allHistoryTracks]) {
        const artist = primaryArtistKey(track.author ?? '')
        if (!artist) continue
        if (isAutoplayPick(track)) {
            picks.set(artist, (picks.get(artist) ?? 0) + 1)
        } else {
            requested.add(artist)
        }
    }
    for (const artist of requested) picks.delete(artist)
    return picks
}

/** True when an autoplay pick from the seed's artist or related artists is still queued. */
function hasQueuedSeedSimilarPick(queue: GuildQueue): boolean {
    return queue.tracks.toArray().some((track) => {
        const metadata = track.metadata as
            { isAutoplay?: boolean; recommendationSource?: string } | undefined
        return (
            metadata?.isAutoplay === true &&
            metadata.recommendationSource === 'seed-similar'
        )
    })
}

/** Current track plus the newest history tracks by the same primary artist. */
function countSeedArtistStreak(
    currentTrack: Track,
    allHistoryTracks: Track[],
): number {
    const artist = primaryArtistKey(currentTrack.author ?? '')
    let streak = 1
    for (const track of allHistoryTracks) {
        if (!artist || primaryArtistKey(track.author ?? '') !== artist) break
        streak++
    }
    return streak
}

/**
 * Helper to build the artist tag fetcher with optional Spotify token.
 */
export async function buildArtistTagFetcher(
    requestedBy: User | null,
): Promise<ArtistTagFetcher> {
    const spotifyToken = requestedBy?.id
        ? await Promise.resolve(
              spotifyLinkService.getValidAccessToken(requestedBy.id),
          ).catch(() => null)
        : null

    return createArtistTagFetcher(
        spotifyToken
            ? (artist) => getArtistGenres(spotifyToken, artist)
            : undefined,
    )
}

/**
 * Build genre/tag context: current track tags, session genre families,
 * sertanejo detection, and block flag.
 */
export async function buildGenreTagContext(
    queue: GuildQueue,
    currentTrack: Track,
    historyTracks: Track[],
    guildSettings: { blockSertanejo?: boolean } | null,
    // Takes the fetcher rather than building its own: createArtistTagFetcher
    // memoizes per instance, so a second one would re-run getValidAccessToken
    // and hand the collectors a cold cache for artists this pass already looked up.
    getArtistTags: ArtistTagFetcher,
): Promise<{
    currentTrackTags: string[]
    sessionGenreFamilies: Set<string>
    blockSertanejo: boolean
}> {
    // Parallelize tag fetching for current track + genre family detection
    const [currentTrackTags, sessionGenreFamilies] = await Promise.all([
        getArtistTags(currentTrack.author),
        detectSessionGenreFamilies(historyTracks, getArtistTags),
    ])
    // The playing track is the freshest signal: when the listener switches
    // genre by hand, the history still holds the old family, and the veto
    // must not reject candidates that match what is playing now.
    if (sessionGenreFamilies.size > 0 && currentTrackTags.length > 0) {
        for (const family of getGenreFamilies(currentTrackTags)) {
            sessionGenreFamilies.add(family)
        }
    }

    // Preserve this guard exactly — replenisher.spec.ts:93-95 mocks artistTagCache
    // WITHOUT hasGenreTag and only passes because this guard short-circuits when
    // currentTrackTags.length === 0
    const seedIsSertanejo =
        currentTrackTags.length > 0
            ? hasGenreTag(currentTrackTags, SERTANEJO_TAGS)
            : false
    // Block sertanejo candidates unless the seed itself is sertanejo — fail-open
    // when tags are absent (Last.fm unlinked) to avoid over-filtering.
    // Allow guild to opt-out via blockSertanejo setting (defaults to true).
    const blockSertanejo =
        guildSettings?.blockSertanejo !== false && !seedIsSertanejo

    const guildId = queue.guild.id
    debugLog({
        message: 'Autoplay: genre context built',
        data: {
            guildId,
            currentTrackTagCount: currentTrackTags.length,
            sessionGenreFamilies: Array.from(sessionGenreFamilies),
            blockSertanejo,
        },
    })

    return {
        currentTrackTags,
        sessionGenreFamilies,
        blockSertanejo,
    }
}

/**
 * Broad fallback runs two Spotify searches that can stall for 10-25s without a
 * timeout. Race against BROAD_FALLBACK_TIMEOUT_MS so the cycle budget stays
 * under 8s p95 (#2870). The collector writes into a scratch map that is
 * returned only if it finishes in time, so a stalled search cannot mutate a
 * later pass; on timeout or error the result is empty.
 */
async function collectBroadFallbackWithTimeout(
    autoplayContext: AutoplayContext,
): Promise<Map<string, ScoredTrack>> {
    const scratch = new Map<string, ScoredTrack>()
    const finished = await settlesWithin(
        collectBroadFallbackCandidates(
            autoplayContext,
            scratch,
            autoplayContext.auditCollector,
        ),
        BROAD_FALLBACK_TIMEOUT_MS,
    )
    return finished ? scratch : new Map()
}

/**
 * True when the work resolves within `ms`; false when it rejects or runs
 * late. Late work keeps running, so callers give it a scratch map and only
 * merge on true.
 */
async function settlesWithin(
    work: Promise<unknown>,
    ms: number,
): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const finished = await Promise.race([
        work.then(
            () => true,
            () => false,
        ),
        new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), ms)
        }),
    ])
    if (timer) clearTimeout(timer)
    return finished
}

/**
 * Taste artists step: the preferred and most requested artists of the people
 * in the call become a source, searched on whatever engine is up. Skipped
 * when seed-grounded picks already fill the gap, since taste picks only fill
 * the slots those leave (same tiering as the Last.fm library, #3335).
 */
/**
 * How long a refill waits for the Spotify taste of the call. The first read
 * per person takes a few calls; it keeps running and the next refill uses it.
 */
const SPOTIFY_TASTE_WAIT_MS = 1500

async function collectTasteStep(
    autoplayContext: AutoplayContext,
    candidates: Map<string, ScoredTrack>,
    replenishCount: number,
    missingTracks?: number,
): Promise<SourceCount> {
    if (
        missingTracks !== undefined &&
        seedCoversBuffer(
            candidates,
            missingTracks,
            autoplayContext.currentTrack,
            !hasQueuedSeedSimilarPick(autoplayContext.queue),
            autoplayContext.artistRoom,
        )
    ) {
        return { skipped: true, reason: 'seed-covered' }
    }
    const guildId = autoplayContext.queue.guild.id
    const memberIds = autoplayContext.tasteMemberIds ?? []
    // Async wrapper so a failing (or absent) lookup degrades to history only.
    const preferredNames = await (async () => {
        try {
            return await recommendationFeedbackService.getPreferredArtistNames(
                guildId,
                memberIds,
            )
        } catch {
            return [] as string[]
        }
    })()
    const excludeKeys = new Set(
        [
            ...autoplayContext.blockedArtistKeys,
            autoplayContext.currentTrack.author,
            ...autoplayContext.recentArtists,
        ]
            .map((name) => normalizeArtistKey(cleanAuthor(name ?? '')))
            .filter(Boolean),
    )
    const spotify = await spotifyTasteOfMembers(
        memberIds,
        SPOTIFY_TASTE_WAIT_MS,
    )
    const ranked = rankTasteArtists({
        preferredNames,
        history: autoplayContext.persistentHistory ?? [],
        memberIds,
        excludeKeys,
        spotify,
    })
    if (ranked.length === 0) return { skipped: true, reason: 'no-taste' }
    const artists = pickTasteArtistsForPass(
        ranked,
        replenishCount,
        TASTE_ARTISTS_PER_PASS,
    )
    const scratch = new Map(candidates)
    const finished = await settlesWithin(
        collectTasteArtistCandidates(
            autoplayContext,
            artists,
            scratch,
            autoplayContext.auditCollector,
        ),
        TASTE_TIMEOUT_MS,
    )
    const before = candidates.size
    // A late search keeps writing to its scratch map, never to the pool.
    if (finished) for (const [k, v] of scratch) candidates.set(k, v)
    debugLog({
        message: 'Autoplay: taste artist candidates',
        data: {
            guildId,
            artists: artists.map((a) => a.name),
            reasons: artists.map((a) => a.reason),
            added: candidates.size - before,
            timedOut: !finished,
            source: 'taste',
        },
    })
    return candidates.size - before
}

/**
 * True when seed-grounded picks alone fill the buffer gap. Last.fm library
 * picks only fill the slots those leave (#3335), so collecting them would
 * spend their Spotify searches for nothing. Dry-runs the selector with the
 * final pass's anchor reservation and the default per-artist cap (the
 * deep-dive cap is wider). It asks for one spare pick: the final pass
 * re-jitters scores, so near-ties can land in another order there.
 */
function seedCoversBuffer(
    candidates: Map<string, ScoredTrack>,
    missingTracks: number,
    currentTrack: Track,
    reserveAnchor: boolean,
    artistRoom?: ReadonlyMap<string, number>,
): boolean {
    const needed = missingTracks + 1
    const picks = selectDiverseCandidates(
        candidates,
        needed,
        MAX_TRACKS_PER_ARTIST,
        MAX_TRACKS_PER_SOURCE,
        primaryArtistKey(currentTrack.author),
        reserveAnchor,
        artistRoom,
    )
    return picks.filter((c) => seedFirstTier(c) === 0).length >= needed
}

/**
 * Splits the refill's Spotify budget for searches that run next to the
 * recommendation collector: `early` holds what is left once one search per
 * seed is kept back, and `settle` charges what it spent to the shared
 * budget, so the later steps see the same total as before.
 */
export function splitSpotifyBudget(
    ctx: AutoplayContext,
    seedCount: number,
): { early: SpotifySearchBudget; settle: () => void } {
    const shared = spotifySearchBudgetFor(ctx)
    const kept = Math.min(Math.max(seedCount, 0), shared.remaining)
    const granted = shared.remaining - kept
    const early: SpotifySearchBudget = { remaining: granted }
    let settled = false
    return {
        early,
        settle: () => {
            if (settled) return
            settled = true
            shared.remaining = Math.max(
                0,
                shared.remaining - (granted - early.remaining),
            )
            // A search still in flight must not draw on what was returned.
            early.remaining = 0
        },
    }
}

const noApply: ApplyCandidates = async () => {}

/** The work's value, or `fallback` once `ms` pass; a rejection still rejects. */
async function orWhenLate<T>(
    work: Promise<T>,
    ms: number,
    fallback: T,
): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms)
    })
    try {
        return await Promise.race([work, late])
    } finally {
        clearTimeout(timer)
    }
}

/**
 * Seed searches get SEED_SEARCHES_BUDGET_MS. When it ends no new search
 * starts (`onExpired` flips the stop flag), the ones in flight finish within
 * their own timeout, and every source keeps the hits that came back. The
 * race against the grace period is only a backstop for a collector that
 * hangs outside a search; that source then adds nothing.
 */
async function awaitSeedSearches(
    ready: [Promise<ApplyCandidates>, Promise<ApplyCandidates>],
    startedAt: number,
    guildId: string,
    onExpired: () => void,
): Promise<[ApplyCandidates, ApplyCandidates]> {
    const budgetLeftMs = Math.max(
        0,
        SEED_SEARCHES_BUDGET_MS - (Date.now() - startedAt),
    )
    let expired = false
    const budgetTimer = setTimeout(() => {
        expired = true
        onExpired()
    }, budgetLeftMs)
    let applies: ApplyCandidates[]
    try {
        applies = await Promise.all(
            ready.map((work) =>
                orWhenLate(
                    work,
                    budgetLeftMs + SEED_SEARCHES_GRACE_MS,
                    noApply,
                ),
            ),
        )
    } finally {
        clearTimeout(budgetTimer)
    }
    if (expired) {
        warnLog({
            message:
                'Autoplay: seed searches budget expired, kept the hits that finished',
            data: {
                guildId,
                phase: 'seedSearches',
                elapsedMs: Date.now() - startedAt,
                budgetMs: SEED_SEARCHES_BUDGET_MS,
                droppedSources: applies.filter((a) => a === noApply).length,
            },
        })
    }
    return [applies[0], applies[1]]
}

/**
 * Collect all autoplay candidates from five sources: recommendation, seed-similar,
 * lastfm, genre, and fallback. Returns candidates set and sourcesCounts breakdown.
 */
export async function collectAllCandidates(
    autoplayContext: AutoplayContext,
    seedTracks: Track[],
    requestedBy: User | null,
    blockSertanejo: boolean,
    guildSettings: { autoplayGenres?: string[] } | null,
    contributionWeights: Map<string, number>,
    options: {
        /** Buffer gap; when known, the Last.fm library is skipped if seed picks fill it. */
        missingTracks?: number
        /** True once the run timed out: the seed searches then start no more calls. */
        isCancelled?: () => boolean
    } = {},
): Promise<{
    candidates: Map<string, ScoredTrack>
    sourcesCounts: Record<string, SourceCount>
}> {
    const { missingTracks, isCancelled } = options
    const sourcesCounts: Record<string, SourceCount> = {
        recommendation: 0,
        seedSimilar: 0,
        lastfm: 0,
        fallback: 0,
        genre: 0,
        taste: 0,
    }

    const guildId = autoplayContext.queue.guild.id
    const replenishCount = replenishCounters.get(guildId) ?? 0
    // The seed-similar and related-artist lookups and searches never read
    // the pool, so they start now, next to the recommendation collector;
    // their hits are still added after it, in the same order as before.
    // Run one after another they took most of the 18 s refill (#3692).
    // They share the per-refill Spotify budget with the recommendation
    // collector, which used to run first: it keeps one search per seed and
    // the early searches draw only on what is left (settled below).
    const earlyBudget = splitSpotifyBudget(autoplayContext, seedTracks.length)
    const earlyContext = {
        ...autoplayContext,
        spotifySearchBudget: earlyBudget.early,
    }
    const seedSearchesStartedAt = Date.now()
    let seedBudgetExpired = false
    const stopSeedSearches = (): boolean =>
        seedBudgetExpired || isCancelled?.() === true
    const seedSimilarReady = prepareSeedSimilarCandidates(
        earlyContext,
        requestedBy,
        stopSeedSearches,
    )
    const relatedArtistReady = prepareRelatedArtistCandidates(
        earlyContext,
        requestedBy,
        stopSeedSearches,
    )
    // Settled so a rejection while the recommendation collector runs is
    // not reported as unhandled; it is rethrown when awaited below.
    seedSimilarReady.catch(() => undefined)
    const audit = autoplayContext.auditCollector
    let stepStartedAt = Date.now()
    const timeStep = (name: string): void => {
        const now = Date.now()
        audit?.recordPhase(name, now - stepStartedAt)
        stepStartedAt = now
    }
    const candidates = await collectRecommendationCandidates(
        autoplayContext,
        seedTracks,
        requestedBy,
        replenishCount,
        blockSertanejo,
    )
    timeStep('recommendation')
    sourcesCounts.recommendation = candidates.size
    debugLog({
        message: 'Autoplay: recommendation candidates',
        data: { guildId, count: candidates.size, source: 'recommendation' },
    })

    // Seed-similarity spine: grounds autoplay on the current track's Last.fm
    // similars regardless of whether the user linked Last.fm. Runs before the
    // user-linked Last.fm collector so the pool is anchored to the seed even
    // for unlinked sessions (the common case the drift fix targets).
    // No requester gate: these two only need the seed track. A session
    // restored after a restart has no requester, and skipping them left
    // the pool empty, so autoplay looped on history replay (#3072).
    const beforeSeedSimilar = candidates.size
    const [applySeedSimilar, applyRelatedArtist] = await awaitSeedSearches(
        [seedSimilarReady, relatedArtistReady],
        seedSearchesStartedAt,
        guildId,
        () => {
            seedBudgetExpired = true
        },
    ).finally(earlyBudget.settle)
    // Only the wait left after the recommendation collector finished.
    timeStep('seedSearches')
    await applySeedSimilar(candidates, autoplayContext.auditCollector)
    await applyRelatedArtist(candidates, autoplayContext.auditCollector)
    timeStep('seedApply')
    sourcesCounts.seedSimilar = candidates.size - beforeSeedSimilar
    debugLog({
        message: 'Autoplay: seed-similar candidates',
        data: {
            guildId,
            added: candidates.size - beforeSeedSimilar,
            total: candidates.size,
            source: 'seed-similar',
        },
    })

    sourcesCounts.taste = await collectTasteStep(
        autoplayContext,
        candidates,
        replenishCount,
        missingTracks,
    )
    timeStep('taste')

    if (
        requestedBy?.id &&
        missingTracks !== undefined &&
        seedCoversBuffer(
            candidates,
            missingTracks,
            autoplayContext.currentTrack,
            !hasQueuedSeedSimilarPick(autoplayContext.queue),
            autoplayContext.artistRoom,
        )
    ) {
        sourcesCounts.lastfm = { skipped: true, reason: 'seed-covered' }
    } else if (requestedBy?.id) {
        const beforeLastFm = candidates.size
        await collectLastFmCandidates(
            autoplayContext,
            requestedBy,
            candidates,
            contributionWeights,
            autoplayContext.auditCollector,
        )
        sourcesCounts.lastfm = candidates.size - beforeLastFm
        timeStep('lastfm')
        debugLog({
            message: 'Autoplay: last.fm candidates',
            data: {
                guildId,
                added: candidates.size - beforeLastFm,
                total: candidates.size,
                source: 'lastfm',
            },
        })
    } else {
        sourcesCounts.lastfm = { skipped: true }
    }

    if (requestedBy && guildSettings?.autoplayGenres?.length) {
        const beforeGenre = candidates.size
        await collectGenreCandidates(
            autoplayContext.queue,
            guildSettings.autoplayGenres,
            requestedBy,
            {
                candidates,
                recentArtists: autoplayContext.recentArtists,
                likedTrackKeys: autoplayContext.likedWeights,
                dislikedTrackKeys: autoplayContext.dislikedWeights,
                likedArtistWeights: autoplayContext.likedArtistWeights,
                dislikedArtistWeights: autoplayContext.dislikedArtistWeights,
                currentTrack: autoplayContext.currentTrack,
                excludedUrls: autoplayContext.excludedUrls,
                excludedKeys: autoplayContext.excludedKeys,
                preferredArtistKeys: autoplayContext.preferredArtistKeys,
                blockedArtistKeys: autoplayContext.blockedArtistKeys,
                autoplayMode: autoplayContext.autoplayMode,
                artistFrequency: autoplayContext.artistFrequency,
                implicitDislikeKeys: autoplayContext.implicitDislikeKeys,
                implicitLikeKeys: autoplayContext.implicitLikeKeys,
                sessionMood: autoplayContext.sessionMood,
                seedArtistStreak: autoplayContext.seedArtistStreak,
                autoplayOnlyArtistPicks:
                    autoplayContext.autoplayOnlyArtistPicks,
                spotifySearchBudget: spotifySearchBudgetFor(autoplayContext),
                genreContext: {
                    currentTrackTags:
                        autoplayContext.genreContext.currentTrackTags,
                    sessionGenreFamilies:
                        autoplayContext.genreContext.sessionGenreFamilies,
                    getArtistTags: autoplayContext.genreContext.getArtistTags,
                },
                auditCollector: autoplayContext.auditCollector,
            },
        )
        sourcesCounts.genre = candidates.size - beforeGenre
        timeStep('genre')
        debugLog({
            message: 'Autoplay: genre candidates',
            data: {
                guildId,
                added: candidates.size - beforeGenre,
                total: candidates.size,
                genres: guildSettings.autoplayGenres,
                source: 'genre',
            },
        })
    } else {
        // This collector is the opt-in `/autoplay genre add` one, so skipped
        // means "no guild genres configured". It is unrelated to the scorer's
        // derived `sessionGenreFamilies`, which still applies the drift veto.
        sourcesCounts.genre = {
            skipped: true,
            reason: requestedBy ? 'no-guild-genres' : 'no-requester',
        }
    }

    if (candidates.size === 0 && autoplayContext.currentTrack) {
        const beforeFallback = candidates.size
        const scratch = await collectBroadFallbackWithTimeout(autoplayContext)
        for (const [k, v] of scratch) candidates.set(k, v)
        sourcesCounts.fallback = candidates.size - beforeFallback
        timeStep('fallback')
        debugLog({
            message: 'Autoplay: broad fallback candidates',
            data: { guildId, count: candidates.size, source: 'fallback' },
        })
    }

    return { candidates, sourcesCounts }
}

/**
 * Select diverse candidates and apply popularity re-ranking.
 */
export async function selectAndRerankCandidates(
    candidates: Map<string, ScoredTrack>,
    missingTracks: number,
    sessionMood: import('./sessionMood').SessionMood,
    currentTrack: Track,
    autoplayMode: 'similar' | 'discover' | 'popular',
    requestedBy: User | null,
    {
        reserveAnchor = false,
        artistRoom,
    }: {
        reserveAnchor?: boolean
        /** Picks left per artist under the recent share limit (artistShare.ts). */
        artistRoom?: ReadonlyMap<string, number>
    } = {},
): Promise<
    {
        track: Track
        score: number
        basis: import('./recommendationBasis').RecommendationBasis
    }[]
> {
    const seedArtistKey = primaryArtistKey(currentTrack.author)
    // When the user is deep-diving an artist (3+ tracks in last 8), relax
    // the per-artist cap for that artist so autoplay follows their intent.
    const deepDiveKey = sessionMood.deepDiveArtist
    // Same key as the scorer's deep-dive check, so score and cap agree.
    const isDeepDiveSeed =
        !!deepDiveKey && primaryArtistKey(deepDiveKey) === seedArtistKey
    const effectiveMaxPerArtist = isDeepDiveSeed ? 5 : MAX_TRACKS_PER_ARTIST
    // The interleave must not move a Last.fm profile pick ahead of a
    // seed-grounded one (#3335); the stable sort keeps it within each tier.
    const select = (room?: ReadonlyMap<string, number>) =>
        selectDiverseCandidates(
            candidates,
            missingTracks,
            effectiveMaxPerArtist,
            MAX_TRACKS_PER_SOURCE,
            seedArtistKey,
            reserveAnchor,
            room,
        )
    // Over the share limit with nothing else to offer: one more song by the
    // same artist beats a history replay or silence.
    const shared = select(artistRoom)
    const selected = interleaveByArtist(
        shared.length > 0 || !artistRoom ? shared : select(),
    ).sort((a, b) => seedFirstTier(a) - seedFirstTier(b))

    const enriched = selected
    // The selector put the reserved anchor first; the rerank must not undo it.
    const anchor =
        reserveAnchor && enriched[0]?.basis.source === 'seed-similar'
            ? enriched[0]
            : undefined

    if (requestedBy?.id) {
        const token = await Promise.resolve(
            spotifyLinkService.getValidAccessToken(requestedBy.id),
        ).catch(() => null)
        if (token) {
            // Re-rank a bounded head of the already-selected (genre-safe,
            // de-duped) candidates by artist popularity. Post-selection
            // only: it reorders vetted candidates and never introduces new
            // ones, so popularity weighting can't reintroduce off-genre
            // mainstream drift.
            const rerankHead =
                autoplayMode === 'similar' ? POPULARITY_RERANK_HEAD : 3
            // Taken before the boost: it must not lift a penalised seed
            // pick into the seed-grounded tier (#3335).
            const tiers = new Map(enriched.map((t) => [t, seedFirstTier(t)]))
            await Promise.all(
                enriched.slice(0, rerankHead).map(async (track) => {
                    const popularity = await getArtistPopularity(
                        token,
                        track.track.author,
                    ).catch(() => null)
                    if (popularity === null) return
                    track.score += popularityBoost(autoplayMode, popularity)
                }),
            )
            enriched.sort(
                (a, b) =>
                    Number(b === anchor) - Number(a === anchor) ||
                    (tiers.get(a) ?? 1) - (tiers.get(b) ?? 1) ||
                    b.score - a.score,
            )
        }
    }

    return enriched
}

function emitAutoplayAudit(
    autoplayContext: AutoplayContext,
    enriched: {
        track: Track
        score: number
        basis: import('./recommendationBasis').RecommendationBasis
    }[],
    sourcesCounts: Record<string, SourceCount>,
    startTime: number,
): void {
    const collector = autoplayContext.auditCollector
    if (!collector) return
    try {
        collector.setFinalSelected(enriched)
        collector.emit(
            autoplayContext.queue.guild.id,
            autoplayContext.currentTrack.title,
            autoplayContext.sessionMood,
            sourcesCounts,
            Date.now() - startTime,
            autoplayContext.genreContext.sessionGenreFamilies,
        )
    } catch (error) {
        // Telemetry must never stop the queue from being refilled.
        warnLog({ message: 'Autoplay audit emit failed', error })
    }
}

/**
 * Enqueue selected tracks and log finalization, or log empty-result path.
 * When all collectors return empty, replays recent guild history tracks as a
 * last resort so the queue never hard-stalls (#2870).
 */
export async function enqueueAndFinalize(
    autoplayContext: AutoplayContext,
    enriched: {
        track: Track
        score: number
        basis: import('./recommendationBasis').RecommendationBasis
    }[],
    candidates: Map<string, ScoredTrack>,
    requestedBy: User | null,
    sourcesCounts: Record<string, SourceCount>,
    startTime: number,
    replayHistory: {
        session?: Track[]
        persisted?: TrackHistoryEntry[]
        isCancelled?: () => boolean
    } = {},
): Promise<void> {
    const queue = autoplayContext.queue
    const currentTrack = autoplayContext.currentTrack
    const excludedUrls = autoplayContext.excludedUrls
    const excludedKeys = autoplayContext.excludedKeys
    const autoplayMode = autoplayContext.autoplayMode
    const guildId = queue.guild.id
    const replenishCount = replenishCounters.get(guildId) ?? 0

    // Emitted on the empty path too: that is exactly the pass worth auditing.
    emitAutoplayAudit(autoplayContext, enriched, sourcesCounts, startTime)

    if (enriched.length === 0) {
        // The per-source breakdown has to ride on this warn, not on the
        // debug below it: production runs LOG_LEVEL=2, so the debug is
        // suppressed and an empty pool was indistinguishable from "which
        // of the five collectors came back dry" (#2146).
        // sources now includes skipped markers and rejected shows
        // how many candidates were vetoed by scoring or deduplication.
        warnLog({
            message: 'Autoplay: no candidates selected — queue may stall',
            data: {
                guildId: queue.guild.id,
                candidatePoolSize: candidates.size,
                sources: sourcesCounts,
                rejected: getRejectionCounts(candidates),
                autoplayMode,
                // Four of the five collectors are gated on a requester, so
                // a zero count means "skipped" rather than "found nothing"
                // when this is false. Without it the breakdown is ambiguous.
                hasRequester: Boolean(requestedBy),
            },
        })

        // History replay: fall back to recent session history so the queue
        // doesn't hard-stall (#2870). Pick tracks not already excluded.
        // excludedUrls already holds every session-history URL, so filtering
        // on it would always empty the pool. Replay only needs to avoid what
        // is playing or already queued.
        const replayExcluded = new Set<string>(
            [
                currentTrack?.url,
                ...queue.tracks.toArray().map((t) => t.url),
            ].filter((u): u is string => Boolean(u)),
        )
        // History holds a replayed song once per play, so dedupe by URL and
        // by normalized title/artist key: otherwise one song can fill both
        // replay slots and repeat songs get picked more often (#3077).
        const replayKeys = new Set<string>(
            [currentTrack, ...queue.tracks.toArray()]
                .filter((t): t is Track => Boolean(t))
                .map((t) => normalizeTrackKey(t.title, t.author)),
        )
        // Songs heard in about the last hour sit out (REPLAY_COOLDOWN_PLAYS),
        // and the one heard longest ago leads: a random draw from a ~20 song
        // session brought the same song back every 25 minutes (2026-11-28).
        const sessionHistory = replayHistory.session ?? []
        const restingKeys = recentlyPlayedKeys(
            currentTrack ? [currentTrack, ...sessionHistory] : sessionHistory,
        )
        const sessionPool = dedupeReplayPool(
            sessionHistory,
            replayExcluded,
            replayKeys,
        )
        const isResting = (t: Track) =>
            restingKeys.has(normalizeTrackKey(t.title, t.author))
        let historyReplay = leastRecentFirst(
            // Songs someone asked for first: replaying autoplay's own picks
            // is how one unrequested artist kept coming back.
            preferRequested(
                sessionPool.filter((t) => !isResting(t)),
                isAutoplayPick,
            ),
        ).slice(0, HISTORY_REPLAY_LIMIT)
        let replaySource = 'session'
        // Nothing rested in this session (or a restored session has no
        // history, #3277): look further back in the guild history persisted
        // across restarts.
        if (historyReplay.length === 0 && currentTrack) {
            historyReplay = await resolvePersistentHistoryReplay(
                queue,
                currentTrack,
                replayHistory.persisted ?? [],
                HISTORY_REPLAY_LIMIT,
                requestedBy,
                undefined,
                restingKeys,
            )
            replaySource = 'persisted'
            // The searches awaited above can outlive the refill deadline;
            // a cancelled run must not enqueue after a retry has started.
            if (replayHistory.isCancelled?.()) {
                debugLog({
                    message:
                        'Autoplay: refill passed its deadline, not enqueueing replay',
                    data: { guildId },
                })
                return
            }
        }
        // Still nothing: repeat the session songs heard longest ago, so the
        // loop is as long as the history allows.
        if (historyReplay.length === 0 && sessionPool.length > 0) {
            historyReplay = leastRecentFirst(
                preferRequested(sessionPool, isAutoplayPick),
            ).slice(0, HISTORY_REPLAY_LIMIT)
            replaySource = 'session-recent'
        }
        if (historyReplay.length > 0) {
            // Same path as selected candidates: autoplay marking, buffer
            // accounting and telemetry, so status/skip/clear controls see them.
            await addSelectedTracks(
                queue,
                historyReplay.map((track) => ({
                    track,
                    score: 0,
                    basis: {
                        source: 'artist-fallback',
                        signals: [],
                        replay: true,
                    },
                })),
                excludedUrls,
                excludedKeys,
                requestedBy?.id,
                autoplayMode,
            )
            autoplayHistoryReplayTracksTotal.inc(historyReplay.length)
            warnLog({
                message:
                    'Autoplay: replaying history tracks, all collectors empty',
                data: {
                    guildId,
                    source: replaySource,
                    replayed: historyReplay.map((t) => t.title),
                },
            })
            replenishCounters.set(guildId, replenishCount + 1)
            return
        }

        // No history at all (a new guild's first track had no Last.fm or
        // Deezer match): search a station instead of letting the queue end.
        // Only for an empty pool: vetoed candidates mean the room's filters
        // ruled them out, and a station pick would skip those filters.
        if (candidates.size === 0 && currentTrack) {
            const handled = await enqueueStationFallback(
                autoplayContext,
                requestedBy,
                sessionHistory,
                replenishCount,
                replayHistory.isCancelled,
            )
            if (handled) {
                replenishCounters.set(guildId, replenishCount + 1)
                return
            }
        }

        replenishCounters.set(guildId, replenishCount + 1)
        debugLog({
            message:
                'Autoplay replenish exhausted: all candidate sources returned empty',
            data: {
                guildId,
                currentTrack: currentTrack?.title,
                autoplayMode,
            },
        })
        return
    }

    debugLog({
        message: 'Autoplay: tracks selected for queue',
        data: {
            guildId: queue.guild.id,
            tracks: enriched.map((s) => ({
                title: s.track.title,
                author: s.track.author,
                score: s.score.toFixed(3),
                reason: serializeBasis(s.basis),
                url: s.track.url,
            })),
        },
    })

    await addSelectedTracks(
        queue,
        enriched,
        excludedUrls,
        excludedKeys,
        requestedBy?.id,
        autoplayMode,
        currentTrack?.title,
    )

    // Increment replenish counter for next call's query variation
    replenishCounters.set(guildId, replenishCount + 1)

    debugLog({
        message: 'Autoplay pass complete',
        data: {
            guildId,
            tracksAdded: enriched.length,
            newQueueSize: queue.tracks.size,
            // #2147: read the final pool size directly (as the warn path
            // below already does), not a variable assigned once after the
            // first of five collectors.
            candidatePoolSize: candidates.size,
            durationMs: Date.now() - startTime,
            sources: sourcesCounts,
        },
    })
}

/**
 * Queues station picks (stationFallback.ts) when the pool and every history
 * replay came back empty. Kept apart from history replays: their own log
 * line, no replay counter, and a `station` basis instead of `replay`.
 * Resolves true when the pass is done (picks queued, or the run was
 * cancelled while searching), false when the station found nothing.
 */
async function enqueueStationFallback(
    ctx: AutoplayContext,
    requestedBy: User | null,
    sessionHistory: Track[],
    attempt: number,
    isCancelled?: () => boolean,
): Promise<boolean> {
    const { queue, currentTrack } = ctx
    const guildId = queue.guild.id
    const picks = await resolveStationFallback(queue, currentTrack, {
        sessionHistory,
        limit: HISTORY_REPLAY_LIMIT,
        requestedBy,
        attempt,
        spotifyBudget: spotifySearchBudgetFor(ctx),
        blockedArtistKeys: ctx.blockedArtistKeys,
        implicitDislikeKeys: ctx.implicitDislikeKeys,
    })
    if (isCancelled?.()) {
        debugLog({
            message: 'Autoplay: refill cancelled, not enqueueing station picks',
            data: { guildId },
        })
        return true
    }
    if (picks.length === 0) return false
    await addSelectedTracks(
        queue,
        picks.map((track) => ({
            track,
            score: 0,
            basis: { source: 'artist-fallback', signals: [], station: true },
        })),
        ctx.excludedUrls,
        ctx.excludedKeys,
        requestedBy?.id,
        ctx.autoplayMode,
    )
    warnLog({
        message:
            'Autoplay: queued station picks, all collectors and history empty',
        data: { guildId, queued: picks.map((t) => t.title) },
    })
    return true
}

function buildRecentArtists(
    currentTrack: Track,
    historyTracks: Track[],
): Set<string> {
    return new Set<string>(
        [currentTrack.author, ...historyTracks.map((track) => track.author)]
            .filter(Boolean)
            .map((artist) => primaryArtistKey(artist)),
    )
}

/**
 * Build a map of primary artist names (lowercased) to their queue position (0 = most recent)
 * for recency-decay scoring. Only positions within RECENCY_WINDOW_TRACKS matter —
 * the scorer's decay factor clamps to zero past the window — so iteration stops
 * there, keeping the map bounded regardless of how much history is fetched upstream.
 */
function buildRecentArtistIndices(
    currentTrack: Track,
    historyTracks: Track[],
): Map<string, number> {
    const indices = new Map<string, number>()
    const allTracks = [currentTrack, ...historyTracks]
    const seenArtists = new Set<string>()

    // Iterate from most recent to oldest, assigning each unique artist its
    // most-recent position. Stop at the decay window — later positions score 0.
    const limit = Math.min(allTracks.length, RECENCY_WINDOW_TRACKS)
    for (let i = 0; i < limit; i++) {
        const author = allTracks[i].author
        const artist = author ? primaryArtistKey(author) : ''
        if (artist && !seenArtists.has(artist)) {
            indices.set(artist, i)
            seenArtists.add(artist)
        }
    }

    return indices
}

/**
 * Look up Last.fm tags for the artists of the 10 most recent history tracks
 * and derive the dominant genre families. A family is dominant when at least
 * 3 of those tracks resolve to it — this matches `sessionMood`'s "deep dive"
 * threshold and prevents single-track outliers from flipping the cross-genre
 * veto on a genuinely mixed session. Counted per track, not per artist, so a
 * single-artist deep dive arms the veto too.
 *
 * `historyTracks` is discord-player's history, newest first.
 */
async function detectSessionGenreFamilies(
    historyTracks: { author?: string }[],
    getArtistTags: ArtistTagFetcher,
): Promise<Set<string>> {
    const recentAuthors = historyTracks
        .slice(0, 10)
        .map((t) => t.author?.trim())
        .filter((a): a is string => !!a)

    if (recentAuthors.length === 0) return new Set()

    const uniqueArtists = Array.from(new Set(recentAuthors))
    const artistTagSets = await Promise.all(
        uniqueArtists.map((artist) => getArtistTags(artist)),
    )
    const familiesByArtist = new Map<string, Set<string>>()
    uniqueArtists.forEach((artist, i) => {
        const tags = artistTagSets[i] ?? []
        if (tags.length > 0)
            familiesByArtist.set(artist, getGenreFamilies(tags))
    })

    const familyCounts = new Map<string, number>()
    for (const author of recentAuthors) {
        for (const family of familiesByArtist.get(author) ?? []) {
            familyCounts.set(family, (familyCounts.get(family) ?? 0) + 1)
        }
    }

    const dominant = new Set<string>()
    for (const [family, count] of familyCounts) {
        if (count >= 3) dominant.add(family)
    }
    return dominant
}

function buildArtistFrequency(
    history: { author?: string; isAutoplay?: boolean; skipped?: boolean }[],
): Map<string, number> {
    const freq = new Map<string, number>()
    for (const entry of history) {
        // A skipped play is not a vote for the artist (#2933).
        if (!entry.isAutoplay && !entry.skipped && entry.author) {
            // Same key the scorer looks up (candidateArtistKey).
            const key = normalizeText(cleanAuthor(entry.author))
            if (key) {
                freq.set(key, (freq.get(key) ?? 0) + 1)
            }
        }
    }
    return freq
}

/**
 * Drops the per-guild autoplay state when a session ends (queue deleted,
 * idle disconnect, /leave or the bot leaving the guild), so the maps do not
 * grow with guild count and a stale mood cannot leak into the next session.
 * The clear waits for the guild's refill chain to settle: an in-flight refill
 * would otherwise write its counter and mood back afterwards. A refill queued
 * meanwhile belongs to a new session, so its state is left alone.
 */
export function clearAutoplayGuildState(guildId: string): Promise<void> {
    const lock = replenishLocks.get(guildId) ?? Promise.resolve(true)
    return lock.then(() => {
        const current = replenishLocks.get(guildId)
        if (current !== undefined && current !== lock) return
        replenishLocks.delete(guildId)
        replenishCounters.delete(guildId)
        clearSessionMoodCache(guildId)
    })
}

export function __autoplayGuildStateForTests(guildId: string): {
    lock: boolean
    counter: boolean
    mood: boolean
} {
    return {
        lock: replenishLocks.has(guildId),
        counter: replenishCounters.has(guildId),
        mood: sessionMoodCache.has(guildId),
    }
}

export function clearSessionMoodCache(guildId: string): void {
    if (sessionMoodCache.has(guildId)) {
        sessionMoodCache.delete(guildId)
        debugLog({
            message: 'Cleared session mood cache',
            data: { guildId },
        })
    }
}
