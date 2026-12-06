import type {
    AdminCommandRow,
    AdminCommandsResponse,
    AdminPeriod,
    AdminScope,
} from '@lucky/shared/constants'
import { type Db, iso, num, ratio } from './db'
import { resolveWindow, windowHeader } from './periods'
import { type GuildFilter, resolveScope } from './scope'

type CommandRowRaw = {
    command: string
    n: bigint
    users: bigint
    servers: bigint
    errors: bigint
    user_errors: bigint
    denied: bigint
    p50: number | null
    p95: number | null
}

type LastErrorRaw = { command: string; error_class: string | null; at: Date }

/** Per-command rows for [from, to) under a guild filter. */
export async function loadCommandRows(
    db: Db,
    from: Date,
    to: Date,
    f: GuildFilter,
): Promise<AdminCommandRow[]> {
    const [rows, lastErrors] = await Promise.all([
        db.$queryRaw<CommandRowRaw[]>`
            SELECT command,
                   count(*) AS n,
                   count(DISTINCT "userId") AS users,
                   count(DISTINCT "guildId") AS servers,
                   count(*) FILTER (WHERE outcome = 'error') AS errors,
                   count(*) FILTER (WHERE outcome = 'user_error') AS user_errors,
                   count(*) FILTER (WHERE outcome = 'denied') AS denied,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY "latencyMs") AS p50,
                   percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs") AS p95
            FROM command_events
            WHERE "occurredAt" >= ${from.toISOString()}::timestamp
              AND "occurredAt" < ${to.toISOString()}::timestamp
              AND (${f.all}::boolean OR ("guildId" IS NOT NULL AND "guildId" <> ALL(${f.excluded}::text[])))
              AND (${f.only}::text[] IS NULL OR "guildId" = ANY(${f.only}::text[]))
            GROUP BY command
            ORDER BY n DESC, command`,
        db.$queryRaw<LastErrorRaw[]>`
            SELECT DISTINCT ON (command) command,
                   "errorClass" AS error_class, "occurredAt" AS at
            FROM command_events
            WHERE outcome = 'error'
              AND "occurredAt" >= ${from.toISOString()}::timestamp
              AND "occurredAt" < ${to.toISOString()}::timestamp
              AND (${f.all}::boolean OR ("guildId" IS NOT NULL AND "guildId" <> ALL(${f.excluded}::text[])))
              AND (${f.only}::text[] IS NULL OR "guildId" = ANY(${f.only}::text[]))
            ORDER BY command, "occurredAt" DESC`,
    ])
    const last = new Map(lastErrors.map((e) => [e.command, e]))
    return rows.map((r) => {
        const count = num(r.n)
        const errors = num(r.errors)
        const lastError = last.get(r.command)
        return {
            command: r.command,
            count,
            users: num(r.users),
            servers: num(r.servers),
            errors,
            userErrors: num(r.user_errors),
            denied: num(r.denied),
            errorRate: ratio(errors, count),
            p50Ms: Math.round(num(r.p50)),
            p95Ms: Math.round(num(r.p95)),
            lastErrorClass: lastError?.error_class ?? null,
            lastErrorAt: iso(lastError?.at),
        }
    })
}

export async function buildCommands(
    db: Db,
    period: AdminPeriod,
    scope: AdminScope,
    now: Date,
): Promise<AdminCommandsResponse> {
    const w = resolveWindow(period, now)
    const ctx = await resolveScope(db, scope)
    const f = ctx.filter
    const [commands, classes] = await Promise.all([
        loadCommandRows(db, w.from, w.to, f),
        db.$queryRaw<
            Array<{ error_class: string; command: string; n: bigint }>
        >`
            SELECT "errorClass" AS error_class, command, count(*) AS n
            FROM command_events
            WHERE "errorClass" IS NOT NULL
              AND "occurredAt" >= ${w.from.toISOString()}::timestamp
              AND "occurredAt" < ${w.to.toISOString()}::timestamp
              AND (${f.all}::boolean OR ("guildId" IS NOT NULL AND "guildId" <> ALL(${f.excluded}::text[])))
            GROUP BY "errorClass", command
            ORDER BY n DESC, "errorClass", command
            LIMIT 20`,
    ])
    return {
        ...windowHeader(period, scope, w, now),
        commands,
        errorClasses: classes.map((c) => ({
            errorClass: c.error_class,
            command: c.command,
            count: num(c.n),
        })),
    }
}
