import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { setupRecapRoutes } from '../../../src/routes/recap'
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
jest.mock('@lucky/shared/services', () => ({
    getWeeklyRecap: (...args: any[]) => mockGetWeeklyRecap(...args),
}))

const mockFindUnique = jest.fn<AsyncMockFn>()
jest.mock('@lucky/shared/utils', () => ({
    ...(jest.requireActual('@lucky/shared/utils') as object),
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    errorLog: jest.fn(),
    getPrismaClient: () => ({
        guildSettings: { findUnique: (...a: any[]) => mockFindUnique(...a) },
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

describe('Recap routes', () => {
    let app: express.Express

    beforeEach(() => {
        jest.clearAllMocks()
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
        })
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
