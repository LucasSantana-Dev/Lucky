/**
 * Redis key holding the bot's live music sessions: the server count and one
 * entry per session playing right now. The bot overwrites it every minute and
 * the admin panel's Operations section reads it. It is a short-lived view of
 * the present, never a history: the TTL lets it vanish when the bot stops.
 */
export const OPS_LIVE_SESSIONS_KEY = 'bot:ops:liveSessions'

/** Three bot ticks, so one missed write does not blank the panel. */
export const OPS_LIVE_SESSIONS_TTL_SECONDS = 180

export type OpsLiveSession = {
    guildId: string
    guildName: string
    external: boolean
    status: 'playing' | 'paused' | 'idle'
    minutesActive: number
    listeners: number
    peakListeners: number
    tracks: number
    autoplayPct: number
    skips: number
    errors: number
    queued: number
    currentTrack: string
}

export type OpsLiveSessionsSnapshot = {
    generatedAt: string
    totalGuilds: number
    externalGuilds: number
    activeSessions: number
    externalSessions: number
    internalSessions: number
    listeners: number
    externalListeners: number
    sessions: OpsLiveSession[]
}
