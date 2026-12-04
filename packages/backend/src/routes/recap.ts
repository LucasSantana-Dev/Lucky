import type { Express, Response } from 'express'
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth'
import { requireGuildModuleAccess } from '../middleware/guildAccess'
import { validateParams } from '../middleware/validate'
import { asyncHandler } from '../middleware/asyncHandler'
import { managementSchemas as s } from '../schemas/management'
import { getRecapCardTracks, getWeeklyRecap } from '@lucky/shared/services'
import {
    latestRecapBoundary,
    nextRecapBoundary,
    RECAP_WEEK_MS,
} from '@lucky/shared/services/recapTiming'
import {
    rankArtists,
    recapIdentity,
} from '@lucky/shared/services/render/recapIdentity'
import { getPrismaClient } from '@lucky/shared/utils'
import { paramToString as p } from '../utils/paramCoerce'
import { memberDisplayService } from '../services/MemberDisplayService'

const HOUR_MS = 60 * 60 * 1000
const WEEK_HOURS = RECAP_WEEK_MS / HOUR_MS
/** Covers in the dashboard mosaic: a 3x3 grid. */
const MOSAIC_SIZE = 9
/** Upper bound on the play times read for the hourly chart. */
const MAX_HOURLY_ROWS = 20_000

/** Plays and listened seconds over `[from, to)`, skips included like the recap. */
async function totals(guildId: string, from: Date, to: Date) {
    const agg = await getPrismaClient().trackHistory.aggregate({
        where: { guildId, playedAt: { gte: from, lt: to } },
        _count: { _all: true },
        _sum: { playDuration: true },
    })
    return {
        plays: agg._count._all,
        listenedSeconds: agg._sum.playDuration ?? 0,
    }
}

/**
 * Plays per hour since `from`, index 0 being the hour that starts at
 * `from`. The page groups them into the viewer's own days.
 */
async function hourlyPlays(guildId: string, from: Date, to: Date) {
    const rows = await getPrismaClient().trackHistory.findMany({
        where: { guildId, playedAt: { gte: from, lt: to } },
        select: { playedAt: true },
        take: MAX_HOURLY_ROWS,
    })
    const hours = new Array<number>(WEEK_HOURS).fill(0)
    for (const { playedAt } of rows) {
        const i = Math.floor((playedAt.getTime() - from.getTime()) / HOUR_MS)
        if (i >= 0 && i < WEEK_HOURS) hours[i]++
    }
    return hours
}

/** Entries in the discoveries and top requester lists. */
const LIST_SIZE = 5

/**
 * Artists first heard this week: played (not skipped) since `from` and
 * absent from the history before it. Empty when there is no earlier history
 * to compare with, where every artist would count as new. Spellings of one
 * artist ("Milo j", "MILO J") are one artist here, like in the top list.
 */
async function discoveries(guildId: string, from: Date, to: Date) {
    const prisma = getPrismaClient()
    const earlier = await prisma.trackHistory.count({
        where: { guildId, playedAt: { lt: from } },
    })
    if (earlier === 0) return []
    const thisWeek = await prisma.trackHistory.groupBy({
        by: ['author'],
        where: { guildId, skipped: false, playedAt: { gte: from, lt: to } },
        _count: { _all: true },
        orderBy: [{ _count: { author: 'desc' } }, { author: 'asc' }],
    })
    if (thisWeek.length === 0) return []
    const seen = await prisma.trackHistory.findMany({
        where: { guildId, playedAt: { lt: from } },
        distinct: ['author'],
        select: { author: true },
    })
    const known = new Set(seen.map((r) => recapIdentity.artist(r.author).key))
    return rankArtists(
        thisWeek
            .filter((a) => !known.has(recapIdentity.artist(a.author).key))
            .map((a) => ({ author: a.author, plays: a._count._all })),
        LIST_SIZE,
    )
}

/** Members who queued the most songs since `from`; autoplay picks excluded. */
async function topRequesters(guildId: string, from: Date, to: Date) {
    const rows = await getPrismaClient().trackHistory.groupBy({
        by: ['playedBy'],
        where: {
            guildId,
            isAutoplay: false,
            playedBy: { not: null },
            playedAt: { gte: from, lt: to },
        },
        _count: { _all: true },
        orderBy: [{ _count: { playedBy: 'desc' } }, { playedBy: 'asc' }],
        take: LIST_SIZE,
    })
    return Promise.all(
        rows.map(async (r) => {
            const userId = r.playedBy as string
            const member = await memberDisplayService.get(guildId, userId)
            return {
                userId,
                name: member?.name ?? null,
                avatarUrl: member?.avatarUrl ?? null,
                plays: r._count._all,
            }
        }),
    )
}

/**
 * Read-only view of a guild's weekly recap for the dashboard: where it posts,
 * when the next one goes out, and the week so far. The /recap command and the
 * scheduler stay the only writers of the recap columns (#2678).
 */
export function setupRecapRoutes(app: Express): void {
    app.get(
        '/api/guilds/:guildId/music/recap',
        requireAuth,
        requireGuildModuleAccess('music', 'view'),
        validateParams(s.guildIdParam),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = p(req.params.guildId)
            const now = new Date()
            const weekStart = latestRecapBoundary(now)
            const [row, week] = await Promise.all([
                getPrismaClient().guildSettings.findUnique({
                    where: { guildId },
                    select: {
                        recapChannelId: true,
                        recapLastPostedAt: true,
                        recapYearPostedFor: true,
                        stayConnected: true,
                    },
                }),
                getWeeklyRecap(guildId, weekStart, now, recapIdentity),
            ])
            // The same days of last week, like /recap preview compares.
            const [previous, covers, hourly, newArtists, requesters] =
                await Promise.all([
                    totals(
                        guildId,
                        new Date(weekStart.getTime() - RECAP_WEEK_MS),
                        new Date(now.getTime() - RECAP_WEEK_MS),
                    ),
                    getRecapCardTracks(
                        guildId,
                        weekStart,
                        now,
                        recapIdentity,
                        MOSAIC_SIZE,
                    ),
                    hourlyPlays(guildId, weekStart, now),
                    discoveries(guildId, weekStart, now),
                    topRequesters(guildId, weekStart, now),
                ])
            const channelId = row?.recapChannelId ?? null
            const closesAt = nextRecapBoundary(now).toISOString()
            res.json({
                channelId,
                lastPostedAt: row?.recapLastPostedAt?.toISOString() ?? null,
                nextPostAt: channelId ? closesAt : null,
                yearPostedFor: row?.recapYearPostedFor ?? null,
                stayConnected: row?.stayConnected ?? false,
                week: {
                    from: week.from,
                    to: week.to,
                    closesAt,
                    plays: week.plays,
                    listenedSeconds: week.listenedSeconds,
                    topTracks: week.topTracks,
                    topArtists: week.topArtists,
                    covers,
                    hourly,
                    newArtists,
                    requesters,
                },
                previous,
            })
        }),
    )
}
