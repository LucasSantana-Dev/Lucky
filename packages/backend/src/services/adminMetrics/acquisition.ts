import type {
    AdminAcquisition,
    AdminPeriod,
    AdminScope,
} from '@lucky/shared/constants'
import { type Db, num } from './db'
import { loadCountedJoins, inRange } from './membership'
import { resolveWindow, windowHeader } from './periods'
import {
    bucketLeaveReason,
    bucketSessionEndReason,
    countBuckets,
} from './reasons'
import { resolveScope } from './scope'
import { loadJoinSources } from './servers'

const DAY_MS = 86_400_000

type PlayAfterJoin = {
    g: string
    t: string
    first_play: Date
    days: bigint
}

type ReasonRow = { reason: string | null; n: bigint }

export async function buildAcquisition(
    db: Db,
    period: AdminPeriod,
    scope: AdminScope,
    now: Date,
): Promise<AdminAcquisition> {
    const w = resolveWindow(period, now)
    const ctx = await resolveScope(db, scope)
    const f = ctx.filter

    const [allJoins, clicks, leaveRows, endRows] = await Promise.all([
        loadCountedJoins(db, f),
        db.$queryRaw<Array<{ source: string | null; n: bigint }>>`
            SELECT "utmSource" AS source, count(*) AS n FROM invite_clicks
            WHERE "occurredAt" >= ${w.from.toISOString()}::timestamp
              AND "occurredAt" < ${w.to.toISOString()}::timestamp
            GROUP BY "utmSource"`,
        reasonCounts(db, 'guild_left', w.from, w.to, f),
        reasonCounts(db, 'session_ended', w.from, w.to, f),
    ])
    const joins = allJoins.filter((j) => inRange(j.at, w.from, w.to))

    // Plays after each join, one aggregate row per join (the unnest pairs
    // each guild with its join time; the (guildId, playedAt) index serves it).
    const plays = joins.length
        ? await db.$queryRaw<PlayAfterJoin[]>`
            SELECT j.g, j.t, min(th."playedAt") AS first_play,
                   count(DISTINCT date_trunc('day', th."playedAt")) AS days
            FROM unnest(${joins.map((j) => j.guildId)}::text[],
                        ${joins.map((j) => j.at.toISOString())}::text[]) AS j(g, t)
            JOIN track_history th
              ON th."guildId" = j.g AND th."playedAt" >= j.t::timestamp
            GROUP BY j.g, j.t`
        : []
    const sources = await loadJoinSources(
        db,
        joins.map((j) => j.guildId),
    )

    // Keyed by guild and join time: a guild can have more than one counted join.
    const playByJoin = new Map(plays.map((p) => [`${p.g}|${p.t}`, p]))

    const bySource = new Map<
        string,
        { clicks: number; joins: number; firstPlay: number }
    >()
    const entry = (source: string) => {
        let e = bySource.get(source)
        if (!e) {
            e = { clicks: 0, joins: 0, firstPlay: 0 }
            bySource.set(source, e)
        }
        return e
    }

    let firstPlay = 0
    let returned = 0
    for (const join of joins) {
        const source = sources.get(join.guildId) ?? 'unknown'
        entry(source).joins += 1
        const after = playByJoin.get(`${join.guildId}|${join.at.toISOString()}`)
        if (!after) continue
        const first = new Date(after.first_play)
        if (first.getTime() - join.at.getTime() <= 7 * DAY_MS) {
            firstPlay += 1
            entry(source).firstPlay += 1
        }
        if (num(after.days) >= 2) returned += 1
    }

    let totalClicks = 0
    for (const row of clicks) {
        const n = num(row.n)
        totalClicks += n
        entry(row.source?.trim() || 'direct').clicks += n
    }

    return {
        ...windowHeader(period, scope, w, now),
        funnel: {
            clicks: totalClicks,
            joins: joins.length,
            firstPlay,
            returned,
        },
        sources: [...bySource.entries()]
            .map(([source, v]) => ({ source, ...v }))
            .sort(
                (a, b) =>
                    b.joins - a.joins ||
                    b.clicks - a.clicks ||
                    a.source.localeCompare(b.source),
            ),
        leaveReasons: countBuckets(leaveRows, bucketLeaveReason),
        sessionEndReasons: countBuckets(endRows, bucketSessionEndReason),
    }
}

async function reasonCounts(
    db: Db,
    kind: 'guild_left' | 'session_ended',
    from: Date,
    to: Date,
    f: { all: boolean; excluded: string[] },
): Promise<Array<{ reason: string | null; count: number }>> {
    const rows = await db.$queryRaw<ReasonRow[]>`
        SELECT reason, count(*) AS n FROM activation_events
        WHERE kind = ${kind}
          AND "occurredAt" >= ${from.toISOString()}::timestamp
          AND "occurredAt" < ${to.toISOString()}::timestamp
          AND (${f.all}::boolean OR "guildDiscordId" <> ALL(${f.excluded}::text[]))
        GROUP BY reason`
    return rows.map((r) => ({ reason: r.reason, count: num(r.n) }))
}
