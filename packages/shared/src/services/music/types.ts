import type { WhyPlayed } from '../../types/music.js'

export type { WhyPlayed }

/** Repeat mode for playback. */
export type RepeatMode = 'off' | 'track' | 'queue' | 'autoplay'

/** A like or dislike on a track, as the 👍/👎 on the Discord panel. */
export type TrackVoteValue = 'like' | 'dislike'

/**
 * The payload each dashboard command carries to the bot, by type. `never`
 * marks a command that carries no payload. The backend validates every body
 * with zod before it builds the command, so these are the shapes on the wire.
 */
export interface MusicCommandPayloads {
    play: {
        query: string
        voiceChannelId?: string
        /** Jump the queue and skip what is playing, like `/play now:true`. */
        now?: true
    }
    pause: never
    resume: never
    skip: never
    previous: never
    stop: never
    volume: { volume: number }
    shuffle: never
    repeat: { mode: RepeatMode }
    queue_move: { from: number; to: number }
    queue_remove: { index: number }
    queue_clear: never
    import_playlist: { url: string; voiceChannelId?: string }
    /** Position in milliseconds. */
    seek: { position: number }
    get_state: never
    stay_connected: { enabled: boolean }
    recap_channel: { channelId: string }
    recap_off: never
    /**
     * No `vote` key reads the person's vote; `null` takes it back.
     * `artist: true` also saves "More of / Less of" the track's artist.
     */
    track_vote: {
        trackId: string
        vote?: TrackVoteValue | null
        artist?: true
        username?: string
    }
}

/** Music command types supported by the queue. */
export type MusicCommandType = keyof MusicCommandPayloads

/** The payload a command of type `T` carries, or `never` when it has none. */
export type MusicCommandData<T extends MusicCommandType> =
    MusicCommandPayloads[T]

interface MusicCommandEnvelope {
    id: string
    guildId: string
    userId: string
    timestamp: number
}

/**
 * Music command issued by a user. `MusicCommand<'play'>` is a play command
 * with its payload typed; plain `MusicCommand` is the union of every type, so
 * checking `cmd.type` narrows `cmd.data`.
 */
export type MusicCommand<T extends MusicCommandType = MusicCommandType> = {
    [K in T]: MusicCommandEnvelope & {
        type: K
        /** Optional on the wire: the bot still checks it before use. */
        data?: MusicCommandData<K>
    }
}[T]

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
/**
 * Guild ids whose settings the backend just wrote, so the bot drops what it
 * caches from them (the guild language). The two run in separate processes.
 */
export const CHANNEL_GUILD_SETTINGS_CHANGED = 'guild:settings-changed'
export const STATE_KEY_PREFIX = 'music:state:'
export const STATE_TTL = 300
