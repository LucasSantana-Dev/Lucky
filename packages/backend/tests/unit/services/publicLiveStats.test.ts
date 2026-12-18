import { describe, test, expect, beforeEach, jest } from '@jest/globals'

const queryRaw = jest.fn<(...args: unknown[]) => Promise<unknown>>()
const guildCount = jest.fn<(...args: unknown[]) => Promise<number>>()
jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => ({
        $queryRaw: (...args: unknown[]) => queryRaw(...args),
        guild: { count: (...args: unknown[]) => guildCount(...args) },
    }),
}))

const redisGet = jest.fn<(key: string) => Promise<string | null>>()
const redisLrange = jest.fn<(...args: unknown[]) => Promise<string[]>>()
const pfcount = jest.fn<(key: string) => Promise<number>>()
const isHealthy = jest.fn(() => true)
jest.mock('@lucky/shared/services', () => ({
    redisClient: {
        isHealthy: () => isHealthy(),
        get: (key: string) => redisGet(key),
        lrange: (...args: unknown[]) => redisLrange(...args),
        getClient: () => ({ pfcount: (key: string) => pfcount(key) }),
    },
}))

import {
    buildPublicLiveStats,
    getPublicLiveStats,
    resetPublicLiveStatsCacheForTests,
} from '../../../src/services/publicLiveStats'

const NOW = Date.UTC(2026, 11, 16, 22, 30)
const SNAPSHOT = {
    generatedAt: new Date(NOW).toISOString(),
    totalGuilds: 120,
    externalGuilds: 115,
    activeSessions: 3,
    externalSessions: 2,
    internalSessions: 1,
    listeners: 9,
    externalListeners: 5,
    sessions: [
        { guildId: '1', guildName: 'Game Room', listeners: 2 },
        { guildId: '2', guildName: 'Palácio', listeners: 4 },
        { guildId: '3', guildName: 'Wiggler', listeners: 3 },
        { guildId: '4', guildName: 'Empty', listeners: 0 },
    ],
}

function playsRows(
    hours: Array<[number, number]>,
    total: number,
    auto: number,
) {
    queryRaw
        .mockResolvedValueOnce(
            hours.map(([hour, plays]) => ({ hour, plays: BigInt(plays) })),
        )
        .mockResolvedValueOnce([
            { total: BigInt(total), autoplay: BigInt(auto) },
        ])
}

describe('publicLiveStats', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        resetPublicLiveStatsCacheForTests()
        isHealthy.mockReturnValue(true)
        pfcount.mockResolvedValue(42)
    })

    test('builds aggregates without names, ids or titles', async () => {
        redisGet.mockResolvedValue(JSON.stringify(SNAPSHOT))
        redisLrange.mockResolvedValue([
            JSON.stringify({ t: 'b', sessions: 3, listeners: 9 }),
            'not json',
            JSON.stringify({ t: 'a', sessions: 1, listeners: 2 }),
        ])
        playsRows(
            [
                [0, 5],
                [23, 7],
                [30, 99],
            ],
            40,
            10,
        )

        const stats = await buildPublicLiveStats(NOW)

        expect(stats).toMatchObject({
            live: true,
            servers: 120,
            sessionsNow: 3,
            listenersNow: 9,
            topSessions: [4, 3, 2],
            peopleThisWeek: 42,
            tracks24h: 40,
            autoplayPct24h: 25,
            history: [
                { t: 'a', sessions: 1, listeners: 2 },
                { t: 'b', sessions: 3, listeners: 9 },
            ],
        })
        expect(stats.tracksPerHour).toHaveLength(24)
        expect(stats.tracksPerHour[0].count).toBe(5)
        expect(stats.tracksPerHour[23]).toEqual({
            t: new Date(Date.UTC(2026, 11, 16, 22)).toISOString(),
            count: 7,
        })
        const body = JSON.stringify(stats)
        for (const secret of ['Game Room', 'Palácio', 'guildId', 'guildName']) {
            expect(body).not.toContain(secret)
        }
        expect(pfcount).toHaveBeenCalledWith('bot:reach:listeners:2026-W51:all')
    })

    test('falls back to the database when the bot reading is missing', async () => {
        redisGet.mockResolvedValue(null)
        redisLrange.mockResolvedValue([])
        guildCount.mockResolvedValue(77)
        playsRows([], 0, 0)

        const stats = await buildPublicLiveStats(NOW)

        expect(stats).toMatchObject({
            live: false,
            servers: 77,
            sessionsNow: 0,
            topSessions: [],
            autoplayPct24h: 0,
        })
        expect(guildCount).toHaveBeenCalledWith({ where: { leftAt: null } })
    })

    test('skips Redis when it is down', async () => {
        isHealthy.mockReturnValue(false)
        guildCount.mockResolvedValue(10)
        playsRows([], 0, 0)

        const stats = await buildPublicLiveStats(NOW)

        expect(stats.live).toBe(false)
        expect(redisGet).not.toHaveBeenCalled()
        expect(pfcount).not.toHaveBeenCalled()
    })

    test('builds once a minute for concurrent callers', async () => {
        redisGet.mockResolvedValue(JSON.stringify(SNAPSHOT))
        redisLrange.mockResolvedValue([])
        playsRows([], 1, 0)

        const [a, b] = await Promise.all([
            getPublicLiveStats(NOW),
            getPublicLiveStats(NOW),
        ])
        const c = await getPublicLiveStats(Date.now())

        expect(a).toBe(b)
        expect(c).toBe(a)
        expect(queryRaw).toHaveBeenCalledTimes(2)
    })
})
