import type { Track } from 'discord-player'
import { normalizeTrackKey } from './scoringUtils'

export type AnchorSignals = {
    likedWeights: Map<string, number>
    implicitLikeKeys: Set<string>
    implicitDislikeKeys: Set<string>
}

/**
 * Longer than this is a mix or a compilation ("Top Pop Songs 2025 - Billboard
 * Top 100"), not a song. Last.fm has no similar tracks for it and its author is
 * an upload channel, so anchoring on it left every seed source empty for the
 * rest of a session (2026-11-28).
 */
export const MAX_ANCHOR_DURATION_MS = 20 * 60 * 1000

/**
 * A track the session's vibe can be anchored on (#2934): one a person asked
 * for, or an autoplay pick they liked or played through. An early skip
 * (implicit dislike) disqualifies either. Seeding from unvetted picks is what
 * let autoplay drift one pick at a time. A mix is never an anchor.
 */
export function isAnchorTrack(track: Track, signals: AnchorSignals): boolean {
    if ((track.durationMS ?? 0) > MAX_ANCHOR_DURATION_MS) return false
    const key = normalizeTrackKey(track.title, track.author)
    if (signals.implicitDislikeKeys.has(key)) return false
    const isAutoplay =
        (track.metadata as { isAutoplay?: boolean } | undefined)?.isAutoplay ===
        true
    if (!isAutoplay) return true
    return (
        (signals.likedWeights.get(key) ?? 0) > 0 ||
        signals.implicitLikeKeys.has(key)
    )
}

/**
 * Most recent anchor tracks, current first, capped at `limit`. Falls back to
 * the current track so the collectors always have a seed.
 */
export function selectAnchorSeeds(
    currentTrack: Track,
    historyTracks: Track[],
    signals: AnchorSignals,
    limit: number,
): Track[] {
    const anchors = [currentTrack, ...historyTracks]
        .filter((t) => isAnchorTrack(t, signals))
        .slice(0, limit)
    return anchors.length > 0 ? anchors : [currentTrack]
}
