import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request, { type Agent } from 'supertest'
import express from 'express'
import { setupAuthRoutes } from '../../../src/routes/auth'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { sessionService } from '../../../src/services/SessionService'
import { discordOAuthService } from '../../../src/services/DiscordOAuthService'
import { debugLog } from '@lucky/shared/utils'
import { resetAdminRoleCacheForTests } from '../../../src/middleware/requireAdmin'
import {
    MOCK_SESSION_DATA,
    MOCK_TOKEN_RESPONSE,
    MOCK_DISCORD_USER,
    MOCK_AUTH_CODE,
    MOCK_OAUTH_STATE,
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

describe('Auth Routes Integration', () => {
    let app: express.Express

    const getDiscordOAuthMock = () =>
        discordOAuthService as jest.Mocked<typeof discordOAuthService>

    const getSessionServiceMock = () =>
        sessionService as jest.Mocked<typeof sessionService>

    function mockSuccessfulOAuthFlow(): void {
        const mockDiscordOAuth = getDiscordOAuthMock()
        const mockSessionService = getSessionServiceMock()

        mockDiscordOAuth.exchangeCodeForToken.mockResolvedValue(
            MOCK_TOKEN_RESPONSE,
        )
        mockDiscordOAuth.getUserInfo.mockResolvedValue(MOCK_DISCORD_USER)
        mockSessionService.setSession.mockResolvedValue(undefined)
    }

    beforeEach(() => {
        app = express()
        setupSessionMiddleware(app)
        setupAuthRoutes(app)
        app.use(errorHandler)
        jest.clearAllMocks()
    })

    describe('GET /api/auth/discord', () => {
        test('should redirect to Discord OAuth with state parameter', async () => {
            const response = await request(app)
                .get('/api/auth/discord')
                .expect(302)

            const location = response.headers.location
            expect(location).toContain('discord.com/api/oauth2/authorize')

            const url = new URL(location)
            expect(url.searchParams.get('client_id')).toBe('test-client-id')
            expect(url.searchParams.get('response_type')).toBe('code')
            expect(url.searchParams.get('scope')).toBe('identify guilds')
            expect(url.searchParams.get('redirect_uri')).toBe(
                'http://localhost:3000/api/auth/callback',
            )

            const state = url.searchParams.get('state')
            expect(state).toBeDefined()
            expect(state).toMatch(/^[a-f0-9]{64}$/)
        })

        test('should derive redirect uri from forwarded host when env is unset', async () => {
            const originalRedirectUri = process.env.WEBAPP_REDIRECT_URI
            delete process.env.WEBAPP_REDIRECT_URI

            try {
                const response = await request(app)
                    .get('/api/auth/discord')
                    .set('x-forwarded-proto', 'https')
                    .set('x-forwarded-host', 'lucky.lucassantana.tech')
                    .expect(302)

                expect(response.headers.location).toContain(
                    encodeURIComponent(
                        'https://lucky.lucassantana.tech/api/auth/callback',
                    ),
                )
            } finally {
                if (originalRedirectUri) {
                    process.env.WEBAPP_REDIRECT_URI = originalRedirectUri
                }
            }
        })

        test('should derive callback from forwarded host in production when env is unset', async () => {
            const originalRedirectUri = process.env.WEBAPP_REDIRECT_URI
            const originalNodeEnv = process.env.NODE_ENV
            delete process.env.WEBAPP_REDIRECT_URI
            process.env.NODE_ENV = 'production'

            try {
                const response = await request(app)
                    .get('/api/auth/discord')
                    .set('x-forwarded-proto', 'https')
                    .set('x-forwarded-host', 'lucky.lucassantana.tech')
                    .expect(302)

                expect(response.headers.location).toContain(
                    encodeURIComponent(
                        'https://lucky.lucassantana.tech/api/auth/callback',
                    ),
                )
            } finally {
                if (originalRedirectUri) {
                    process.env.WEBAPP_REDIRECT_URI = originalRedirectUri
                }
                process.env.NODE_ENV = originalNodeEnv
            }
        })

        test('should emit secure session cookie for https forwarded requests', async () => {
            const originalNodeEnv = process.env.NODE_ENV
            process.env.NODE_ENV = 'production'

            try {
                const localApp = express()
                setupSessionMiddleware(localApp)
                setupAuthRoutes(localApp)
                localApp.use(errorHandler)

                const response = await request(localApp)
                    .get('/api/auth/discord')
                    .set('x-forwarded-proto', 'https')
                    .set('x-forwarded-host', 'lucky.lucassantana.tech')
                    .expect(302)

                const cookies = response.headers['set-cookie'] as unknown as
                    string[] | undefined

                expect(cookies).toBeDefined()
                expect(
                    cookies?.some(
                        (cookie) =>
                            cookie.includes('sessionId=') &&
                            cookie.includes('Secure') &&
                            cookie.includes('SameSite=None'),
                    ),
                ).toBe(true)
            } finally {
                process.env.NODE_ENV = originalNodeEnv
            }
        })

        test('should not emit secure session cookie for http forwarded requests', async () => {
            const originalNodeEnv = process.env.NODE_ENV
            process.env.NODE_ENV = 'production'

            try {
                const localApp = express()
                setupSessionMiddleware(localApp)
                setupAuthRoutes(localApp)
                localApp.use(errorHandler)

                const response = await request(localApp)
                    .get('/api/auth/discord')
                    .set('x-forwarded-proto', 'http')
                    .set('x-forwarded-host', 'lucky.lucassantana.tech')
                    .expect(302)

                expect(response.headers['set-cookie']).toBeUndefined()
            } finally {
                process.env.NODE_ENV = originalNodeEnv
            }
        })

        test('should return 500 when CLIENT_ID is missing', async () => {
            const originalClientId = process.env.CLIENT_ID
            delete process.env.CLIENT_ID

            const response = await request(app)
                .get('/api/auth/discord')
                .expect(302)

            expect(response.headers.location).toContain(
                'error=auth_failed&message=client_id_not_configured',
            )

            if (originalClientId) {
                process.env.CLIENT_ID = originalClientId
            }
        })

        test('redirects to error page when session.save() fails instead of proceeding to Discord (#2867)', async () => {
            // Simulate a session store write failure (e.g. transient Postgres
            // outage). Before this fix the server redirected to Discord anyway,
            // leaving the callback with no state in session (LUCKY-7E).
            const brokenSaveApp = express()
            setupSessionMiddleware(brokenSaveApp)
            // Monkey-patch save to simulate a transient store failure.
            brokenSaveApp.use((req, _res, next) => {
                const orig = req.session.save.bind(req.session)
                req.session.save = ((cb?: (err?: unknown) => void) => {
                    if (cb) cb(new Error('simulated store failure'))
                    return orig
                }) as unknown as typeof req.session.save
                next()
            })
            setupAuthRoutes(brokenSaveApp)

            const response = await request(brokenSaveApp)
                .get('/api/auth/discord')
                .expect(302)

            expect(response.headers.location).toContain('error=auth_failed')
            expect(response.headers.location).toContain('session_error')
            expect(response.headers.location).not.toContain('discord.com')
        })

        test('should keep configured callback and secure cookie in production', async () => {
            const originalNodeEnv = process.env.NODE_ENV
            const originalRedirectUri = process.env.WEBAPP_REDIRECT_URI
            const originalBackendUrl = process.env.WEBAPP_BACKEND_URL

            process.env.NODE_ENV = 'production'
            process.env.WEBAPP_REDIRECT_URI =
                'https://lucky.lucassantana.tech/api/auth/callback'
            process.env.WEBAPP_BACKEND_URL =
                'https://lucky-api.lucassantana.tech'

            const productionApp = express()
            productionApp.set('trust proxy', 1)
            setupSessionMiddleware(productionApp)
            setupAuthRoutes(productionApp)
            productionApp.use(errorHandler)

            const response = await request(productionApp)
                .get('/api/auth/discord')
                .set('x-forwarded-proto', 'https')
                .expect(302)

            expect(response.headers.location).toContain(
                encodeURIComponent(
                    'https://lucky.lucassantana.tech/api/auth/callback',
                ),
            )

            const cookies = (response.headers['set-cookie'] ??
                []) as unknown as string[]
            expect(cookies.join(';')).toContain('Secure')
            expect(cookies.join(';')).toContain('HttpOnly')
            expect(cookies.join(';')).toContain('SameSite=None')

            process.env.NODE_ENV = originalNodeEnv
            if (originalRedirectUri) {
                process.env.WEBAPP_REDIRECT_URI = originalRedirectUri
            } else {
                delete process.env.WEBAPP_REDIRECT_URI
            }
            if (originalBackendUrl) {
                process.env.WEBAPP_BACKEND_URL = originalBackendUrl
            } else {
                delete process.env.WEBAPP_BACKEND_URL
            }
        })
    })

    describe('GET /api/auth/callback', () => {
        test('should reject callback without state parameter', async () => {
            mockSuccessfulOAuthFlow()

            const response = await request(app)
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE })
                .expect(302)

            expect(response.headers.location).toContain('invalid_state')
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).not.toHaveBeenCalled()
        })

        test('should reject callback with mismatched state', async () => {
            mockSuccessfulOAuthFlow()

            const agent = request.agent(app)

            await agent.get('/api/auth/discord').expect(302)

            const response = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: 'wrong_state' })
                .expect(302)

            expect(response.headers.location).toContain('invalid_state')
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).not.toHaveBeenCalled()
        })

        test('should resolve callback redirect uri from forwarded host when env is unset', async () => {
            const originalRedirectUri = process.env.WEBAPP_REDIRECT_URI
            delete process.env.WEBAPP_REDIRECT_URI

            mockSuccessfulOAuthFlow()

            const discordApp = express()
            setupSessionMiddleware(discordApp)

            discordApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                next()
            })

            setupAuthRoutes(discordApp)
            discordApp.use(errorHandler)

            const agent = request.agent(discordApp)

            await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .set('x-forwarded-proto', 'https')
                .set('x-forwarded-host', 'lucky.lucassantana.tech')
                .expect(302)

            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).toHaveBeenCalledWith(
                MOCK_AUTH_CODE,
                'https://lucky.lucassantana.tech/api/auth/callback',
            )

            if (originalRedirectUri) {
                process.env.WEBAPP_REDIRECT_URI = originalRedirectUri
            }
        })

        test('does not log any part of the authorization code', async () => {
            const routePath = '/api/auth/callback'
            mockSuccessfulOAuthFlow()

            const discordApp = express()
            setupSessionMiddleware(discordApp)
            discordApp.use((req, _res, next) => {
                if (req.path !== routePath) {
                    next()
                    return
                }
                req.session.oauthState = MOCK_OAUTH_STATE
                req.session.save((err) => next(err))
            })
            setupAuthRoutes(discordApp)
            discordApp.use(errorHandler)

            await request
                .agent(discordApp)
                .get(routePath)
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            const logged = JSON.stringify(jest.mocked(debugLog).mock.calls)
            expect(logged).toContain('Discord OAuth callback received')
            expect(logged).not.toContain(MOCK_AUTH_CODE.substring(0, 10))
        })

        test('should handle successful OAuth callback with valid state', async () => {
            const routePath = '/api/auth/callback'
            mockSuccessfulOAuthFlow()

            const discordApp = express()
            setupSessionMiddleware(discordApp)

            discordApp.use((req, _res, next) => {
                if (req.path === routePath) {
                    req.session.oauthState = MOCK_OAUTH_STATE
                    req.session.save((err) => {
                        if (err) next(err)
                        else next()
                    })
                } else {
                    next()
                }
            })

            setupAuthRoutes(discordApp)
            discordApp.use(errorHandler)

            const agent = request.agent(discordApp)

            const response = await agent
                .get(routePath)
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain('authenticated=true')
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).toHaveBeenCalledWith(
                MOCK_AUTH_CODE,
                expect.stringContaining('/api/auth/callback'),
            )
            expect(getDiscordOAuthMock().getUserInfo).toHaveBeenCalledWith(
                MOCK_TOKEN_RESPONSE.access_token,
            )
            expect(getSessionServiceMock().setSession).toHaveBeenCalled()
        })

        test('starts a new session id after a successful login', async () => {
            mockSuccessfulOAuthFlow()

            // The global express-session mock has no store, so this test
            // uses the real module to see what a browser cookie points at.
            const realSession =
                jest.requireActual<typeof import('express-session')>(
                    'express-session',
                )
            const discordApp = express()
            discordApp.use(
                realSession({
                    secret: 'test-secret',
                    name: 'sessionId',
                    resave: false,
                    saveUninitialized: false,
                    store: new realSession.MemoryStore(),
                }),
            )

            const seenIds = new Map<string, string>()
            discordApp.use((req, _res, next) => {
                seenIds.set(req.path, req.sessionID)
                next()
            })

            setupAuthRoutes(discordApp)
            discordApp.get('/probe', (req, res) => {
                res.json({
                    id: req.sessionID,
                    authenticated: req.session.authenticated === true,
                })
            })
            discordApp.use(errorHandler)

            const agent = request.agent(discordApp)

            const start = await agent.get('/api/auth/discord').expect(302)
            const state = new URL(start.headers.location).searchParams.get(
                'state',
            )
            const preLoginId = seenIds.get('/api/auth/discord')
            const preLoginCookie = String(start.headers['set-cookie'])
                .split(';')[0]
                .trim()

            const callback = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state })
                .expect(302)

            expect(callback.headers.location).toContain('authenticated=true')
            expect(seenIds.get('/api/auth/callback')).toBe(preLoginId)

            const storedId =
                getSessionServiceMock().setSession.mock.calls[0]?.[0]
            expect(storedId).toBeDefined()
            expect(storedId).not.toBe(preLoginId)

            const probe = await agent.get('/probe').expect(200)
            expect(probe.body).toEqual({ id: storedId, authenticated: true })

            const planted = await request(discordApp)
                .get('/probe')
                .set('Cookie', preLoginCookie)
                .expect(200)
            expect(planted.body.authenticated).toBe(false)

            const replay = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state })
                .expect(302)
            expect(replay.headers.location).toContain('authenticated=true')

            const plantedReplay = await request(discordApp)
                .get('/api/auth/callback')
                .set('Cookie', preLoginCookie)
                .query({ code: MOCK_AUTH_CODE, state })
                .expect(302)
            expect(plantedReplay.headers.location).toBe(
                '/api/auth/discord?restarted=1',
            )
            expect(getSessionServiceMock().setSession).toHaveBeenCalledTimes(1)
        })

        test('redirects with authentication_error when the session id cannot be regenerated', async () => {
            mockSuccessfulOAuthFlow()

            const discordApp = express()
            setupSessionMiddleware(discordApp)

            discordApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                req.session.regenerate = (cb) => {
                    cb(new Error('store unavailable'))
                    return req.session
                }
                next()
            })

            setupAuthRoutes(discordApp)
            discordApp.use(errorHandler)

            const response = await request(discordApp)
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain(
                'error=auth_failed&message=authentication_error',
            )
            expect(getSessionServiceMock().setSession).not.toHaveBeenCalled()
        })

        test('should return 400 when code is missing', async () => {
            const discordApp = express()
            setupSessionMiddleware(discordApp)

            discordApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                next()
            })

            setupAuthRoutes(discordApp)
            discordApp.use(errorHandler)

            const agent = request.agent(discordApp)

            const response = await agent
                .get('/api/auth/callback')
                .query({ state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain('error=missing_code')
        })

        test('should return 500 when token exchange fails', async () => {
            getDiscordOAuthMock().exchangeCodeForToken.mockRejectedValue(
                new Error('Token exchange failed'),
            )

            const discordApp = express()
            setupSessionMiddleware(discordApp)

            discordApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                next()
            })

            setupAuthRoutes(discordApp)
            discordApp.use(errorHandler)

            const agent = request.agent(discordApp)

            const response = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain(
                'error=auth_failed&message=authentication_error',
            )
        })

        test('should restart the login when the browser sends no session', async () => {
            mockSuccessfulOAuthFlow()

            const discordApp = express()
            setupSessionMiddleware(discordApp)
            setupAuthRoutes(discordApp)
            discordApp.use(errorHandler)

            const response = await request(discordApp)
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toBe(
                '/api/auth/discord?restarted=1',
            )
            expect(getSessionServiceMock().setSession).not.toHaveBeenCalled()
        })

        test('should clean up state after successful validation', async () => {
            mockSuccessfulOAuthFlow()

            const discordApp = express()
            setupSessionMiddleware(discordApp)

            let stateSet = true
            discordApp.use((req, _res, next) => {
                if (stateSet) {
                    req.session.oauthState = MOCK_OAUTH_STATE
                    stateSet = false
                }
                next()
            })

            setupAuthRoutes(discordApp)
            discordApp.use(errorHandler)

            const agent = request.agent(discordApp)

            await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            const secondAttempt = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            // The state was consumed and the login regenerated the session, so
            // the retry (new cookie, authenticated session) is a replay: it is
            // sent on to the dashboard and the code is never exchanged twice.
            expect(secondAttempt.headers.location).toContain(
                'authenticated=true',
            )
            expect(secondAttempt.headers.location).not.toContain(
                'invalid_state',
            )
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).toHaveBeenCalledTimes(1)
        })
    })

    describe('POST /api/auth/logout', () => {
        test('should logout successfully', async () => {
            const mockSessionService = getSessionServiceMock()
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)
            mockSessionService.deleteSession.mockResolvedValue(undefined)

            const response = await request(app)
                .post('/api/auth/logout')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual({ success: true })
            expect(mockSessionService.deleteSession).toHaveBeenCalled()
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = getSessionServiceMock()
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .post('/api/auth/logout')
                .expect(401)

            expect(response.body).toEqual({
                error: 'Not authenticated',
            })
        })

        test('no longer logs out on GET, so an <img> on another site cannot end the session', async () => {
            const mockSessionService = getSessionServiceMock()
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            await request(app)
                .get('/api/auth/logout')
                .set('Cookie', ['sessionId=valid_session_id'])

            expect(mockSessionService.deleteSession).not.toHaveBeenCalled()
        })
    })

    describe('GET /api/auth/status', () => {
        test('should return authenticated status when session exists', async () => {
            const mockSessionService = getSessionServiceMock()
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const response = await request(app)
                .get('/api/auth/status')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual({
                authenticated: true,
                user: {
                    id: MOCK_SESSION_DATA.user.id,
                    username: MOCK_SESSION_DATA.user.username,
                    discriminator: MOCK_SESSION_DATA.user.discriminator,
                    avatar: MOCK_SESSION_DATA.user.avatar,
                    isDeveloper: false,
                    adminRole: null,
                },
            })
        })

        test('should flag authenticated developer users', async () => {
            const mockSessionService = getSessionServiceMock()
            mockSessionService.getSession.mockResolvedValue({
                ...MOCK_SESSION_DATA,
                user: {
                    ...MOCK_SESSION_DATA.user,
                    id: '123456789',
                },
            })

            const response = await request(app)
                .get('/api/auth/status')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toMatchObject({
                authenticated: true,
                user: {
                    id: '123456789',
                    isDeveloper: true,
                    adminRole: 'developer',
                },
            })
        })

        test('should report the maintainer role from the support server', async () => {
            process.env.DISCORD_TOKEN = 'test-bot-token'
            resetAdminRoleCacheForTests()
            const fetchMock = jest
                .spyOn(globalThis, 'fetch')
                .mockImplementation((async (url: unknown) => {
                    const target = String(url)
                    if (target.endsWith('/roles')) {
                        return new Response(
                            JSON.stringify([
                                {
                                    id: '555555555555555555',
                                    name: 'Maintainer',
                                },
                            ]),
                            { status: 200 },
                        )
                    }
                    return new Response(
                        JSON.stringify({ roles: ['555555555555555555'] }),
                        { status: 200 },
                    )
                }) as typeof fetch)
            try {
                getSessionServiceMock().getSession.mockResolvedValue(
                    MOCK_SESSION_DATA,
                )
                const response = await request(app)
                    .get('/api/auth/status')
                    .set('Cookie', ['sessionId=valid_session_id'])
                    .expect(200)
                expect(response.body.user).toMatchObject({
                    isDeveloper: false,
                    adminRole: 'maintainer',
                })
            } finally {
                fetchMock.mockRestore()
                delete process.env.DISCORD_TOKEN
                resetAdminRoleCacheForTests()
            }
        })

        test('should return unauthenticated when session does not exist', async () => {
            const mockSessionService = getSessionServiceMock()
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .get('/api/auth/status')
                .expect(200)

            expect(response.body).toEqual({ authenticated: false })
        })

        test('should return unauthenticated when session ID is missing', async () => {
            const response = await request(app)
                .get('/api/auth/status')
                .expect(200)

            expect(response.body).toEqual({ authenticated: false })
        })

        test('should return unauthenticated on error', async () => {
            const mockSessionService = getSessionServiceMock()
            mockSessionService.getSession.mockRejectedValue(
                new Error('Service error'),
            )

            const response = await request(app)
                .get('/api/auth/status')
                .set('Cookie', ['sessionId=error_session_id'])
                .expect(200)

            expect(response.body).toEqual({ authenticated: false })
        })
    })

    describe('GET /api/auth/user', () => {
        test('should return user data when authenticated', async () => {
            const mockSessionService = getSessionServiceMock()
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const response = await request(app)
                .get('/api/auth/user')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual({
                id: MOCK_SESSION_DATA.user.id,
                username: MOCK_SESSION_DATA.user.username,
                discriminator: MOCK_SESSION_DATA.user.discriminator,
                avatar: MOCK_SESSION_DATA.user.avatar,
            })
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = getSessionServiceMock()
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .get('/api/auth/user')
                .expect(401)

            expect(response.body).toEqual({
                error: 'Not authenticated',
            })
        })
    })
})
