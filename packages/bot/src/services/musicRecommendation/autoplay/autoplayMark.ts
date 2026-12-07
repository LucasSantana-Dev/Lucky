/**
 * Whether a track is an autoplay pick. Every pick gets `isAutoplay: true` from
 * markAsAutoplayTrack (queueMarkers.ts) before it is queued, and a session
 * restored after a restart keeps it (sessionSnapshots.ts), so the flag alone
 * is enough here: this module never needs the bot's user id.
 */
export function hasAutoplayMark(track: { metadata?: unknown }): boolean {
    return (
        (track.metadata as { isAutoplay?: boolean } | undefined)?.isAutoplay ===
        true
    )
}
