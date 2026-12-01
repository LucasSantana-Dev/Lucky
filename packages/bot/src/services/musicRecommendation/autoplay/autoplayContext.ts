import type { Track, GuildQueue } from 'discord-player'
import type { SessionMood } from './sessionMood'
import type { ArtistTagFetcher } from './artistTagCache'
import type { AutoplayAuditCollector } from './autoplayAudit'
import type { TrackHistoryEntry } from '@lucky/shared/services'

/** Spotify text searches still allowed in one replenish pass (#2972). */
export interface SpotifySearchBudget {
    remaining: number
}

/**
 * Universal context for autoplay candidate collection.
 * Groups 15+ parameters shared across all collector functions to reduce
 * function signature complexity and improve maintainability.
 */
export interface AutoplayContext {
    queue: GuildQueue
    excludedUrls: Set<string>
    excludedKeys: Set<string>
    dislikedWeights: Map<string, number>
    likedWeights: Map<string, number>
    /** Summed like/dislike weights per normalized primary artist. */
    likedArtistWeights?: Map<string, number>
    dislikedArtistWeights?: Map<string, number>
    preferredArtistKeys: Set<string>
    blockedArtistKeys: Set<string>
    currentTrack: Track
    /** Newest requested or kept track (#2934); seeds the similar lookup. */
    anchorTrack?: Track
    recentArtists: Set<string>
    autoplayMode: 'similar' | 'discover' | 'popular'
    artistFrequency: Map<string, number>
    implicitDislikeKeys: Set<string>
    implicitLikeKeys: Set<string>
    sessionMood: SessionMood | null
    genreContext: {
        getArtistTags?: ArtistTagFetcher
        currentTrackTags?: string[]
        sessionGenreFamilies?: Set<string>
    }
    replayFrequentTrackIds?: Set<string>
    replayFrequentArtists?: Set<string>
    recentArtistIndices?: Map<string, number>
    seedArtistStreak?: number
    /**
     * Session artists only autoplay has picked so far, with how many times.
     * An artist anyone asked for is left out (see buildAutoplayOnlyArtistPicks).
     */
    autoplayOnlyArtistPicks?: Map<string, number>
    /** Requester and people in the call, whose taste artists autoplay searches. */
    tasteMemberIds?: string[]
    /** Recent server history (human requests feed the taste artists). */
    persistentHistory?: TrackHistoryEntry[]
    /** One per replenish pass; emitted once in enqueueAndFinalize. */
    auditCollector?: AutoplayAuditCollector
    /**
     * Picks each recent artist may still get in this pass, so one artist
     * fills about 70% of the recent window at most (artistShare.ts).
     */
    artistRoom?: ReadonlyMap<string, number>
    /** Created lazily, shared by every Spotify search in this replenish pass. */
    spotifySearchBudget?: SpotifySearchBudget
}
