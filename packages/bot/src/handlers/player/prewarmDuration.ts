export type PrewarmTrack = {
    url?: string
    source?: string
    durationMS?: number
    duration?: string
    live?: boolean
    playlist?: { type?: string } | null
    metadata?: unknown
    requestedBy?: { bot?: boolean } | null
}

export function isRequestedPlaylistTrack(track: PrewarmTrack): boolean {
    const metadata = track.metadata as
        { isPlaylist?: unknown; isAutoplay?: unknown } | undefined
    return (
        track.playlist?.type === 'playlist' &&
        metadata?.isPlaylist === true &&
        !metadata.isAutoplay &&
        !track.live &&
        !track.requestedBy?.bot
    )
}

export function sameRequestedPlaylist(
    current: PrewarmTrack,
    next: PrewarmTrack | undefined,
): next is PrewarmTrack {
    return (
        !!next &&
        current !== next &&
        current.playlist === next.playlist &&
        isRequestedPlaylistTrack(current) &&
        isRequestedPlaylistTrack(next)
    )
}

// discord-player-spotify's buildPlaylist stores the original track in source.
// Other extractors and generic "duration" fields can use different units.
function spotifyPlaylistDuration(track: PrewarmTrack): number | undefined {
    if (track.source !== 'spotify') return
    const metadata = track.metadata as
        { source?: { duration_ms?: unknown } } | undefined
    const ms = metadata?.source?.duration_ms
    return typeof ms === 'number' ? ms : undefined
}

export function prewarmDuration(
    current: PrewarmTrack,
    next: PrewarmTrack | undefined,
    leadMs: number,
) {
    if (current.live) return { skip: 'live-track', source: 'unknown' } as const
    // An empty discord-player time code produces NaN, not zero.
    const primary = current.durationMS
    const missing =
        primary == null ||
        primary === 0 ||
        (Number.isNaN(primary) && current.duration === '')
    if (missing && !sameRequestedPlaylist(current, next))
        return { skip: 'unknown-duration', source: 'unknown' } as const
    const duration = missing ? spotifyPlaylistDuration(current) : primary
    if (duration === undefined || duration === 0)
        return { skip: 'unknown-duration', source: 'unknown' } as const
    // Node turns overflowing delays into an immediate timer.
    if (
        !Number.isSafeInteger(duration) ||
        duration < 0 ||
        duration - leadMs > 2 ** 31 - 1
    )
        return { skip: 'invalid-duration', source: 'unknown' } as const
    const source = missing ? 'spotify-metadata' : 'track'
    if (duration <= leadMs)
        return { skip: 'short-duration', duration, source } as const
    return { duration, source } as const
}
