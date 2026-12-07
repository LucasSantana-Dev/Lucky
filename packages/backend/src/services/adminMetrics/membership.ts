import type { Db } from './db'
import { type GuildFilter, matchesFilter } from './scope'

const COUNTED_JOIN_GAP_MS = 30 * 86_400_000

export type JoinEvent = { guildId: string; at: Date }

/**
 * Counted joins, as in scripts/music-first-gates.sql: a JOIN counts unless
 * the same guild had another JOIN in the 30 days before it (the comparison
 * is with the previous JOIN event, counted or not). Input must be ordered
 * by guild then time.
 */
export function countedJoins(events: JoinEvent[]): JoinEvent[] {
    const counted: JoinEvent[] = []
    let previous: JoinEvent | null = null
    for (const event of events) {
        const samePrevious: JoinEvent | null =
            previous && previous.guildId === event.guildId ? previous : null
        if (
            !samePrevious ||
            event.at.getTime() - samePrevious.at.getTime() > COUNTED_JOIN_GAP_MS
        ) {
            counted.push(event)
        }
        previous = event
    }
    return counted
}

/**
 * All JOIN events: the table is small (one row per add) and the dedupe needs
 * the history before the window, so this is not bounded by it.
 */
export async function loadCountedJoins(
    db: Db,
    f: GuildFilter,
): Promise<JoinEvent[]> {
    const rows = await db.$queryRaw<Array<{ g: string; t: Date }>>`
        SELECT "guildDiscordId" AS g, "occurredAt" AS t
        FROM guild_membership_events
        WHERE kind = 'JOIN'
        ORDER BY "guildDiscordId", "occurredAt"`
    return countedJoins(
        rows.map((r) => ({ guildId: r.g, at: new Date(r.t) })),
    ).filter((e) => matchesFilter(f, e.guildId))
}

export type LeaveEvent = { guildId: string; name: string; at: Date }

export async function loadLeaves(
    db: Db,
    from: Date,
    to: Date,
    f: GuildFilter,
): Promise<LeaveEvent[]> {
    const rows = await db.$queryRaw<
        Array<{ g: string; name: string; t: Date }>
    >`
        SELECT "guildDiscordId" AS g, "guildName" AS name, "occurredAt" AS t
        FROM guild_membership_events
        WHERE kind = 'LEAVE'
          AND "occurredAt" >= ${from.toISOString()}::timestamp
          AND "occurredAt" < ${to.toISOString()}::timestamp
        ORDER BY "occurredAt" DESC`
    return rows
        .map((r) => ({ guildId: r.g, name: r.name, at: new Date(r.t) }))
        .filter((e) => matchesFilter(f, e.guildId))
}

export function inRange(date: Date, from: Date, to: Date): boolean {
    return date.getTime() >= from.getTime() && date.getTime() < to.getTime()
}
