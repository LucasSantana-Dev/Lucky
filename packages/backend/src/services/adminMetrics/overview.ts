import type {
    AdminMetric,
    AdminOverview,
    AdminPeriod,
    AdminScope,
} from '@lucky/shared/constants'
import { type Db, iso, num, ratio } from './db'
import { loadDirectory } from './directory'
import { EMPTY_HEALTH_COUNTS } from './health'
import { loadCountedJoins, loadLeaves, inRange } from './membership'
import {
    bucketStarts,
    bucketUnit,
    countByBucket,
    fillSeries,
    mergeSeriesValues,
    previousBeyondPlayRetention,
    resolveWindow,
    windowHeader,
    type SeriesValues,
} from './periods'
import {
    autoplayShare,
    loadActiveSeries,
    loadActiveServers,
    loadCommandSeries,
    loadCommandStats,
    loadPlaySeries,
    loadPlayStats,
    skipRate,
} from './playQueries'
import { inScope, resolveScope } from './scope'

const metric = (value: number, previous: number | null): AdminMetric => ({
    value,
    previous,
})

type FailingRow = { command: string; n: bigint; errors: bigint }

export async function buildOverview(
    db: Db,
    period: AdminPeriod,
    scope: AdminScope,
    now: Date,
): Promise<AdminOverview> {
    const w = resolveWindow(period, now)
    const unit = bucketUnit(period)
    const ctx = await resolveScope(db, scope)
    const f = ctx.filter

    const [
        plays,
        prevPlays,
        cmds,
        prevCmds,
        active,
        prevActive,
        playSeries,
        cmdSeries,
        activeSeries,
        joins,
        leaves,
        directory,
        supportNew,
        failing,
    ] = await Promise.all([
        loadPlayStats(db, w.from, w.to, f),
        loadPlayStats(db, w.previousFrom, w.previousTo, f),
        loadCommandStats(db, w.from, w.to, f),
        loadCommandStats(db, w.previousFrom, w.previousTo, f),
        loadActiveServers(db, w.from, w.to, f),
        loadActiveServers(db, w.previousFrom, w.previousTo, f),
        loadPlaySeries(db, w.from, w.to, unit, f),
        loadCommandSeries(db, w.from, w.to, unit, f),
        loadActiveSeries(db, w.from, w.to, unit, f),
        loadCountedJoins(db, f),
        loadLeaves(db, w.previousFrom, w.to, f),
        loadDirectory(db, now),
        db.supportReport.count({ where: { status: 'new' } }),
        db.$queryRaw<FailingRow[]>`
            SELECT command, count(*) AS n,
                   count(*) FILTER (WHERE outcome = 'error') AS errors
            FROM command_events
            WHERE "occurredAt" >= ${w.from.toISOString()}::timestamp
              AND "occurredAt" < ${w.to.toISOString()}::timestamp
              AND (${f.all}::boolean OR ("guildId" IS NOT NULL AND "guildId" <> ALL(${f.excluded}::text[])))
            GROUP BY command
            HAVING count(*) FILTER (WHERE outcome = 'error') > 0
            ORDER BY errors DESC, command
            LIMIT 5`,
    ])

    const joinsNow = joins.filter((j) => inRange(j.at, w.from, w.to))
    const joinsPrev = joins.filter((j) =>
        inRange(j.at, w.previousFrom, w.previousTo),
    )
    const leavesNow = leaves.filter((l) => inRange(l.at, w.from, w.to))
    const leavesPrev = leaves.filter((l) =>
        inRange(l.at, w.previousFrom, w.previousTo),
    )

    const joinBuckets = countByBucket(
        joinsNow.map((j) => j.at),
        unit,
    )
    const leaveBuckets = countByBucket(
        leavesNow.map((l) => l.at),
        unit,
    )
    const eventSeries = new Map<string, SeriesValues>()
    for (const [at, joinsCount] of joinBuckets) {
        eventSeries.set(at, { ...eventSeries.get(at), joins: joinsCount })
    }
    for (const [at, leavesCount] of leaveBuckets) {
        eventSeries.set(at, { ...eventSeries.get(at), leaves: leavesCount })
    }
    const series = fillSeries(
        bucketStarts(w.from, w.to, unit),
        mergeSeriesValues(playSeries, cmdSeries, activeSeries, eventSeries),
    )

    const scoped = directory.filter((g) => inScope(ctx, g.guildId))
    const health = { ...EMPTY_HEALTH_COUNTS }
    for (const guild of scoped) health[guild.health] += 1

    const atRisk = scoped
        .filter((g) => g.health === 'at_risk' && g.lastPlayAt)
        .sort(
            (a, b) =>
                (a.lastPlayAt?.getTime() ?? 0) - (b.lastPlayAt?.getTime() ?? 0),
        )
        .slice(0, 5)
        .map((g) => ({
            guildId: g.guildId,
            name: g.name,
            lastPlayAt: g.lastPlayAt?.toISOString() ?? '',
        }))

    const recent = leavesNow.slice(0, 5)
    const playsEver = await loadPlaysEver(
        db,
        recent.map((l) => l.guildId),
    )

    // track_history is trimmed to 30 days: an older previous window is
    // empty by retention, not by silence, so it reads as null.
    const noPlayHistory = previousBeyondPlayRetention(w, now)
    const playPrev = (value: number): number | null =>
        noPlayHistory ? null : value

    return {
        ...windowHeader(period, scope, w, now),
        kpis: {
            totalServers: scoped.filter((g) => g.leftAt === null).length,
            activeServers: metric(active, playPrev(prevActive)),
            playingServers: metric(
                plays.playingServers,
                playPrev(prevPlays.playingServers),
            ),
            plays: metric(plays.plays, playPrev(prevPlays.plays)),
            requestedPlays: metric(
                plays.requestedPlays,
                playPrev(prevPlays.requestedPlays),
            ),
            requesters: metric(
                plays.requesters,
                playPrev(prevPlays.requesters),
            ),
            newServers: metric(joinsNow.length, joinsPrev.length),
            leftServers: metric(leavesNow.length, leavesPrev.length),
            commands: metric(cmds.commands, prevCmds.commands),
            commandErrorRate: metric(
                ratio(cmds.errors, cmds.commands),
                ratio(prevCmds.errors, prevCmds.commands),
            ),
            commandP95Ms: metric(cmds.p95Ms, prevCmds.p95Ms),
            skipRate: metric(skipRate(plays), playPrev(skipRate(prevPlays))),
            autoplayShare: metric(
                autoplayShare(plays),
                playPrev(autoplayShare(prevPlays)),
            ),
        },
        series,
        health,
        attention: {
            supportNew,
            recentLeaves: recent.map((l) => ({
                guildId: l.guildId,
                name: l.name,
                leftAt: iso(l.at) ?? '',
                plays: playsEver.get(l.guildId) ?? 0,
            })),
            atRisk,
            failingCommands: failing.map((r) => ({
                command: r.command,
                errors: num(r.errors),
                errorRate: ratio(num(r.errors), num(r.n)),
            })),
        },
    }
}

/** Plays still on record (retention is 30 days) for a handful of guilds. */
async function loadPlaysEver(
    db: Db,
    ids: string[],
): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map()
    const rows = await db.$queryRaw<Array<{ g: string; n: bigint }>>`
        SELECT "guildId" AS g, count(*) AS n FROM track_history
        WHERE "guildId" = ANY(${ids}::text[]) GROUP BY "guildId"`
    return new Map(rows.map((r) => [r.g, num(r.n)]))
}
