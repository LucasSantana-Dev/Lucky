import { getPrismaClient } from '../utils/database/prismaClient'

/** Play counts that earn a milestone line in the weekly recap. */
export const RECAP_MILESTONES = [100, 250, 500, 1000, 2500, 5000, 10000, 25000]

/** Fewer requests than this and nobody is DJ of the week. */
export const DJ_MIN_REQUESTS = 3

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

export interface RecapHighlights {
    /** Members who queued the most songs themselves (autoplay left out). */
    djs: Array<{ userId: string; requests: number }>
    /** The milestone this week crossed, if any. */
    milestone: number | null
}

/** The biggest milestone in `(before, after]`, or null. */
export function crossedMilestone(before: number, after: number): number | null {
    let crossed: number | null = null
    for (const mark of RECAP_MILESTONES) {
        if (before < mark && after >= mark) crossed = mark
    }
    return crossed
}

/**
 * The social lines of the weekly recap: who asked for the most songs, and
 * whether the server's running total crossed a milestone. Kept apart from
 * RecapPayload on purpose, so no member id ends up in the weekly archive.
 * The running total counts archived weeks, so it starts when the archive
 * did for that server.
 */
export async function getRecapHighlights(
    guildId: string,
    from: Date,
    to: Date,
    weekPlays: number,
    limit = 3,
): Promise<RecapHighlights> {
    const prisma = getPrismaClient()
    const [rows, archived, guild] = await Promise.all([
        prisma.trackHistory.groupBy({
            by: ['playedBy'],
            where: {
                guildId,
                playedAt: { gte: from, lt: to },
                isAutoplay: false,
                playedBy: { not: null },
            },
            _count: { _all: true },
            orderBy: [{ _count: { playedBy: 'desc' } }, { playedBy: 'asc' }],
            take: Math.max(1, Math.floor(limit)),
        }),
        prisma.recapWeek.aggregate({
            where: { guildId, weekEnd: { lte: from } },
            _sum: { plays: true },
            _min: { weekEnd: true },
        }),
        prisma.guild.findUnique({
            where: { discordId: guildId },
            select: { joinedAt: true },
        }),
    ])
    const djs = rows
        .filter((row) => row.playedBy && row._count._all >= DJ_MIN_REQUESTS)
        .map((row) => ({
            userId: row.playedBy as string,
            requests: row._count._all,
        }))
    const before = archived._sum.plays ?? 0
    // The total is only honest when the archive covers the server's whole
    // stay: a server that joined before its first archived week has older
    // plays the sum cannot see, so it gets no milestone.
    const firstWeekEnd = archived._min.weekEnd
    const countedSince = firstWeekEnd
        ? firstWeekEnd.getTime() - WEEK_MS
        : from.getTime()
    const joinedAt = guild?.joinedAt?.getTime()
    const complete = joinedAt !== undefined && joinedAt >= countedSince
    return {
        djs,
        milestone: complete
            ? crossedMilestone(before, before + weekPlays)
            : null,
    }
}
