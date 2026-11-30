import type { Track } from 'discord-player'
import type { User } from 'discord.js'
import { debugLog } from '@lucky/shared/utils'
import type { AutoplayContext } from './autoplayContext'
import { searchSeedCandidates } from './spotifyRecommender'
import {
    claimSpotifySearch,
    spotifySearchBudgetFor,
} from './spotifySearchBudget'
import { calculateRecommendationScore } from './candidateScorer'
import { normalizeTrackKey } from './scoringUtils'
import { primaryArtistKey } from '../../../utils/music/trackNormalization'
import {
    shouldIncludeCandidate,
    upsertScoredCandidate,
} from './candidateContracts'
import { createArtistTagFetcher, hasGenreTag } from './artistTagCache'
import type { ScoredTrack } from './diversitySelector'

export type { ScoredTrack }
export type {
    RecommendationBasis,
    RecommendationSource,
    RecommendationSignal,
} from './recommendationBasis.js'
export {
    shouldIncludeCandidate,
    upsertScoredCandidate,
} from './candidateContracts'

/**
 * `spotify-rec` is a Spotify title text search, not a similarity lookup, so
 * its hits count for half (#2934). That keeps them below the weakest Last.fm
 * similar of equal base score (seed-similar scales by `0.5 + 0.5 * match`).
 */
export const SPOTIFY_REC_WEIGHT = 0.5

export const SERTANEJO_TAGS = [
    'sertanejo',
    'sertanejo universitário',
    'sertanejo pop',
    'música sertaneja',
    'forró',
]

/**
 * Include a candidate in the pool if it hasn't been played recently
 * and isn't in the disliked set.
 */

/**
 * Add or update a candidate in the scored pool.
 * Keeps the higher-scored version if a duplicate key exists.
 *
 * Non-finite scores (e.g. the cross-locale `-Infinity` hard-reject from
 * `calculateRecommendationScore`) are dropped here so callers don't need to
 * remember the in-place guard before every call. Any per-source boost
 * (`+ LASTFM_SCORE_BOOST`, `* match`, `+ GENRE_SCORE_BOOST`) that runs on a
 * `-Infinity` base stays non-finite, so this gate covers the boosted-score
 * caller patterns too.
 */

/**
 * Collect recommendation candidates from multiple sources:
 * - Spotify Recommendations API (based on seed tracks)
 * - Seed track similar searches (YouTube, Spotify)
 *
 * This is the main aggregator that orchestrates Spotify + LastFm + YouTube sourcing.
 * Last.fm is handled separately by collectLastFmCandidates in _replenishQueue.
 */
export async function collectRecommendationCandidates(
    ctx: AutoplayContext,
    seedTracks: Track[],
    requestedBy: User | null,
    _replenishCount = 0,
    blockSertanejo = false,
): Promise<Map<string, ScoredTrack>> {
    const candidates = new Map<string, ScoredTrack>()
    const getArtistTags =
        ctx.genreContext.getArtistTags ?? createArtistTagFetcher()
    const currentTrackTags = ctx.genreContext.currentTrackTags ?? []
    const sessionGenreFamilies =
        ctx.genreContext.sessionGenreFamilies ?? new Set<string>()

    // Collect from seed track searches (Spotify only — no YouTube fallback to
    // avoid language-drift where genre terms like "worship" cause YouTube's
    // algorithm to surface Spanish gospel on non-Spanish sessions)
    for (const seed of seedTracks) {
        // Each seed search is a Spotify text search: it draws on the same
        // per-replenish budget as the Last.fm and fallback paths (#2972).
        if (!claimSpotifySearch(spotifySearchBudgetFor(ctx))) break
        // Only a Spotify seed carries a real artist; a YouTube seed's author
        // is often the uploading channel, which no Spotify hit would match.
        const seedArtistKey =
            seed.source === 'spotify' ? primaryArtistKey(seed.author) : null
        const seedCandidates = await searchSeedCandidates(
            ctx.queue,
            seed,
            requestedBy,
        )
        for (const candidate of seedCandidates) {
            // A title text search proves nothing about another artist: drop
            // hits whose primary artist is not the seed's (#2955).
            if (
                seedArtistKey !== null &&
                primaryArtistKey(candidate.author) !== seedArtistKey
            ) {
                continue
            }
            if (
                !shouldIncludeCandidate(
                    candidate,
                    ctx.excludedUrls,
                    ctx.excludedKeys,
                    candidates,
                )
            ) {
                continue
            }
            const normalizedKey = normalizeTrackKey(
                candidate.title,
                candidate.author,
            )
            const dislikedWeight = ctx.dislikedWeights.get(normalizedKey)
            if (dislikedWeight !== undefined && dislikedWeight > 0.5) {
                continue
            }
            const tags = await getArtistTags(candidate.author).catch(
                (err: unknown) => {
                    debugLog({
                        message: 'candidateCollector: getArtistTags failed',
                        data: { author: candidate.author, err },
                    })
                    return [] as string[]
                },
            )
            if (
                blockSertanejo &&
                tags.length > 0 &&
                hasGenreTag(tags, SERTANEJO_TAGS)
            ) {
                continue
            }
            const rec = calculateRecommendationScore({
                candidate,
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
                candidate,
                {
                    // Halve gains only; a penalty keeps its full weight.
                    score: Math.min(rec.score, rec.score * SPOTIFY_REC_WEIGHT),
                    source: 'spotify-rec',
                    signals: rec.signals,
                    veto: rec.veto,
                },
                ctx.auditCollector,
            )
        }
    }

    debugLog({
        message: 'Recommendation candidates collected',
        data: { candidateCount: candidates.size },
    })

    return candidates
}
