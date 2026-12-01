import { primaryArtistKey } from '../../../utils/music/trackNormalization'

/**
 * How much of the recent listening one artist may fill: about 70% the same
 * artist, the rest related artists of the same genre (Luk, 1/12). Without it
 * a deep dive fed on its own picks and autoplay played a whole discography.
 */
export const ARTIST_SHARE_WINDOW = 10
export const MAX_ARTIST_SHARE = 0.7

/**
 * Picks each recent artist may still get in this pass, keyed by primary
 * artist. `recent` is newest first: queued tracks, the current track, then
 * history. The window is what stays after the picks about to be added, so
 * a session's first refill already keeps the share. Artists outside it are
 * not listed (no limit here; the per-pass cap still applies).
 */
export function artistRoomInWindow(
    recent: ReadonlyArray<{ author?: string | null }>,
    incoming: number,
): Map<string, number> {
    const size = Math.min(ARTIST_SHARE_WINDOW, recent.length + incoming)
    const allowed = Math.floor(MAX_ARTIST_SHARE * size + 1e-9)
    // The incoming picks push the oldest tracks out of the window.
    const kept = recent.slice(0, Math.max(0, ARTIST_SHARE_WINDOW - incoming))
    const counts = new Map<string, number>()
    for (const track of kept) {
        const artist = primaryArtistKey(track.author ?? '')
        if (artist) counts.set(artist, (counts.get(artist) ?? 0) + 1)
    }
    const room = new Map<string, number>()
    for (const [artist, count] of counts) {
        room.set(artist, Math.max(0, allowed - count))
    }
    return room
}
