import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { setupAuthRoutes } from '../../../src/routes/auth'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { sessionService } from '../../../src/services/SessionService'
import { discordOAuthService } from '../../../src/services/DiscordOAuthService'
import {
    MOCK_DISCORD_USER,
    MOCK_TOKEN_RESPONSE,
    MOCK_AUTH_CODE,
} from '../../fixtures/mock-data'

jest.mock('../../../src/services/SessionService', () => ({
    sessionService: {
        getSession: jest.fn(),
        setSession: jest.fn(),
        deleteSession: jest.fn(),
    },
}))

jest.mock('../../../src/services/DiscordOAuthService', () => ({
    discordOAuthService: {
        exchangeCodeForToken: jest.fn(),
        getUserInfo: jest.fn(),
    },
}))

// These tests need a session that survives between requests, which the
// express-session mock in tests/setup.ts must provide (keyed by session id).
describe('Session persistence across requests (express-session mock)', () => {
    let app: express.Express

    beforeEach(() => {
        jest.clearAllMocks()
        app = express()
        setupSessionMiddleware(app)
        app.get('/set', (req, res) => {
            req.session.userId = String(req.query.value)
            req.session.save(() => res.json({ ok: true }))
        })
        app.get('/get', (req, res) => {
            res.json({ userId: req.session.userId ?? null })
        })
        setupAuthRoutes(app)
        app.use(errorHandler)
    })

    test('restores a value saved in one request on the next, same cookie', async () => {
        const agent = request.agent(app)
        await agent.get('/set').query({ value: 'abc' }).expect(200)

        const response = await agent.get('/get').expect(200)

        expect(response.body).toEqual({ userId: 'abc' })
    })

    test('keeps sessions of different cookies apart', async () => {
        const first = request.agent(app)
        const second = request.agent(app)
        await first.get('/set').query({ value: 'one' }).expect(200)
        await second.get('/set').query({ value: 'two' }).expect(200)

        expect((await first.get('/get')).body).toEqual({ userId: 'one' })
        expect((await second.get('/get')).body).toEqual({ userId: 'two' })
        expect((await request(app).get('/get')).body).toEqual({ userId: null })
    })

    test('replayed OAuth callback after a completed login is idempotent (LUCKY-7E)', async () => {
        jest.mocked(discordOAuthService.exchangeCodeForToken).mockResolvedValue(
            MOCK_TOKEN_RESPONSE,
        )
        jest.mocked(discordOAuthService.getUserInfo).mockResolvedValue(
            MOCK_DISCORD_USER,
        )
        jest.mocked(sessionService.setSession).mockResolvedValue(undefined)

        const agent = request.agent(app)
        const init = await agent.get('/api/auth/discord').expect(302)
        const state = new URL(init.headers.location).searchParams.get('state')
        expect(state).toBeTruthy()

        const first = await agent
            .get('/api/auth/callback')
            .query({ code: MOCK_AUTH_CODE, state })
            .expect(302)
        expect(first.headers.location).toContain('authenticated=true')

        // The user reloads or goes back to the callback, new cookie in hand.
        const replay = await agent
            .get('/api/auth/callback')
            .query({ code: MOCK_AUTH_CODE, state })
            .expect(302)

        expect(replay.headers.location).toContain('authenticated=true')
        expect(replay.headers.location).not.toContain('invalid_state')
        expect(discordOAuthService.exchangeCodeForToken).toHaveBeenCalledTimes(
            1,
        )
    })

    test('a replay carrying the pre-login cookie restarts the login, once (LUCKY-7E)', async () => {
        jest.mocked(discordOAuthService.exchangeCodeForToken).mockResolvedValue(
            MOCK_TOKEN_RESPONSE,
        )
        jest.mocked(discordOAuthService.getUserInfo).mockResolvedValue(
            MOCK_DISCORD_USER,
        )
        jest.mocked(sessionService.setSession).mockResolvedValue(undefined)

        const init = await request(app).get('/api/auth/discord').expect(302)
        const preLoginCookie = init.headers['set-cookie'][0].split(';')[0]
        const state = new URL(init.headers.location).searchParams.get('state')

        await request(app)
            .get('/api/auth/callback')
            .set('Cookie', preLoginCookie)
            .query({ code: MOCK_AUTH_CODE, state })
            .expect(302)

        // The browser dropped the first response (nginx 499), so it never got
        // the new cookie and retries with the old one.
        const replay = await request(app)
            .get('/api/auth/callback')
            .set('Cookie', preLoginCookie)
            .query({ code: MOCK_AUTH_CODE, state })
            .expect(302)
        expect(replay.headers.location).toBe('/api/auth/discord?restarted=1')
        expect(discordOAuthService.exchangeCodeForToken).toHaveBeenCalledTimes(
            1,
        )

        const restart = await request(app)
            .get(replay.headers.location)
            .expect(302)
        const newState = new URL(restart.headers.location).searchParams.get(
            'state',
        )
        expect(newState).not.toBe(state)

        // The new login works with its own cookie.
        const done = await request(app)
            .get('/api/auth/callback')
            .set('Cookie', restart.headers['set-cookie'][0].split(';')[0])
            .query({ code: MOCK_AUTH_CODE, state: newState })
            .expect(302)
        expect(done.headers.location).toContain('authenticated=true')

        // Losing the state again shows the error instead of looping.
        const lostAgain = await request(app)
            .get('/api/auth/callback')
            .query({ code: MOCK_AUTH_CODE, state: newState })
            .expect(302)
        expect(lostAgain.headers.location).toContain('invalid_state')
    })
})
