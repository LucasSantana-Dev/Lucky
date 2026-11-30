/** Music command types supported by the queue. */
export type MusicCommandType =
    | 'play'
    | 'pause'
    | 'resume'
    | 'skip'
    | 'previous'
    | 'stop'
    | 'volume'
    | 'shuffle'
    | 'repeat'
    | 'queue_move'
    | 'queue_remove'
    | 'queue_clear'
    | 'import_playlist'
    | 'seek'
    | 'get_state'
    | 'stay_connected'
    | 'recap_channel'
    | 'recap_off'

/** Repeat mode for playback. */
export type RepeatMode = 'off' | 'track' | 'queue' | 'autoplay'

/** Music command issued by a user. */
export interface MusicCommand {
    id: string
    guildId: string
    userId: string
    type: MusicCommandType
    data?: Record<string, unknown>
    timestamp: number
}

/**
 * Why autoplay picked a track, as data: the bot card and the dashboard each
 * turn it into a sentence in their reader's language.
 */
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

/** Information about a playable track. */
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
    recommendationReason?: string
    /** Readable reason autoplay picked it, when it did. */
    recommendationWhy?: WhyPlayed
    recommendationFeedback?: 'like' | 'dislike'
    sessionSnapshotId?: string
}

/** Health state of a music provider. */
export interface ProviderHealthState {
    provider: string
    score: number
    consecutiveFailures: number
    cooldownUntil: number | null
}

/** Current state of the music queue. */
export interface QueueState {
    guildId: string
    currentTrack: TrackInfo | null
    tracks: TrackInfo[]
    isPlaying: boolean
    isPaused: boolean
    volume: number
    repeatMode: RepeatMode
    shuffled: boolean
    position: number
    voiceChannelId: string | null
    voiceChannelName: string | null
    providerHealth?: ProviderHealthState[]
    lastRecoveryAction?: string
    sessionSnapshotId?: string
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

export interface PendingResult {
    resolve: (result: MusicCommandResult) => void
    timeout: ReturnType<typeof setTimeout>
}

export const CHANNEL_COMMAND = 'music:command'
export const CHANNEL_STATE = 'music:state'
export const CHANNEL_RESULT = 'music:result'
export const STATE_KEY_PREFIX = 'music:state:'
export const STATE_TTL = 300
