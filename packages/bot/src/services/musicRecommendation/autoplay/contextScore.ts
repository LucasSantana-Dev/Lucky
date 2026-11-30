import type { Track } from 'discord-player'
import type { AutoplayContext } from './autoplayContext'
import { calculateRecommendationScore } from './candidateScorer'

/**
 * Scores a candidate with every signal the refill context carries: votes,
 * preferred and blocked artists, recency, session mood and genre drift.
 * One place, so a new signal reaches every collector that uses it.
 */
export function scoreInContext(
    ctx: AutoplayContext,
    candidate: Track,
    genre: {
        candidateTags: string[]
        currentTrackTags?: string[]
        sessionGenreFamilies?: Set<string>
    },
): ReturnType<typeof calculateRecommendationScore> {
    return calculateRecommendationScore({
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
        genreContext: genre,
        replayFrequentTrackIds: ctx.replayFrequentTrackIds,
        replayFrequentArtists: ctx.replayFrequentArtists,
    })
}
