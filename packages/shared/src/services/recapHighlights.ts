import { getPrismaClient } from '../utils/database/prismaClient'

/** Play counts that earn a milestone line in the weekly recap. */
export const RECAP_MILESTONES = [100, 250, 500, 1000, 2500, 5000, 10000, 25000]

/** Fewer requests than this and nobody is DJ of the week. */
export const DJ_MIN_REQUESTS = 3

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** Most voters the thank-you line names; the rest are counted, not named. */
export const VOTER_NAME_LIMIT = 10

export interface RecapHighlights {
    /** Members who queued the most songs themselves (autoplay left out). */
    djs: Array<{ userId: string; requests: number }>
    /** The milestone this week crossed, if any. */
    milestone: number | null
    /**
     * Members who voted for Lucky on top.gg this week and asked for a song
     * (autoplay left out) here this week, so the thanks only names people this server knows.
     * At most VOTER_NAME_LIMIT ids; `voterCount` has the full number.
     */
    voters: string[]
    voterCount: number
}

/**
 * Who voted on top.gg inside the window and played here inside it too. A
 * vote is per person, not per server: the play is what ties a voter to this
 * server without reading its member list.
 */
export async function weekVotersInGuild(
    guildId: string,
    from: Date,
    to: Date,
): Promise<{ voters: string[]; voterCount: number }> {
    const prisma = getPrismaClient()
    // Starts from this server's own requesters, so the vote lookup is bounded
    // by them and not by every voter of the week.
    const rows = await prisma.trackHistory.groupBy({
        by: ['playedBy'],
        where: {
            guildId,
            playedAt: { gte: from, lt: to },
            isAutoplay: false,
            playedBy: { not: null },
        },
        _count: { _all: true },
        orderBy: [{ _count: { playedBy: 'desc' } }, { playedBy: 'asc' }],
    })
    const requesters = rows
        .map((row) => row.playedBy)
        .filter((id): id is string => typeof id === 'string')
    if (requesters.length === 0) return { voters: [], voterCount: 0 }
    const votes = await prisma.topggVoteEvent.findMany({
        where: {
            occurredAt: { gte: from, lt: to },
            userId: { in: requesters },
        },
        select: { userId: true },
        distinct: ['userId'],
    })
    const voted = new Set(votes.map((vote) => vote.userId))
    // Kept in request order: whoever asked for more songs is named first.
    const ids = requesters.filter((id) => voted.has(id))
    return { voters: ids.slice(0, VOTER_NAME_LIMIT), voterCount: ids.length }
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
    const [rows, archived, guild, voted] = await Promise.all([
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
        // The thanks is the least important line: a failed read drops it
        // and keeps the DJs and the milestone.
        weekVotersInGuild(guildId, from, to).catch(() => ({
            voters: [] as string[],
            voterCount: 0,
        })),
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
        ...voted,
    }
}

/**
 * Votes in the window, for the weekly baseline log: accepted votes (one per
 * person per 12 h, as top.gg allows) and how many people cast them.
 */
export async function countWeekVotes(
    from: Date,
    to: Date,
): Promise<{ votes: number; voters: number }> {
    const prisma = getPrismaClient()
    const where = { occurredAt: { gte: from, lt: to } }
    const [votes, voters] = await Promise.all([
        prisma.topggVoteEvent.count({ where }),
        prisma.topggVoteEvent.findMany({
            where,
            select: { userId: true },
            distinct: ['userId'],
        }),
    ])
    return { votes, voters: voters.length }
}
