import type { GuildQueue, Track } from 'discord-player'
import { errorLog, infoLog, runWithLogContext } from '@lucky/shared/utils'
import type { OpsLiveSession } from '@lucky/shared/constants'
import { getInternalGuildIds } from './internalGuilds'
import { isPausedOnEmpty } from './pausedOnEmpty'

export { getInternalGuildIds }

/**
 * Periodic reading of who is listening right now: how many guilds the bot is
 * in, how many music sessions are live, where, and how each one is going.
 * Guilds run by the owner (Job and Palácio do Loló, ~90% of all plays) are
 * marked internal so the external ones can be read on their own.
 *
 * Two log lines per tick, in a fresh log context so no guild identity leaks
 * in from whatever code path armed the timer:
 * - "Active music sessions": one line with the totals and a readable summary.
 * - "Active music session": one line per live session, flat numeric fields
 *   (group by guildName, filter external:true).
 */

const DEFAULT_INTERVAL_MS = 10 * 60 * 1000
const MIN_INTERVAL_MS = 60 * 1000
const FIRST_REPORT_DELAY_MS = 60 * 1000

export function getActiveSessionsReportIntervalMs(): number {
    const parsed = Number(process.env.ACTIVE_SESSIONS_REPORT_INTERVAL_MS)
    if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_INTERVAL_MS
    return Math.max(MIN_INTERVAL_MS, Math.floor(parsed))
}

// ---------------------------------------------------------------------------
// Per-session tally, fed by the player events. A session is the life of one
// guild queue: it starts at the first track and ends at queueDelete.

type SessionStats = {
    startedAt: number
    tracks: number
    autoplayTracks: number
    skips: number
    errors: number
    peakListeners: number
    /** The track whose start was counted last (survives a deploy). */
    lastTrackId?: string
}

const sessions = new Map<string, SessionStats>()

function statsFor(guildId: string, now: number): SessionStats {
    let stats = sessions.get(guildId)
    if (!stats) {
        stats = {
            startedAt: now,
            tracks: 0,
            autoplayTracks: 0,
            skips: 0,
            errors: 0,
            peakListeners: 0,
        }
        sessions.set(guildId, stats)
    }
    return stats
}

/**
 * `alreadyCounted`: the previous bot process counted this start before a
 * deploy moved the session here (sessionTally.ts); only the listeners count.
 */
export function noteSessionTrackStart(
    guildId: string,
    track: Track,
    listeners: number,
    now = Date.now(),
    alreadyCounted = false,
): void {
    const stats = statsFor(guildId, now)
    stats.peakListeners = Math.max(stats.peakListeners, listeners)
    stats.lastTrackId = track.id
    if (alreadyCounted) return
    stats.tracks += 1
    const metadata = track.metadata as { isAutoplay?: boolean } | undefined
    if (metadata?.isAutoplay === true) stats.autoplayTracks += 1
}

/** A track the listeners cut short (same rule as the end-of-session streak). */
export function noteSessionSkip(guildId: string): void {
    const stats = sessions.get(guildId)
    if (stats) stats.skips += 1
}

export function noteSessionError(guildId: string, now = Date.now()): void {
    statsFor(guildId, now).errors += 1
}

export type SessionStatsCopy = Omit<SessionStats, 'lastTrackId'>

/**
 * A copy of the session's tally, left in place, and whether `currentTrackId`
 * is the track counted last. Undefined when the guild has no session.
 */
export function peekSession(
    guildId: string,
    currentTrackId?: string,
): { stats: SessionStatsCopy; currentTrackCounted: boolean } | undefined {
    const stats = sessions.get(guildId)
    if (!stats) return undefined
    const { lastTrackId, ...copy } = stats
    return {
        stats: copy,
        currentTrackCounted:
            currentTrackId !== undefined && lastTrackId === currentTrackId,
    }
}

/**
 * Folds a tally carried over from the previous bot process into this one's:
 * the session started when the first of the two did, and the counts add up.
 */
export function mergeSession(
    guildId: string,
    carried: SessionStatsCopy,
    now = Date.now(),
): void {
    const stats = statsFor(guildId, now)
    stats.startedAt = Math.min(stats.startedAt, carried.startedAt)
    stats.tracks += carried.tracks
    stats.autoplayTracks += carried.autoplayTracks
    stats.skips += carried.skips
    stats.errors += carried.errors
    stats.peakListeners = Math.max(stats.peakListeners, carried.peakListeners)
}

/** Removes and returns the session's tally, read once when it ends. */
export function takeSession(
    guildId: string,
    now = Date.now(),
):
    | {
          minutesActive: number
          peakListeners: number
          autoplayTracks: number
          external: boolean
      }
    | undefined {
    const stats = sessions.get(guildId)
    sessions.delete(guildId)
    if (!stats) return undefined
    return {
        minutesActive: Math.max(
            0,
            Math.round((now - stats.startedAt) / 60_000),
        ),
        peakListeners: stats.peakListeners,
        autoplayTracks: stats.autoplayTracks,
        external: !getInternalGuildIds().has(guildId),
    }
}

export function resetActiveSessionsForTests(): void {
    sessions.clear()
}

// ---------------------------------------------------------------------------
// The report.

type GuildLike = { id: string; name: string; memberCount?: number }
type QueueLike = Pick<GuildQueue, 'guild' | 'currentTrack' | 'channel'> & {
    node: { isPlaying(): boolean; isPaused(): boolean }
    tracks: { size: number }
    connection?: unknown
}

export type ActiveSessionsSources = {
    guilds: () => Iterable<GuildLike>
    queues: () => Iterable<QueueLike>
}

export type SessionLine = OpsLiveSession

export type ActiveSessionsReport = {
    totalGuilds: number
    externalGuilds: number
    activeSessions: number
    externalSessions: number
    internalSessions: number
    listeners: number
    externalListeners: number
    externalGuildNames: string
    summary: string
    lines: SessionLine[]
}

function humanListeners(queue: QueueLike): number {
    const members = queue.channel?.members
    if (!members) return 0
    let count = 0
    for (const member of members.values()) {
        // Deafened (self or by the server) means not hearing the music.
        if (!member.user.bot && !member.voice?.deaf) count += 1
    }
    return count
}

// Same rule as the watchdog's isLiveQueue: connected with a track playing or
// about to start counts, so a session between tracks is not dropped.
function isLive(queue: QueueLike): boolean {
    if (queue.node.isPlaying()) return true
    return (
        Boolean(queue.connection) &&
        (Boolean(queue.currentTrack) || queue.tracks.size > 0)
    )
}

/** Live sessions with at least one person hearing them. */
export function countSessionsWithListeners(
    queues: Iterable<QueueLike>,
): number {
    let count = 0
    for (const queue of queues) {
        if (isLive(queue) && humanListeners(queue) > 0) count += 1
    }
    return count
}

function formatDuration(minutes: number): string {
    if (minutes < 60) return `${minutes}min`
    const hours = Math.floor(minutes / 60)
    const rest = minutes % 60
    return rest === 0
        ? `${hours}h`
        : `${hours}h${String(rest).padStart(2, '0')}`
}

function describeLine(line: SessionLine): string {
    const parts = [
        `${line.guildName}${line.external ? '' : ' (internal)'}`,
        line.status === 'playing'
            ? formatDuration(line.minutesActive)
            : line.status,
        `${line.listeners} listening`,
        `${line.tracks} tracks`,
        `${line.autoplayPct}% autoplay`,
    ]
    if (line.skips > 0) parts.push(`${line.skips} skips`)
    if (line.errors > 0) parts.push(`${line.errors} errors`)
    return parts.join(', ')
}

function sessionStatus(queue: QueueLike): SessionLine['status'] {
    // 24/7 holds the queue paused while the call is empty: nobody is being
    // served, so it is waiting rather than a session someone paused.
    if (queue.node.isPaused()) {
        return isPausedOnEmpty(queue) ? 'waiting' : 'paused'
    }
    return queue.node.isPlaying() ? 'playing' : 'idle'
}

function sessionLine(
    queue: QueueLike,
    internalIds: Set<string>,
    now: number,
): SessionLine {
    const guildId = queue.guild.id
    const listeners = humanListeners(queue)
    // Listeners who join mid-track are seen here, not only at playerStart.
    const tracked = sessions.get(guildId)
    if (tracked) {
        tracked.peakListeners = Math.max(tracked.peakListeners, listeners)
    }
    const stats = tracked ?? {
        startedAt: now,
        tracks: 0,
        autoplayTracks: 0,
        skips: 0,
        errors: 0,
        peakListeners: 0,
    }
    return {
        guildId,
        guildName: queue.guild.name,
        external: !internalIds.has(guildId),
        status: sessionStatus(queue),
        minutesActive: Math.max(
            0,
            Math.round((now - stats.startedAt) / 60_000),
        ),
        listeners,
        peakListeners: Math.max(stats.peakListeners, listeners),
        tracks: stats.tracks,
        autoplayPct:
            stats.tracks > 0
                ? Math.round((stats.autoplayTracks / stats.tracks) * 100)
                : 0,
        skips: stats.skips,
        errors: stats.errors,
        queued: queue.tracks.size,
        currentTrack: queue.currentTrack?.title ?? '',
    }
}

export function buildActiveSessionsReport(
    sources: ActiveSessionsSources,
    internalIds: Set<string> = getInternalGuildIds(),
    now = Date.now(),
): ActiveSessionsReport {
    let totalGuilds = 0
    let internalGuildsPresent = 0
    for (const guild of sources.guilds()) {
        totalGuilds += 1
        if (internalIds.has(guild.id)) internalGuildsPresent += 1
    }

    const lines: SessionLine[] = []
    for (const queue of sources.queues()) {
        if (isLive(queue)) lines.push(sessionLine(queue, internalIds, now))
    }
    // External first, then the longest running.
    lines.sort(
        (a, b) =>
            Number(b.external) - Number(a.external) ||
            b.minutesActive - a.minutesActive,
    )

    // Active means at least one person hears it. A queue with no listeners
    // (24/7 waiting in an empty call, or a track playing to nobody) stays
    // listed but would read as "playing now" for hours with nobody there.
    const active = lines.filter((line) => line.listeners > 0)
    const unheard = lines.filter((line) => line.listeners === 0)
    const external = active.filter((line) => line.external)
    const sum = (items: SessionLine[]) =>
        items.reduce((total, line) => total + line.listeners, 0)
    const externalGuilds = totalGuilds - internalGuildsPresent

    const head =
        `${active.length} active sessions (${external.length} external) ` +
        `in ${totalGuilds} guilds (${externalGuilds} external)`
    const summary = [
        head,
        active.map(describeLine).join(' | '),
        unheard.length > 0
            ? `No listeners: ${unheard.map(describeLine).join(' | ')}`
            : '',
    ]
        .filter(Boolean)
        .join('. ')

    return {
        totalGuilds,
        externalGuilds,
        activeSessions: active.length,
        externalSessions: external.length,
        internalSessions: active.length - external.length,
        listeners: sum(active),
        externalListeners: sum(external),
        externalGuildNames: external.map((line) => line.guildName).join(', '),
        summary,
        lines,
    }
}

export function logActiveSessionsReport(sources: ActiveSessionsSources): void {
    runWithLogContext({}, () => {
        try {
            const { lines, ...totals } = buildActiveSessionsReport(sources)
            infoLog({ message: 'Active music sessions', data: totals })
            for (const line of lines) {
                infoLog({ message: 'Active music session', data: line })
            }
        } catch (error) {
            errorLog({ message: 'Active music sessions report failed', error })
        }
    })
}

let firstTimer: ReturnType<typeof setTimeout> | null = null
let intervalTimer: ReturnType<typeof setInterval> | null = null

export function startActiveSessionsReport(
    sources: ActiveSessionsSources,
    intervalMs = getActiveSessionsReportIntervalMs(),
): void {
    if (process.env.ACTIVE_SESSIONS_REPORT_ENABLED === 'false') return
    if (firstTimer || intervalTimer) return
    // A first reading shortly after boot, so a deploy shows at once which
    // sessions came back.
    firstTimer = setTimeout(
        () => {
            firstTimer = null
            logActiveSessionsReport(sources)
            intervalTimer = setInterval(
                () => logActiveSessionsReport(sources),
                intervalMs,
            )
            intervalTimer.unref?.()
        },
        Math.min(FIRST_REPORT_DELAY_MS, intervalMs),
    )
    firstTimer.unref?.()
}

export function stopActiveSessionsReport(): void {
    if (firstTimer) clearTimeout(firstTimer)
    if (intervalTimer) clearInterval(intervalTimer)
    firstTimer = null
    intervalTimer = null
}
