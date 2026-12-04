import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import cookieParser from 'cookie-parser'
import { setupAchievementRoutes } from '../../../src/routes/achievements'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { sessionService } from '../../../src/services/SessionService'
import { MOCK_SESSION_DATA } from '../../fixtures/mock-data'
import type { AsyncMockFn } from '../../fixtures/mock-types'

jest.mock('../../../src/services/SessionService', () => ({
    sessionService: {
        getSession: jest.fn(),
        setSession: jest.fn(),
        deleteSession: jest.fn(),
    },
}))

const mockGetAchievements = jest.fn<AsyncMockFn>()

jest.mock('@lucky/shared/services/achievements/index', () => {
    const actual = jest.requireActual(
        '@lucky/shared/services/achievements/achievementText',
    ) as Record<string, unknown>
    return {
        achievementText: actual.achievementText,
        getAchievements: (...args: unknown[]) => mockGetAchievements(...args),
    }
})
jest.mock('@lucky/shared/services', () => ({
    redisClient: {
        isHealthy: jest.fn(() => true),
        get: jest.fn(),
        set: jest.fn(),
        setex: jest.fn(),
        del: jest.fn(),
        ping: jest.fn(() => Promise.resolve('PONG')),
    },
    featureToggleService: {
        isEnabledGlobal: jest.fn(() => true),
        isEnabledForGuild: jest.fn(() => true),
    },
}))

const SESSION_COOKIE = ['sessionId=valid_session_id']
const USER_ID = MOCK_SESSION_DATA.user.id
const EARNED = new Date('2026-12-01T10:00:00.000Z')

describe('GET /api/me/achievements', () => {
    let app: express.Express

    beforeEach(() => {
        app = express()
        app.use(cookieParser())
        setupSessionMiddleware(app)
        setupAchievementRoutes(app)
        app.use(errorHandler)
        jest.clearAllMocks()
        const session = sessionService as jest.Mocked<typeof sessionService>
        session.getSession.mockResolvedValue(MOCK_SESSION_DATA as never)
        mockGetAchievements.mockResolvedValue([
            {
                key: 'streak_7',
                earned: true,
                earnedAt: EARNED,
                progress: 7,
                goal: 7,
            },
            {
                key: 'discoverer',
                earned: false,
                earnedAt: null,
                progress: 0,
                goal: 1,
            },
        ])
    })

    test('requires a session', async () => {
        const session = sessionService as jest.Mocked<typeof sessionService>
        session.getSession.mockResolvedValue(null as never)

        const res = await request(app).get('/api/me/achievements')

        expect(res.status).toBe(401)
        expect(mockGetAchievements).not.toHaveBeenCalled()
    })

    test('returns only earned badges, named in the asked language', async () => {
        const res = await request(app)
            .get('/api/me/achievements?lang=es')
            .set('Cookie', SESSION_COOKIE)

        expect(res.status).toBe(200)
        expect(res.headers['cache-control']).toBe('private, no-store')
        expect(mockGetAchievements).toHaveBeenCalledWith(USER_ID)
        expect(res.body.heading).toBe('Logros')
        expect(res.body.achievements).toEqual([
            {
                key: 'streak_7',
                emoji: '🔥',
                name: 'Siete días seguidos',
                description: 'Pidió música 7 días seguidos.',
                earnedAt: EARNED.toISOString(),
            },
        ])
    })

    test('answers 500 when the read fails', async () => {
        mockGetAchievements.mockRejectedValue(new Error('db'))

        const res = await request(app)
            .get('/api/me/achievements')
            .set('Cookie', SESSION_COOKIE)

        expect(res.status).toBe(500)
    })
})
