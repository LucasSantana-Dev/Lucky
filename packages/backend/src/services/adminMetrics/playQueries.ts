import { type Db, num, ratio } from './db'
import type { GuildFilter } from './scope'
import type { BucketUnit, SeriesValues } from './periods'

export type PlayStats = {
    plays: number
    requestedPlays: number
    requesters: number
    skipped: number
    autoplay: number
    playingServers: number
}

type PlayStatsRow = {
    plays: bigint
    requested: bigint
    requesters: bigint
    skipped: bigint
    autoplay: bigint
    playing: bigint
}

/** Aggregates over track_history for [from, to). Uses (guildId, playedAt). */
export async function loadPlayStats(
    db: Db,
    from: Date,
    to: Date,
    f: GuildFilter,
): Promise<PlayStats> {
    const [row] = await db.$queryRaw<PlayStatsRow[]>`
        SELECT count(*) AS plays,
               count(*) FILTER (WHERE NOT "isAutoplay") AS requested,
               count(DISTINCT "playedBy") FILTER (WHERE NOT "isAutoplay") AS requesters,
               count(*) FILTER (WHERE skipped) AS skipped,
               count(*) FILTER (WHERE "isAutoplay") AS autoplay,
               count(DISTINCT "guildId") AS playing
        FROM track_history
        WHERE "playedAt" >= ${from.toISOString()}::timestamp
          AND "playedAt" < ${to.toISOString()}::timestamp
          AND (${f.all}::boolean OR "guildId" <> ALL(${f.excluded}::text[]))
          AND (${f.only}::text[] IS NULL OR "guildId" = ANY(${f.only}::text[]))`
    return {
        plays: num(row?.plays),
        requestedPlays: num(row?.requested),
        requesters: num(row?.requesters),
        skipped: num(row?.skipped),
        autoplay: num(row?.autoplay),
        playingServers: num(row?.playing),
    }
}

export const skipRate = (s: PlayStats): number => ratio(s.skipped, s.plays)
export const autoplayShare = (s: PlayStats): number =>
    ratio(s.autoplay, s.plays)

export type CommandStats = { commands: number; errors: number; p95Ms: number }

type CommandStatsRow = { n: bigint; errors: bigint; p95: number | null }

export async function loadCommandStats(
    db: Db,
    from: Date,
    to: Date,
    f: GuildFilter,
): Promise<CommandStats> {
    const [row] = await db.$queryRaw<CommandStatsRow[]>`
        SELECT count(*) AS n,
               count(*) FILTER (WHERE outcome = 'error') AS errors,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs") AS p95
        FROM command_events
        WHERE "occurredAt" >= ${from.toISOString()}::timestamp
          AND "occurredAt" < ${to.toISOString()}::timestamp
          AND (${f.all}::boolean OR ("guildId" IS NOT NULL AND "guildId" <> ALL(${f.excluded}::text[])))
          AND (${f.only}::text[] IS NULL OR "guildId" = ANY(${f.only}::text[]))`
    return {
        commands: num(row?.n),
        errors: num(row?.errors),
        p95Ms: Math.round(num(row?.p95)),
    }
}

/**
 * Servers that played a track OR ran a command (WAG, as in
 * scripts/music-first-gates.sql). Command rows without a guild never count.
 */
export async function loadActiveServers(
    db: Db,
    from: Date,
    to: Date,
    f: GuildFilter,
): Promise<number> {
    const [row] = await db.$queryRaw<Array<{ n: bigint }>>`
        SELECT count(DISTINCT g) AS n FROM (
            SELECT "guildId" AS g FROM track_history
            WHERE "playedAt" >= ${from.toISOString()}::timestamp
              AND "playedAt" < ${to.toISOString()}::timestamp
              AND (${f.all}::boolean OR "guildId" <> ALL(${f.excluded}::text[]))
              AND (${f.only}::text[] IS NULL OR "guildId" = ANY(${f.only}::text[]))
            UNION
            SELECT "guildId" AS g FROM command_events
            WHERE "occurredAt" >= ${from.toISOString()}::timestamp
              AND "occurredAt" < ${to.toISOString()}::timestamp
              AND "guildId" IS NOT NULL
              AND (${f.all}::boolean OR "guildId" <> ALL(${f.excluded}::text[]))
              AND (${f.only}::text[] IS NULL OR "guildId" = ANY(${f.only}::text[]))
        ) u`
    return num(row?.n)
}

type SeriesRow = Record<string, unknown> & { b: Date }

const key = (b: Date): string => new Date(b).toISOString()

/** plays and playingServers per bucket. */
export async function loadPlaySeries(
    db: Db,
    from: Date,
    to: Date,
    unit: BucketUnit,
    f: GuildFilter,
): Promise<Map<string, SeriesValues>> {
    const rows = await db.$queryRaw<SeriesRow[]>`
        SELECT date_trunc(${unit}::text, "playedAt") AS b,
               count(*) AS plays,
               count(DISTINCT "guildId") AS playing
        FROM track_history
        WHERE "playedAt" >= ${from.toISOString()}::timestamp
          AND "playedAt" < ${to.toISOString()}::timestamp
          AND (${f.all}::boolean OR "guildId" <> ALL(${f.excluded}::text[]))
          AND (${f.only}::text[] IS NULL OR "guildId" = ANY(${f.only}::text[]))
        GROUP BY 1`
    return new Map(
        rows.map((r) => [
            key(r.b),
            { plays: num(r.plays), playingServers: num(r.playing) },
        ]),
    )
}

/** commands and commandErrors per bucket. */
export async function loadCommandSeries(
    db: Db,
    from: Date,
    to: Date,
    unit: BucketUnit,
    f: GuildFilter,
): Promise<Map<string, SeriesValues>> {
    const rows = await db.$queryRaw<SeriesRow[]>`
        SELECT date_trunc(${unit}::text, "occurredAt") AS b,
               count(*) AS n,
               count(*) FILTER (WHERE outcome = 'error') AS errors
        FROM command_events
        WHERE "occurredAt" >= ${from.toISOString()}::timestamp
          AND "occurredAt" < ${to.toISOString()}::timestamp
          AND (${f.all}::boolean OR ("guildId" IS NOT NULL AND "guildId" <> ALL(${f.excluded}::text[])))
          AND (${f.only}::text[] IS NULL OR "guildId" = ANY(${f.only}::text[]))
        GROUP BY 1`
    return new Map(
        rows.map((r) => [
            key(r.b),
            { commands: num(r.n), commandErrors: num(r.errors) },
        ]),
    )
}

/** activeServers (plays or commands) per bucket. */
export async function loadActiveSeries(
    db: Db,
    from: Date,
    to: Date,
    unit: BucketUnit,
    f: GuildFilter,
): Promise<Map<string, SeriesValues>> {
    const rows = await db.$queryRaw<SeriesRow[]>`
        SELECT b, count(DISTINCT g) AS active FROM (
            SELECT date_trunc(${unit}::text, "playedAt") AS b, "guildId" AS g
            FROM track_history
            WHERE "playedAt" >= ${from.toISOString()}::timestamp
              AND "playedAt" < ${to.toISOString()}::timestamp
              AND (${f.all}::boolean OR "guildId" <> ALL(${f.excluded}::text[]))
              AND (${f.only}::text[] IS NULL OR "guildId" = ANY(${f.only}::text[]))
            UNION
            SELECT date_trunc(${unit}::text, "occurredAt"), "guildId"
            FROM command_events
            WHERE "occurredAt" >= ${from.toISOString()}::timestamp
              AND "occurredAt" < ${to.toISOString()}::timestamp
              AND "guildId" IS NOT NULL
              AND (${f.all}::boolean OR "guildId" <> ALL(${f.excluded}::text[]))
              AND (${f.only}::text[] IS NULL OR "guildId" = ANY(${f.only}::text[]))
        ) u GROUP BY b`
    return new Map(
        rows.map((r) => [key(r.b), { activeServers: num(r.active) }]),
    )
}
