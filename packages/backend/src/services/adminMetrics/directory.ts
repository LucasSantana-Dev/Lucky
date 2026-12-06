import type { AdminServerHealth } from '@lucky/shared/constants'
import { type Db, num } from './db'
import { classifyHealth } from './health'

const DAY_MS = 86_400_000

export type DirectoryGuild = {
    guildId: string
    name: string
    icon: string | null
    joinedAt: Date | null
    leftAt: Date | null
    lastPlayAt: Date | null
    playDays30: number
    health: AdminServerHealth
}

type PlayStatRow = { g: string; last_play: Date; days30: bigint }

/**
 * Every guild in the guilds table with its health. Last play is a
 * GROUP BY guildId over track_history (retention keeps it to 30 days), the
 * one query here not bounded by the chosen window.
 */
export async function loadDirectory(
    db: Db,
    now: Date,
    only: string | null = null,
): Promise<DirectoryGuild[]> {
    const since30 = new Date(now.getTime() - 30 * DAY_MS).toISOString()
    const [guilds, plays] = await Promise.all([
        db.guild.findMany({
            where: only ? { discordId: only } : undefined,
            select: {
                discordId: true,
                name: true,
                icon: true,
                joinedAt: true,
                leftAt: true,
            },
        }),
        db.$queryRaw<PlayStatRow[]>`
            SELECT "guildId" AS g,
                   max("playedAt") AS last_play,
                   count(DISTINCT date_trunc('day', "playedAt"))
                       FILTER (WHERE "playedAt" > ${since30}::timestamp) AS days30
            FROM track_history
            WHERE (${only}::text IS NULL OR "guildId" = ${only})
            GROUP BY "guildId"`,
    ])
    const byGuild = new Map(plays.map((p) => [p.g, p]))
    return guilds.map((g) => {
        const stat = byGuild.get(g.discordId)
        const lastPlayAt = stat ? new Date(stat.last_play) : null
        const playDays30 = num(stat?.days30)
        return {
            guildId: g.discordId,
            name: g.name,
            icon: g.icon,
            joinedAt: g.joinedAt,
            leftAt: g.leftAt,
            lastPlayAt,
            playDays30,
            health: classifyHealth({
                now,
                joinedAt: g.joinedAt,
                leftAt: g.leftAt,
                lastPlayAt,
                playDays30,
            }),
        }
    })
}
