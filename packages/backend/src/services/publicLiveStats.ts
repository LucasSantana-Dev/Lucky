import { getPrismaClient } from '@lucky/shared/utils'
import { redisClient } from '@lucky/shared/services'
import {
    isoWeek,
    LISTENER_REACH_KEY_PREFIX,
    OPS_LIVE_SESSIONS_KEY,
    PUBLIC_LIVE_HISTORY_KEY,
    type OpsLiveSessionsSnapshot,
    type PublicLiveSample,
    type PublicLiveStats,
} from '@lucky/shared/constants'

/**
 * Public numbers for the /stats page (GET /api/stats/live).
 *
 * Built from what the bot already publishes (the live sessions snapshot, the
 * 5-minute samples and the weekly listener reach) plus two cheap counts on
 * track_history. Everything here is an aggregate: no server name or id, no
 * track title. The result is cached for a minute, so a crowd on the page
 * costs one build per minute.
 */

const CACHE_MS = 60_000
const HOUR_MS = 3_600_000
const TOP_SESSIONS = 5

let cached: { at: number; value: PublicLiveStats } | null = null
let inflight: Promise<PublicLiveStats> | null = null

function parseJson<T>(raw: string | null | undefined): T | null {
    if (!raw) return null
    try {
        return JSON.parse(raw) as T
    } catch {
        return null
    }
}

function isSample(value: unknown): value is PublicLiveSample {
    const s = value as PublicLiveSample | null
    return (
        !!s &&
        typeof s.t === 'string' &&
        Number.isFinite(s.sessions) &&
        Number.isFinite(s.listeners)
    )
}

async function readLive(now: number) {
    if (!redisClient.isHealthy()) {
        return { snapshot: null, history: [], peopleThisWeek: 0 }
    }
    const [snapshotRaw, historyRaw] = await Promise.all([
        redisClient.get(OPS_LIVE_SESSIONS_KEY),
        redisClient.lrange(PUBLIC_LIVE_HISTORY_KEY, 0, -1),
    ])
    const history = historyRaw
        .map((raw) => parseJson<unknown>(raw))
        .filter(isSample)
        .reverse()
    let peopleThisWeek = 0
    const client = redisClient.getClient() as {
        pfcount?: (key: string) => Promise<number>
    } | null
    if (client?.pfcount) {
        peopleThisWeek = await client.pfcount(
            `${LISTENER_REACH_KEY_PREFIX}:${isoWeek(now)}:all`,
        )
    }
    return {
        snapshot: parseJson<OpsLiveSessionsSnapshot>(snapshotRaw),
        history,
        peopleThisWeek,
    }
}

type HourRow = { hour: unknown; plays: unknown }
type TotalsRow = { total: unknown; autoplay: unknown }

async function readPlays(now: number) {
    const prisma = getPrismaClient()
    // Hour buckets aligned to the clock: the current hour is the last one.
    const end = Math.floor(now / HOUR_MS) * HOUR_MS + HOUR_MS
    const from = new Date(end - 24 * HOUR_MS)
    const [hours, totals] = await Promise.all([
        prisma.$queryRaw<HourRow[]>`
            SELECT floor(extract(epoch FROM ("playedAt" - ${from.toISOString()}::timestamp)) / 3600) AS hour,
                   count(*) AS plays
            FROM track_history
            WHERE "playedAt" >= ${from.toISOString()}::timestamp
            GROUP BY 1`,
        prisma.$queryRaw<TotalsRow[]>`
            SELECT count(*) AS total,
                   count(*) FILTER (WHERE "isAutoplay") AS autoplay
            FROM track_history
            WHERE "playedAt" >= ${new Date(now - 24 * HOUR_MS).toISOString()}::timestamp`,
    ])
    const perHour = Array.from({ length: 24 }, (_, i) => ({
        t: new Date(from.getTime() + i * HOUR_MS).toISOString(),
        count: 0,
    }))
    for (const row of hours) {
        const i = Number(row.hour)
        if (i >= 0 && i < 24) perHour[i].count = Number(row.plays)
    }
    const total = Number(totals[0]?.total ?? 0)
    const autoplay = Number(totals[0]?.autoplay ?? 0)
    return {
        tracksPerHour: perHour,
        tracks24h: total,
        autoplayPct24h: total > 0 ? Math.round((autoplay / total) * 100) : 0,
    }
}

export async function buildPublicLiveStats(
    now = Date.now(),
): Promise<PublicLiveStats> {
    const [live, plays] = await Promise.all([readLive(now), readPlays(now)])
    const snapshot = live.snapshot
    const servers =
        snapshot?.totalGuilds ??
        (await getPrismaClient().guild.count({ where: { leftAt: null } }))
    const sessions = snapshot?.sessions ?? []
    return {
        generatedAt: new Date(now).toISOString(),
        live: snapshot !== null,
        servers,
        sessionsNow: snapshot?.activeSessions ?? 0,
        listenersNow: snapshot?.listeners ?? 0,
        topSessions: sessions
            .map((s) => s.listeners)
            .filter((n) => n > 0)
            .sort((a, b) => b - a)
            .slice(0, TOP_SESSIONS),
        peopleThisWeek: live.peopleThisWeek,
        history: live.history,
        ...plays,
    }
}

/** Cached for a minute; concurrent callers share one build. */
export async function getPublicLiveStats(
    now = Date.now(),
): Promise<PublicLiveStats> {
    if (cached && now - cached.at < CACHE_MS) return cached.value
    if (!inflight) {
        inflight = buildPublicLiveStats(now)
            .then((value) => {
                cached = { at: Date.now(), value }
                return value
            })
            .finally(() => {
                inflight = null
            })
    }
    return inflight
}

export function resetPublicLiveStatsCacheForTests(): void {
    cached = null
    inflight = null
}
