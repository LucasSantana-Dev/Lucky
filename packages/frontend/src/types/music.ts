/** Why autoplay picked a track, as data (same shape the bot sends). */
export type WhyPlayed =
    | { kind: 'preferredArtist'; artist: string }
    | { kind: 'likedTrack' }
    | { kind: 'likedArtist'; artist: string }
    | { kind: 'taste' }
    | { kind: 'similar'; song: string }
    | { kind: 'lastfm'; name: string }
    | { kind: 'spotify'; name: string }
    | { kind: 'genre'; genre: string }
    | { kind: 'autoplay' }

export interface TrackInfo {
    id: string
    title: string
    author: string
    url: string
    thumbnail?: string
    duration: number
    durationFormatted: string
    requestedBy?: string
    source: 'youtube' | 'spotify' | 'soundcloud' | 'unknown'
    /** Why autoplay picked this track, when present (technical label). */
    recommendationReason?: string
    /** The same reason, for a readable sentence in the viewer's language. */
    recommendationWhy?: WhyPlayed
}

export interface QueueState {
    guildId: string
    currentTrack: TrackInfo | null
    tracks: TrackInfo[]
    isPlaying: boolean
    isPaused: boolean
    volume: number
    repeatMode: 'off' | 'track' | 'queue' | 'autoplay'
    shuffled: boolean
    position: number
    voiceChannelId: string | null
    voiceChannelName: string | null
    timestamp: number
}

export interface MusicCommandResult {
    id: string
    guildId: string
    success: boolean
    error?: string
    data?: Record<string, unknown>
    timestamp: number
}

export interface ImportPlaylistResult {
    success: boolean
    tracksAdded: number
    playlistName?: string
    source: string
    error?: string
}

/** A song offered under the search box while the person types. */
export interface TrackSuggestion {
    title: string
    artist: string
    /** Spotify track URL, sent as the play query so the pick plays exactly. */
    url: string
    durationMs: number | null
    imageUrl: string | null
    album: string | null
}
