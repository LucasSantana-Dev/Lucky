import { getPrismaClient } from '../../utils/database/prismaClient'
import { warnLog } from '../../utils/general/log'
import {
    primaryArtistKey,
    primaryArtistName,
} from '../../utils/music/trackNormalization'
import { ACHIEVEMENT_KEYS, type AchievementKey } from './achievementKeys'
import {
    COLLECTOR_GOAL,
    DJ_WEEKS_GOAL,
    STREAK_GOAL,
    findDiscoveries,
    longestDailyStreak,
    type RequestRow,
} from './achievementRules'

const DAY_MS = 24 * 60 * 60 * 1000
/** Track history keeps 30 days: the rules that read it see that far. */
const HISTORY_DAYS = 30
/** Rows read per server for the discoverer rule; ~30 days of a busy server. */
const DISCOVERER_ROW_CAP = 20_000

export type AchievementStatus = {
    key: AchievementKey
    earned: boolean
    earnedAt: Date | null
    /** Where the member stands toward `goal`; equals `goal` once earned. */
    progress: number
    goal: number
}

type Evaluation = { progress: number; goal: number; guildId?: string }

async function streakProgress(userId: string, from: Date): Promise<Evaluation> {
    const rows = await getPrismaClient().trackHistory.findMany({
        where: {
            playedBy: userId,
            isAutoplay: false,
            playedAt: { gte: from },
        },
        select: { playedAt: true },
    })
    return {
        progress: longestDailyStreak(rows.map((row) => row.playedAt)),
        goal: STREAK_GOAL,
    }
}

async function discovererProgress(
    userId: string,
    from: Date,
): Promise<Evaluation> {
    const prisma = getPrismaClient()
    const mine = await prisma.trackHistory.groupBy({
        by: ['guildId'],
        where: { playedBy: userId, isAutoplay: false, playedAt: { gte: from } },
    })
    for (const { guildId } of mine) {
        const rows = await prisma.trackHistory.findMany({
            where: {
                guildId,
                isAutoplay: false,
                playedBy: { not: null },
                playedAt: { gte: from },
            },
            select: { playedBy: true, playedAt: true, author: true },
            orderBy: { playedAt: 'asc' },
            take: DISCOVERER_ROW_CAP,
        })
        const requests: RequestRow[] = rows.map((row) => ({
            guildId,
            playedBy: row.playedBy as string,
            playedAt: row.playedAt,
            artistKey: primaryArtistKey(row.author),
            artistName: primaryArtistName(row.author),
        }))
        const found = findDiscoveries(requests, from).some(
            (discovery) => discovery.userId === userId,
        )
        if (found) return { progress: 1, goal: 1, guildId }
    }
    return { progress: 0, goal: 1 }
}

async function djProgress(userId: string): Promise<Evaluation> {
    const awards = await getPrismaClient().djWeekAward.count({
        where: { discordUserId: userId },
    })
    return { progress: awards, goal: DJ_WEEKS_GOAL }
}

async function collectorProgress(userId: string): Promise<Evaluation> {
    const liked = await getPrismaClient().likedTrack.count({
        where: { discordUserId: userId },
    })
    return { progress: liked, goal: COLLECTOR_GOAL }
}

function evaluate(
    key: AchievementKey,
    userId: string,
    from: Date,
): Promise<Evaluation> {
    switch (key) {
        case 'streak_7':
            return streakProgress(userId, from)
        case 'discoverer':
            return discovererProgress(userId, from)
        case 'dj_week_3':
            return djProgress(userId)
        case 'collector':
            return collectorProgress(userId)
    }
}

const GOALS: Record<AchievementKey, number> = {
    streak_7: STREAK_GOAL,
    discoverer: 1,
    dj_week_3: DJ_WEEKS_GOAL,
    collector: COLLECTOR_GOAL,
}

/**
 * The member's achievements: the ones already earned, and progress toward
 * the rest. A rule that now passes is stored, so the badge stays after the
 * history that earned it is swept. A rule that fails to read shows as not
 * earned with no progress, and the others still come back.
 */
export async function getAchievements(
    userId: string,
    now = new Date(),
): Promise<AchievementStatus[]> {
    const prisma = getPrismaClient()
    const from = new Date(now.getTime() - HISTORY_DAYS * DAY_MS)
    const stored = await prisma.userAchievement.findMany({
        where: { discordUserId: userId },
        select: { key: true, earnedAt: true },
    })
    const earned = new Map(stored.map((row) => [row.key, row.earnedAt]))

    return Promise.all(
        ACHIEVEMENT_KEYS.map(async (key): Promise<AchievementStatus> => {
            const goal = GOALS[key]
            const earnedAt = earned.get(key)
            if (earnedAt) {
                return { key, earned: true, earnedAt, progress: goal, goal }
            }
            try {
                const result = await evaluate(key, userId, from)
                if (result.progress < result.goal) {
                    return {
                        key,
                        earned: false,
                        earnedAt: null,
                        progress: result.progress,
                        goal: result.goal,
                    }
                }
                // skipDuplicates: two reads at once may both earn it.
                await prisma.userAchievement.createMany({
                    data: [
                        {
                            discordUserId: userId,
                            key,
                            guildId: result.guildId ?? null,
                            earnedAt: now,
                        },
                    ],
                    skipDuplicates: true,
                })
                return {
                    key,
                    earned: true,
                    earnedAt: now,
                    progress: goal,
                    goal,
                }
            } catch (error) {
                warnLog({
                    message: 'achievements: rule failed',
                    data: {
                        key,
                        error:
                            error instanceof Error
                                ? error.message
                                : String(error),
                    },
                })
                return { key, earned: false, earnedAt: null, progress: 0, goal }
            }
        }),
    )
}

/**
 * Stores the #1 DJ of each server for the recap week `[from, to)`: the member
 * with the most requests (autoplay left out), ties broken by user id like the
 * recap. At least `minRequests`, like the recap's DJ line. Weeks already
 * stored are kept. Returns the members who requested anything that week, so
 * the caller can check their achievements.
 */
export async function awardDjsOfWeek(
    from: Date,
    to: Date,
    minRequests: number,
): Promise<{ awarded: number; requesters: string[] }> {
    const prisma = getPrismaClient()
    const rows = await prisma.trackHistory.groupBy({
        by: ['guildId', 'playedBy'],
        where: {
            playedAt: { gte: from, lt: to },
            isAutoplay: false,
            playedBy: { not: null },
        },
        _count: { _all: true },
    })
    const top = new Map<string, { userId: string; requests: number }>()
    const requesters = new Set<string>()
    for (const row of rows) {
        if (!row.playedBy) continue
        requesters.add(row.playedBy)
        const requests = row._count._all
        const current = top.get(row.guildId)
        if (
            !current ||
            requests > current.requests ||
            (requests === current.requests && row.playedBy < current.userId)
        ) {
            top.set(row.guildId, { userId: row.playedBy, requests })
        }
    }
    const data = [...top.entries()]
        .filter(([, dj]) => dj.requests >= minRequests)
        .map(([guildId, dj]) => ({
            guildId,
            weekEnd: to,
            discordUserId: dj.userId,
            requests: dj.requests,
        }))
    const result =
        data.length > 0
            ? await prisma.djWeekAward.createMany({
                  data,
                  skipDuplicates: true,
              })
            : { count: 0 }
    return {
        awarded: result.count,
        requesters: [...requesters].sort((a, b) => a.localeCompare(b)),
    }
}
