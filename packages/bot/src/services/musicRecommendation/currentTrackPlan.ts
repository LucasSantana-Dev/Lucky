// The fields of a saved current track the plan reads (SnapshotTrack in
// sessionSnapshots.ts), kept here so this module imports nothing.
type PlannedTrack = {
    duration: string
    durationMs?: number
    positionMs?: number
    paused?: boolean
}

/** A current track with less than this left is skipped on restore (#3151). */
const MIN_REMAINING_TO_RESUME_MS = 15_000

/** Positions below this restart from the top instead of seeking. */
const MIN_SEEK_MS = 5_000

function durationStringToMs(duration: string): number | null {
    const parts = duration.split(':').map(Number)
    if (parts.length < 2 || parts.length > 3) return null
    if (parts.some((p) => !Number.isFinite(p))) return null
    const seconds = parts.reduce((total, part) => total * 60 + part, 0)
    return seconds > 0 ? seconds * 1_000 : null
}

function trackLengthMs(track: PlannedTrack): number | null {
    if (typeof track.durationMs === 'number' && track.durationMs > 0) {
        return track.durationMs
    }
    return durationStringToMs(track.duration)
}

export type CurrentTrackPlan =
    { restore: false } | { restore: true; seekMs: number }

/**
 * Decides how the snapshot's current track comes back after a restart (#3151):
 * from its saved position, from the top, or not at all. A track is dropped when
 * little of it is left, or when it would already have ended had it kept
 * playing since the save (a legacy snapshot without a position counts from
 * 0:00, the most generous assumption). A paused track does not advance, so
 * only the first rule applies to it.
 */
export function planCurrentTrack(
    track: PlannedTrack,
    savedAt: number,
    now: number,
): CurrentTrackPlan {
    const positionMs = Math.max(0, track.positionMs ?? 0)
    const seekMs = positionMs >= MIN_SEEK_MS ? positionMs : 0
    const lengthMs = trackLengthMs(track)
    if (lengthMs === null) return { restore: true, seekMs }

    const remainingMs = lengthMs - positionMs
    if (
        track.positionMs !== undefined &&
        remainingMs < MIN_REMAINING_TO_RESUME_MS
    ) {
        return { restore: false }
    }
    if (!track.paused && now - savedAt > remainingMs) {
        return { restore: false }
    }
    return { restore: true, seekMs }
}
