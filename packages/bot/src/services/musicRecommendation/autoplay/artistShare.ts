import { primaryArtistKey } from '../../../utils/music/trackNormalization'

/**
 * How much of the recent listening one artist may fill: about 70% the same
 * artist, the rest related artists of the same genre (Luk, 1/12). Without it
 * a deep dive fed on its own picks and autoplay played a whole discography.
 */
export const ARTIST_SHARE_WINDOW = 10
export const MAX_ARTIST_SHARE = 0.7
/**
 * An artist nobody asked for in the window (every song of theirs there is an
 * autoplay pick) may fill only 30%. On 7/12 the Palácio do Loló got 8 My
 * Chemical Romance songs in 10 with no one requesting them: each pick played
 * through became the next anchor, so the 70% meant for a person's deep dive
 * fed autoplay's own loop.
 */
export const MAX_AUTOPLAY_ONLY_ARTIST_SHARE = 0.3

type RecentTrack = { author?: string | null; metadata?: unknown }

const isAutoplayPick = (track: RecentTrack): boolean =>
    (track.metadata as { isAutoplay?: boolean } | undefined)?.isAutoplay ===
    true

/**
 * Picks each recent artist may still get in this pass, keyed by primary
 * artist. `recent` is newest first: queued tracks, the current track, then
 * history. The window is what stays after the picks about to be added, so
 * a session's first refill already keeps the share. Artists outside it are
 * not listed (no limit here; the per-pass cap still applies). An artist with
 * no requested song in the window gets the autoplay-only limit.
 */
export function artistRoomInWindow(
    recent: ReadonlyArray<RecentTrack>,
    incoming: number,
): Map<string, number> {
    const size = Math.min(ARTIST_SHARE_WINDOW, recent.length + incoming)
    const allowed = Math.floor(MAX_ARTIST_SHARE * size + 1e-9)
    const allowedAutoplayOnly = Math.floor(
        MAX_AUTOPLAY_ONLY_ARTIST_SHARE * size + 1e-9,
    )
    // The incoming picks push the oldest tracks out of the window.
    const kept = recent.slice(0, Math.max(0, ARTIST_SHARE_WINDOW - incoming))
    const counts = new Map<string, number>()
    const requested = new Set<string>()
    for (const track of kept) {
        const artist = primaryArtistKey(track.author ?? '')
        if (!artist) continue
        counts.set(artist, (counts.get(artist) ?? 0) + 1)
        if (!isAutoplayPick(track)) requested.add(artist)
    }
    const room = new Map<string, number>()
    for (const [artist, count] of counts) {
        const limit = requested.has(artist) ? allowed : allowedAutoplayOnly
        room.set(artist, Math.max(0, limit - count))
    }
    return room
}
