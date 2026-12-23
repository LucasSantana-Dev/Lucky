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
    /**
     * `waiting`: a 24/7 queue paused because its call emptied. It resumes
     * when someone joins.
     */
    status: 'playing' | 'paused' | 'idle' | 'waiting'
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
    /** Sessions with at least one listener; `sessions` lists the rest too. */
    activeSessions: number
    externalSessions: number
    internalSessions: number
    listeners: number
    externalListeners: number
    sessions: OpsLiveSession[]
}

/**
 * Redis list of the public live samples behind the /stats page: one entry
 * every 5 minutes with the sessions somebody hears and the people listening, newest
 * first, trimmed to 24 hours. Counts only, never a server name or id.
 */
export const PUBLIC_LIVE_HISTORY_KEY = 'bot:public:liveHistory'

/** 24 hours of samples taken every 5 minutes. */
export const PUBLIC_LIVE_HISTORY_MAX = 288

/** The bot takes a sample every this many live-snapshot ticks (1 per minute). */
export const PUBLIC_LIVE_SAMPLE_EVERY_TICKS = 5

/** Lets the list vanish a day after the bot stops writing it. */
export const PUBLIC_LIVE_HISTORY_TTL_SECONDS = 26 * 60 * 60

export type PublicLiveSample = {
    /** ISO time of the sample. */
    t: string
    sessions: number
    listeners: number
}

/**
 * Body of GET /api/stats/live, the public numbers on the /stats page. Every
 * field is an aggregate: no server name, id or track title leaves the API.
 */
export type PublicLiveStats = {
    generatedAt: string
    /** False when the bot's live reading is missing (bot down or restarting). */
    live: boolean
    servers: number
    sessionsNow: number
    listenersNow: number
    /** Listeners in the 5 biggest sessions right now, biggest first. */
    topSessions: number[]
    /** Different people who heard music this week (HyperLogLog estimate). */
    peopleThisWeek: number
    tracks24h: number
    /** Share of the last 24 h of tracks picked by autoplay, 0 to 100. */
    autoplayPct24h: number
    /** Oldest first. */
    history: PublicLiveSample[]
    /** Tracks played per hour over the last 24 h, oldest first. */
    tracksPerHour: { t: string; count: number }[]
}

/** Prefix of the listener reach HyperLogLogs written by the bot. */
export const LISTENER_REACH_KEY_PREFIX = 'bot:reach:listeners'

/** ISO 8601 week in UTC, e.g. 2026-W50. */
export function isoWeek(now: number): string {
    const date = new Date(now)
    const day = date.getUTCDay() || 7
    const thursday = Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate() + 4 - day,
    )
    const year = new Date(thursday).getUTCFullYear()
    const week = Math.ceil(
        ((thursday - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7,
    )
    return `${year}-W${String(week).padStart(2, '0')}`
}
