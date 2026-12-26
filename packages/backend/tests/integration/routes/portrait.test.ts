import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { setupMiddleware } from '../../../src/middleware'
import {
    resetPortraitRouteCache,
    setupPortraitRoutes,
} from '../../../src/routes/portrait'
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

const mockUnlockedUntil = jest.fn<AsyncMockFn>()
const mockRender = jest.fn<AsyncMockFn>()

jest.mock('@lucky/shared/services/render/portraitAccess', () => ({
    portraitUnlockedUntil: (...args: unknown[]) => mockUnlockedUntil(...args),
}))
jest.mock('@lucky/shared/services/render/portraitCard', () => ({
    MIN_PORTRAIT_PLAYS: 5,
    renderPortrait: (...args: unknown[]) => mockRender(...args),
}))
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
const UNTIL = new Date('2026-12-04T08:00:00.000Z')
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

describe('GET /api/me/portrait', () => {
    let app: express.Express

    beforeEach(() => {
        app = express()
        setupMiddleware(app)
        setupPortraitRoutes(app)
        app.use(errorHandler)
        jest.clearAllMocks()
        resetPortraitRouteCache()
        const session = sessionService as jest.Mocked<typeof sessionService>
        session.getSession.mockResolvedValue(MOCK_SESSION_DATA as never)
        mockUnlockedUntil.mockResolvedValue(UNTIL)
        mockRender.mockResolvedValue({ ok: true, jpeg: JPEG, plays: 20 })
    })

    test('rejects an untrusted origin before looking up the portrait', async () => {
        const res = await request(app)
            .get('/api/me/portrait')
            .set('Cookie', SESSION_COOKIE)
            .set('Origin', 'https://untrusted.example')

        expect(res.status).toBe(403)
        expect(sessionService.getSession).not.toHaveBeenCalled()
        expect(mockRender).not.toHaveBeenCalled()
    })

    test('requires a session', async () => {
        const session = sessionService as jest.Mocked<typeof sessionService>
        session.getSession.mockResolvedValue(null as never)

        const res = await request(app).get('/api/me/portrait')

        expect(res.status).toBe(401)
        expect(mockRender).not.toHaveBeenCalled()
    })

    test('answers 403 with the vote link without a recent vote', async () => {
        mockUnlockedUntil.mockResolvedValue(null)

        const res = await request(app)
            .get('/api/me/portrait')
            .set('Cookie', SESSION_COOKIE)

        expect(res.status).toBe(403)
        expect(res.body.error).toBe('locked')
        expect(res.body.voteUrl).toContain('top.gg')
        expect(mockRender).not.toHaveBeenCalled()
    })

    test('returns the card as a private JPEG in the asked language', async () => {
        const res = await request(app)
            .get('/api/me/portrait?lang=es')
            .set('Cookie', SESSION_COOKIE)

        expect(res.status).toBe(200)
        expect(res.headers['content-type']).toContain('image/jpeg')
        expect(res.headers['cache-control']).toBe('private, no-store')
        expect(res.headers['x-portrait-unlocked-until']).toBe(
            UNTIL.toISOString(),
        )
        expect(Buffer.from(res.body)).toEqual(JPEG)
        expect(mockRender).toHaveBeenCalledWith(
            USER_ID,
            expect.any(String),
            'panel',
            'es',
            { renderEnabled: true },
        )
    })

    test('reuses a recent card instead of rendering again', async () => {
        await request(app).get('/api/me/portrait').set('Cookie', SESSION_COOKIE)
        await request(app).get('/api/me/portrait').set('Cookie', SESSION_COOKIE)

        expect(mockRender).toHaveBeenCalledTimes(1)
    })

    test('says how many requests are missing', async () => {
        mockRender.mockResolvedValue({
            ok: false,
            reason: 'not_enough',
            plays: 2,
        })

        const res = await request(app)
            .get('/api/me/portrait')
            .set('Cookie', SESSION_COOKIE)

        expect(res.status).toBe(409)
        expect(res.body).toEqual({ error: 'not_enough', plays: 2, min: 5 })
    })

    test('answers 503 when the renderer is unavailable', async () => {
        mockRender.mockResolvedValue({
            ok: false,
            reason: 'unavailable',
            plays: 9,
        })

        const res = await request(app)
            .get('/api/me/portrait')
            .set('Cookie', SESSION_COOKIE)

        expect(res.status).toBe(503)
    })
})
