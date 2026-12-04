import type { GuildQueue, Track } from 'discord-player'
import {
    debugLog,
    errorLog,
    infoLog,
    runWithLogContext,
} from '@lucky/shared/utils'
import { redisClient } from '@lucky/shared/services'
import {
    OPS_LIVE_SESSIONS_KEY,
    OPS_LIVE_SESSIONS_TTL_SECONDS,
    type OpsLiveSession,
    type OpsLiveSessionsSnapshot,
} from '@lucky/shared/constants'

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

// Job and Palácio do Loló. INTERNAL_GUILD_IDS (comma separated) replaces this.
const DEFAULT_INTERNAL_GUILD_IDS = ['1091067952599674980', '436677047159619594']

const DEFAULT_INTERVAL_MS = 10 * 60 * 1000
const MIN_INTERVAL_MS = 60 * 1000
const FIRST_REPORT_DELAY_MS = 60 * 1000

export function getInternalGuildIds(): Set<string> {
    const raw = process.env.INTERNAL_GUILD_IDS
    if (raw === undefined || raw.trim() === '') {
        return new Set(DEFAULT_INTERNAL_GUILD_IDS)
    }
    return new Set(
        raw
            .split(',')
            .map((id) => id.trim())
            .filter((id) => /^\d{17,20}$/.test(id)),
    )
}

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

export function noteSessionTrackStart(
    guildId: string,
    track: Track,
    listeners: number,
    now = Date.now(),
): void {
    const stats = statsFor(guildId, now)
    stats.tracks += 1
    const metadata = track.metadata as { isAutoplay?: boolean } | undefined
    if (metadata?.isAutoplay === true) stats.autoplayTracks += 1
    stats.peakListeners = Math.max(stats.peakListeners, listeners)
}

/** A track the listeners cut short (same rule as the end-of-session streak). */
export function noteSessionSkip(guildId: string): void {
    const stats = sessions.get(guildId)
    if (stats) stats.skips += 1
}

export function noteSessionError(guildId: string, now = Date.now()): void {
    statsFor(guildId, now).errors += 1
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
        if (!member.user.bot) count += 1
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
    if (queue.node.isPaused()) return 'paused'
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

    const external = lines.filter((line) => line.external)
    const sum = (items: SessionLine[]) =>
        items.reduce((total, line) => total + line.listeners, 0)
    const externalGuilds = totalGuilds - internalGuildsPresent

    const head =
        `${lines.length} active sessions (${external.length} external) ` +
        `in ${totalGuilds} guilds (${externalGuilds} external)`
    const summary =
        lines.length === 0
            ? head
            : `${head}. ${lines.map(describeLine).join(' | ')}`

    return {
        totalGuilds,
        externalGuilds,
        activeSessions: lines.length,
        externalSessions: external.length,
        internalSessions: lines.length - external.length,
        listeners: sum(lines),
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
    if (publishTimer) clearInterval(publishTimer)
    firstTimer = null
    intervalTimer = null
    publishTimer = null
}

// ---------------------------------------------------------------------------
// The same reading for the admin panel's Operations section, overwritten in
// Redis every minute with a short TTL: a view of now, never a history.

const PUBLISH_INTERVAL_MS = 60 * 1000
let publishTimer: ReturnType<typeof setInterval> | null = null

export function buildLiveSessionsSnapshot(
    sources: ActiveSessionsSources,
    now = Date.now(),
): OpsLiveSessionsSnapshot {
    const {
        lines,
        summary: _summary,
        externalGuildNames: _names,
        ...totals
    } = buildActiveSessionsReport(sources, getInternalGuildIds(), now)
    return {
        generatedAt: new Date(now).toISOString(),
        ...totals,
        sessions: lines,
    }
}

export async function publishLiveSessionsSnapshot(
    sources: ActiveSessionsSources,
): Promise<void> {
    try {
        await redisClient.set(
            OPS_LIVE_SESSIONS_KEY,
            JSON.stringify(buildLiveSessionsSnapshot(sources)),
            OPS_LIVE_SESSIONS_TTL_SECONDS,
        )
    } catch (error) {
        // Redis down is already reported elsewhere; the panel shows the
        // reading as unavailable once the key expires.
        debugLog({
            message: 'Live sessions snapshot publish failed',
            data: {
                error: error instanceof Error ? error.message : String(error),
            },
        })
    }
}

export function startLiveSessionsPublisher(
    sources: ActiveSessionsSources,
    intervalMs = PUBLISH_INTERVAL_MS,
): void {
    if (publishTimer) return
    const tick = () => void publishLiveSessionsSnapshot(sources)
    tick()
    publishTimer = setInterval(tick, intervalMs)
    publishTimer.unref?.()
}
