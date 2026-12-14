import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import {
    clearRecapStatsCache,
    setupRecapRoutes,
} from '../../../src/routes/recap'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { sessionService } from '../../../src/services/SessionService'
import { guildAccessService } from '../../../src/services/GuildAccessService'
import { MOCK_SESSION_DATA, MOCK_GUILD_CONTEXT } from '../../fixtures/mock-data'
import type { AsyncMockFn } from '../../fixtures/mock-types'

jest.mock('../../../src/services/SessionService', () => ({
    sessionService: { getSession: jest.fn() },
}))

jest.mock('../../../src/services/GuildAccessService', () => ({
    guildAccessService: {
        resolveGuildContext: jest.fn(),
        hasAccess: jest.fn(),
    },
}))

const mockGetWeeklyRecap = jest.fn<AsyncMockFn>()
const mockGetRecapCardTracks = jest.fn<AsyncMockFn>()
jest.mock('@lucky/shared/services', () => ({
    getWeeklyRecap: (...args: any[]) => mockGetWeeklyRecap(...args),
    getRecapCardTracks: (...args: any[]) => mockGetRecapCardTracks(...args),
}))

const mockFindUnique = jest.fn<AsyncMockFn>()
const mockAggregate = jest.fn<AsyncMockFn>()
const mockFindMany = jest.fn<AsyncMockFn>()
const mockCount = jest.fn<AsyncMockFn>()
const mockGroupBy = jest.fn<AsyncMockFn>()
const mockQueryRaw = jest.fn<AsyncMockFn>()
const mockMemberDisplay = jest.fn<AsyncMockFn>()

jest.mock('../../../src/services/MemberDisplayService', () => ({
    memberDisplayService: {
        get: (...a: any[]) => mockMemberDisplay(...a),
    },
}))
jest.mock('@lucky/shared/utils', () => ({
    ...(jest.requireActual('@lucky/shared/utils') as object),
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    errorLog: jest.fn(),
    getPrismaClient: () => ({
        $queryRaw: (...a: any[]) => mockQueryRaw(...a),
        guildSettings: { findUnique: (...a: any[]) => mockFindUnique(...a) },
        trackHistory: {
            aggregate: (...a: any[]) => mockAggregate(...a),
            findMany: (...a: any[]) => mockFindMany(...a),
            count: (...a: any[]) => mockCount(...a),
            groupBy: (...a: any[]) => mockGroupBy(...a),
        },
    }),
}))

const GUILD_ID = '111111111111111111'
const WEEK = {
    schemaVersion: 1,
    guildId: GUILD_ID,
    from: '2026-11-29T18:00:00.000Z',
    to: '2026-11-30T12:00:00.000Z',
    plays: 12,
    skips: 2,
    autoplayPlays: 3,
    listenedSeconds: 2400,
    topTracks: [{ title: 'Song', author: 'Band', plays: 4 }],
    topArtists: [{ name: 'Band', plays: 6 }],
}

const COVERS = [
    { title: 'Song', author: 'Band', plays: 4, thumbnail: 'https://i/1.jpg' },
]

describe('Recap routes', () => {
    let app: express.Express

    beforeEach(() => {
        jest.clearAllMocks()
        clearRecapStatsCache()
        app = express()
        app.use(express.json())
        setupSessionMiddleware(app)
        setupRecapRoutes(app)
        app.use(errorHandler)
        jest.mocked(sessionService.getSession).mockResolvedValue(
            MOCK_SESSION_DATA as never,
        )
        jest.mocked(guildAccessService.resolveGuildContext).mockResolvedValue(
            MOCK_GUILD_CONTEXT as never,
        )
        jest.mocked(guildAccessService.hasAccess).mockReturnValue(true)
        mockGetWeeklyRecap.mockResolvedValue(WEEK)
        mockGetRecapCardTracks.mockResolvedValue(COVERS)
        mockAggregate.mockResolvedValue({
            _count: { _all: 8 },
            _sum: { playDuration: 1800 },
        })
        mockFindMany.mockResolvedValue([])
        mockCount.mockResolvedValue(0)
        mockGroupBy.mockResolvedValue([])
        mockQueryRaw.mockResolvedValue([])
        mockMemberDisplay.mockResolvedValue(null)
    })

    const get = () =>
        request(app)
            .get(`/api/guilds/${GUILD_ID}/music/recap`)
            .set('Cookie', ['sessionId=valid_session_id'])

    test('returns the channel, the next post and the week so far', async () => {
        mockFindUnique.mockResolvedValue({
            recapChannelId: '222222222222222222',
            recapLastPostedAt: new Date('2026-11-22T18:00:05Z'),
            recapYearPostedFor: null,
            stayConnected: true,
        })
        const res = await get()
        expect(res.status).toBe(200)
        expect(res.body.channelId).toBe('222222222222222222')
        expect(res.body.lastPostedAt).toBe('2026-11-22T18:00:05.000Z')
        expect(new Date(res.body.nextPostAt).getUTCDay()).toBe(0)
        expect(new Date(res.body.nextPostAt).getUTCHours()).toBe(18)
        expect(new Date(res.body.nextPostAt).getTime()).toBeGreaterThan(
            Date.now(),
        )
        expect(res.body.stayConnected).toBe(true)
        expect(res.body.week).toEqual({
            from: WEEK.from,
            to: WEEK.to,
            closesAt: res.body.nextPostAt,
            plays: 12,
            listenedSeconds: 2400,
            topTracks: WEEK.topTracks,
            topArtists: WEEK.topArtists,
            covers: COVERS,
            hourly: expect.any(Array),
            newArtists: [],
            requesters: [],
        })
        expect(res.body.week.hourly).toHaveLength(168)
        const weekFrom = (mockGetWeeklyRecap.mock.calls[0] as [string, Date])[1]
        expect(res.body.previous).toEqual({ plays: 8, listenedSeconds: 1800 })
        const [, coverFrom, , , coverLimit] = mockGetRecapCardTracks.mock
            .calls[0] as [string, Date, Date, unknown, number]
        expect(coverFrom).toEqual(weekFrom)
        expect(coverLimit).toBe(9)
        const prevWhere = (
            mockAggregate.mock.calls[0][0] as {
                where: { playedAt: { gte: Date; lt: Date } }
            }
        ).where.playedAt
        expect(weekFrom.getTime() - prevWhere.gte.getTime()).toBe(
            7 * 24 * 60 * 60 * 1000,
        )
        const [guildId, from, to] = mockGetWeeklyRecap.mock.calls[0] as [
            string,
            Date,
            Date,
        ]
        expect(guildId).toBe(GUILD_ID)
        expect(from.getUTCDay()).toBe(0)
        expect(from.getUTCHours()).toBe(18)
        expect(to.getTime()).toBeGreaterThan(from.getTime())
    })

    test('counts plays per hour since the week started', async () => {
        mockFindUnique.mockResolvedValue(null)
        // count(*) comes back as bigint from $queryRaw.
        mockQueryRaw.mockResolvedValue([
            { hour: 0, plays: BigInt(2) },
            { hour: 3, plays: BigInt(1) },
            { hour: 999, plays: BigInt(7) },
        ])
        const res = await get()
        expect(res.status).toBe(200)
        expect(res.body.week.hourly[0]).toBe(2)
        expect(res.body.week.hourly[3]).toBe(1)
        expect(
            (res.body.week.hourly as number[]).reduce((a, b) => a + b, 0),
        ).toBe(3)
    })

    test('reuses the week numbers for a minute but reads settings fresh', async () => {
        mockFindUnique.mockResolvedValue(null)
        await get()
        await get()
        expect(mockGetWeeklyRecap).toHaveBeenCalledTimes(1)
        expect(mockFindUnique).toHaveBeenCalledTimes(2)
    })

    test('lists artists first heard this week', async () => {
        mockFindUnique.mockResolvedValue(null)
        mockCount.mockResolvedValue(40)
        mockGroupBy.mockImplementation(async (args: any) => {
            if (args.by[0] !== 'author') return []
            if (!args.where.playedAt.gte) return [{ author: 'Old Band' }]
            return [
                { author: 'Old Band', _count: { _all: 5 } },
                { author: 'New Band', _count: { _all: 3 } },
            ]
        })
        const res = await get()
        expect(res.body.week.newArtists).toEqual([
            { name: 'New Band', plays: 3 },
        ])
    })

    test('treats spellings of one artist as one in discoveries', async () => {
        mockFindUnique.mockResolvedValue(null)
        mockCount.mockResolvedValue(40)
        mockGroupBy.mockImplementation(async (args: any) => {
            if (args.by[0] !== 'author') return []
            if (!args.where.playedAt.gte) return [{ author: 'MILO J' }]
            return [
                { author: 'Milo j', _count: { _all: 6 } },
                { author: 'Duki', _count: { _all: 2 } },
                { author: 'DUKI', _count: { _all: 1 } },
            ]
        })
        const res = await get()
        expect(res.body.week.newArtists).toEqual([{ name: 'Duki', plays: 3 }])
    })

    test('has no discoveries without earlier history', async () => {
        mockFindUnique.mockResolvedValue(null)
        mockCount.mockResolvedValue(0)
        mockGroupBy.mockResolvedValue([{ author: 'Band', _count: { _all: 3 } }])
        const res = await get()
        expect(res.body.week.newArtists).toEqual([])
    })

    test('names the members who queued the most', async () => {
        mockFindUnique.mockResolvedValue(null)
        mockGroupBy.mockImplementation(async (args: any) =>
            args.by[0] === 'playedBy'
                ? [
                      { playedBy: '333333333333333333', _count: { _all: 9 } },
                      { playedBy: '444444444444444444', _count: { _all: 2 } },
                  ]
                : [],
        )
        mockMemberDisplay.mockImplementation(async (...args: unknown[]) =>
            args[1] === '333333333333333333'
                ? { name: 'Luk', avatarUrl: 'https://cdn/a.png' }
                : null,
        )
        const res = await get()
        expect(res.body.week.requesters).toEqual([
            {
                userId: '333333333333333333',
                name: 'Luk',
                avatarUrl: 'https://cdn/a.png',
                plays: 9,
            },
            {
                userId: '444444444444444444',
                name: null,
                avatarUrl: null,
                plays: 2,
            },
        ])
        const where = (
            mockGroupBy.mock.calls.find(
                (c: any[]) => c[0].by[0] === 'playedBy',
            )![0] as { where: { isAutoplay: boolean } }
        ).where
        expect(where.isAutoplay).toBe(false)
    })

    test('has no next post when the recap is off', async () => {
        mockFindUnique.mockResolvedValue(null)
        const res = await get()
        expect(res.status).toBe(200)
        expect(res.body.channelId).toBeNull()
        expect(res.body.nextPostAt).toBeNull()
        expect(res.body.stayConnected).toBe(false)
    })

    test('needs music access', async () => {
        jest.mocked(guildAccessService.hasAccess).mockImplementation(
            ((_ctx: unknown, module: string) => module !== 'music') as never,
        )
        const res = await get()
        expect(res.status).toBe(403)
        expect(mockGetWeeklyRecap).not.toHaveBeenCalled()
    })
})
