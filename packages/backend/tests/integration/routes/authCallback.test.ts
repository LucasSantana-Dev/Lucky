import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { handleOAuthCallback } from '../../../src/routes/authCallback'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { sessionService } from '../../../src/services/SessionService'
import { discordOAuthService } from '../../../src/services/DiscordOAuthService'
import { errorLog, telemetryLog, warnLog } from '@lucky/shared/utils'
import {
    MOCK_DISCORD_USER,
    MOCK_TOKEN_RESPONSE,
    MOCK_AUTH_CODE,
    MOCK_OAUTH_STATE,
} from '../../fixtures/mock-data'

jest.mock('../../../src/services/SessionService', () => ({
    sessionService: {
        setSession: jest.fn(),
    },
}))

jest.mock('../../../src/services/DiscordOAuthService', () => ({
    discordOAuthService: {
        exchangeCodeForToken: jest.fn(),
        getUserInfo: jest.fn(),
    },
}))

// `@lucky/shared/utils` is mocked globally in tests/setup.ts (incl.
// `telemetryLog: jest.fn()`) — reuse that mock instead of overriding it here.
const telemetryLogMock = jest.mocked(telemetryLog)

describe('OAuth Callback (handleOAuthCallback)', () => {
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

        app.get('/api/auth/callback', handleOAuthCallback)

        app.use(errorHandler)
        jest.clearAllMocks()
    })

    describe('Activation telemetry (#2471)', () => {
        test('logs dashboard_login with no fields on a successful callback', async () => {
            mockSuccessfulOAuthFlow()

            const testApp = express()
            setupSessionMiddleware(testApp)

            testApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                req.session.save((err) => {
                    if (err) next(err)
                    else next()
                })
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(telemetryLogMock).toHaveBeenCalledTimes(1)
            expect(telemetryLogMock).toHaveBeenCalledWith('dashboard_login')
            // Never the raw Discord user id, in any argument.
            const loggedArgs = telemetryLogMock.mock.calls.flat()
            expect(JSON.stringify(loggedArgs)).not.toContain(
                MOCK_DISCORD_USER.id,
            )
        })

        test('does not log dashboard_login when OAuth state validation fails', async () => {
            mockSuccessfulOAuthFlow()

            const response = await request(app)
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE })
                .expect(302)

            // Prove *why* telemetryLog wasn't called: state validation
            // short-circuited before the code ever reached the token
            // exchange, not some unrelated silent failure.
            expect(response.headers.location).toContain('invalid_state')
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).not.toHaveBeenCalled()
            expect(telemetryLogMock).not.toHaveBeenCalled()
        })

        test('does not log dashboard_login when the token exchange fails', async () => {
            getDiscordOAuthMock().exchangeCodeForToken.mockRejectedValue(
                new Error('Token exchange failed'),
            )

            const testApp = express()
            setupSessionMiddleware(testApp)

            testApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                next()
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            const response = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            // Prove the token exchange was actually attempted (and failed)
            // rather than the request never reaching that point.
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).toHaveBeenCalled()
            expect(response.headers.location).toContain('error=auth_failed')
            expect(telemetryLogMock).not.toHaveBeenCalled()
        })
    })

    describe('State validation', () => {
        test('should reject callback without state parameter', async () => {
            mockSuccessfulOAuthFlow()

            const response = await request(app)
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE })
                .expect(302)

            expect(response.headers.location).toContain('invalid_state')
            expect(errorLog).not.toHaveBeenCalled()
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).not.toHaveBeenCalled()
        })

        test('should reject callback with mismatched state (timing-safe comparison)', async () => {
            mockSuccessfulOAuthFlow()

            const testApp = express()
            setupSessionMiddleware(testApp)
            testApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                next()
            })
            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const response = await request(testApp)
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: 'wrong_state_value' })
                .expect(302)

            expect(response.headers.location).toContain('invalid_state')
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).not.toHaveBeenCalled()
        })

        test('should accept callback with matching state', async () => {
            mockSuccessfulOAuthFlow()

            const testApp = express()
            setupSessionMiddleware(testApp)

            testApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                req.session.save((err) => {
                    if (err) next(err)
                    else next()
                })
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            const response = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain('authenticated=true')
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).toHaveBeenCalled()
        })

        test('should restart the login when the session has no state', async () => {
            mockSuccessfulOAuthFlow()

            const response = await request(app)
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toBe(
                '/api/auth/discord?restarted=1',
            )
            expect(errorLog).not.toHaveBeenCalled()
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).not.toHaveBeenCalled()
        })

        test('should clean up state after successful validation', async () => {
            mockSuccessfulOAuthFlow()

            const testApp = express()
            setupSessionMiddleware(testApp)

            let stateSet = true
            testApp.use((req, _res, next) => {
                if (stateSet) {
                    req.session.oauthState = MOCK_OAUTH_STATE
                    stateSet = false
                }
                next()
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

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

        test('should send a replayed callback on an authenticated session to the dashboard (LUCKY-7E)', async () => {
            mockSuccessfulOAuthFlow()

            const testApp = express()
            setupSessionMiddleware(testApp)
            testApp.use((req, _res, next) => {
                req.session.authenticated = true
                req.session.userId = MOCK_DISCORD_USER.id
                next()
            })
            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const response = await request(testApp)
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain('authenticated=true')
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).not.toHaveBeenCalled()
            expect(errorLog).not.toHaveBeenCalled()
            expect(telemetryLogMock).not.toHaveBeenCalled()
        })

        test('should reject a restarted login that lost its state again', async () => {
            mockSuccessfulOAuthFlow()

            const testApp = express()
            setupSessionMiddleware(testApp)
            testApp.use((req, _res, next) => {
                req.session.userId = MOCK_DISCORD_USER.id
                next()
            })
            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const response = await request(testApp)
                .get('/api/auth/callback')
                .query({
                    code: MOCK_AUTH_CODE,
                    state: `r.${MOCK_OAUTH_STATE}`,
                })
                .expect(302)

            expect(response.headers.location).toContain('invalid_state')
            expect(errorLog).toHaveBeenCalledWith({
                message: 'OAuth state validation failed: no state in session',
                data: { hasSessionCookie: false },
            })
        })
    })

    describe('Session save error handling', () => {
        test('should handle session.save() error gracefully', async () => {
            const mockDiscordOAuth = getDiscordOAuthMock()
            mockDiscordOAuth.exchangeCodeForToken.mockResolvedValue(
                MOCK_TOKEN_RESPONSE,
            )
            mockDiscordOAuth.getUserInfo.mockResolvedValue(MOCK_DISCORD_USER)
            getSessionServiceMock().setSession.mockResolvedValue(undefined)

            const testApp = express()
            setupSessionMiddleware(testApp)

            let stateSet = true
            testApp.use((req, _res, next) => {
                if (stateSet) {
                    req.session.oauthState = MOCK_OAUTH_STATE
                    req.session.save((err) => {
                        if (err) {
                            next(err)
                        } else {
                            // Override save to fail on the actual callback request
                            req.session.save = jest.fn(
                                (callback: (err: Error) => void) => {
                                    callback(new Error('Session save failed'))
                                },
                            ) as unknown as typeof req.session.save
                            stateSet = false
                            next()
                        }
                    })
                } else {
                    next()
                }
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            const response = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain('error=auth_failed')
            expect(response.headers.location).toContain('authentication_error')
        })
    })

    describe('Successful OAuth callback flow', () => {
        test('should complete successful OAuth callback with valid state', async () => {
            mockSuccessfulOAuthFlow()

            const testApp = express()
            setupSessionMiddleware(testApp)

            testApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                req.session.save((err) => {
                    if (err) next(err)
                    else next()
                })
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            const response = await agent
                .get('/api/auth/callback')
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

        test('should set session data correctly on successful callback', async () => {
            mockSuccessfulOAuthFlow()

            const testApp = express()
            setupSessionMiddleware(testApp)

            testApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                req.session.save((err) => {
                    if (err) next(err)
                    else next()
                })
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            const mockSessionService = getSessionServiceMock()
            expect(mockSessionService.setSession).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({
                    userId: MOCK_DISCORD_USER.id,
                    user: MOCK_DISCORD_USER,
                    accessToken: MOCK_TOKEN_RESPONSE.access_token,
                    refreshToken: MOCK_TOKEN_RESPONSE.refresh_token,
                    expiresAt: expect.any(Number),
                }),
            )
        })

        test('should redirect to dashboard on successful authentication', async () => {
            mockSuccessfulOAuthFlow()

            const testApp = express()
            setupSessionMiddleware(testApp)

            testApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                req.session.save((err) => {
                    if (err) next(err)
                    else next()
                })
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            const response = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain('authenticated=true')
        })
    })

    describe('Missing or invalid code handling', () => {
        test('should return error when code is missing', async () => {
            const testApp = express()
            setupSessionMiddleware(testApp)

            testApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                next()
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            const response = await agent
                .get('/api/auth/callback')
                .query({ state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain('error=missing_code')
        })
    })

    describe('OAuth error handling', () => {
        test('should handle Discord OAuth errors', async () => {
            mockSuccessfulOAuthFlow()

            const response = await request(app)
                .get('/api/auth/callback')
                .query({ error: 'access_denied' })
                .expect(302)

            expect(response.headers.location).toContain('error=auth_failed')
            expect(
                getDiscordOAuthMock().exchangeCodeForToken,
            ).not.toHaveBeenCalled()
        })

        test('should log a cancelled consent as a warning, not an error', async () => {
            await request(app)
                .get('/api/auth/callback')
                .query({ error: 'access_denied' })
                .expect(302)

            expect(warnLog).toHaveBeenCalledWith({
                message: 'Discord OAuth error',
                data: { error: 'access_denied' },
            })
            expect(errorLog).not.toHaveBeenCalled()
        })

        test('should log any other Discord OAuth error as an error', async () => {
            const response = await request(app)
                .get('/api/auth/callback')
                .query({ error: 'invalid_scope' })
                .expect(302)

            expect(response.headers.location).toContain('error=auth_failed')
            expect(errorLog).toHaveBeenCalledWith({
                message: 'Discord OAuth error',
                data: { error: 'invalid_scope' },
            })
        })

        test('should handle token exchange failure', async () => {
            getDiscordOAuthMock().exchangeCodeForToken.mockRejectedValue(
                new Error('Token exchange failed'),
            )

            const testApp = express()
            setupSessionMiddleware(testApp)

            testApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                next()
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            const response = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain(
                'error=auth_failed&message=authentication_error',
            )
        })

        test('should handle getUserInfo failure', async () => {
            const mockDiscordOAuth = getDiscordOAuthMock()
            mockDiscordOAuth.exchangeCodeForToken.mockResolvedValue(
                MOCK_TOKEN_RESPONSE,
            )
            mockDiscordOAuth.getUserInfo.mockRejectedValue(
                new Error('Failed to get user info'),
            )

            const testApp = express()
            setupSessionMiddleware(testApp)

            testApp.use((req, _res, next) => {
                req.session.oauthState = MOCK_OAUTH_STATE
                next()
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            const response = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: MOCK_OAUTH_STATE })
                .expect(302)

            expect(response.headers.location).toContain(
                'error=auth_failed&message=authentication_error',
            )
        })
    })

    describe('Edge cases', () => {
        test('should handle state with different encoding', async () => {
            mockSuccessfulOAuthFlow()

            const testApp = express()
            setupSessionMiddleware(testApp)

            const stateValue = Buffer.from('test-state-123').toString('hex')

            let stateSet = true
            testApp.use((req, _res, next) => {
                if (stateSet) {
                    req.session.oauthState = stateValue
                    req.session.save((err) => {
                        if (err) {
                            next(err)
                        } else {
                            stateSet = false
                            next()
                        }
                    })
                } else {
                    next()
                }
            })

            testApp.get('/api/auth/callback', handleOAuthCallback)
            testApp.use(errorHandler)

            const agent = request.agent(testApp)

            const response = await agent
                .get('/api/auth/callback')
                .query({ code: MOCK_AUTH_CODE, state: stateValue })
                .expect(302)

            expect(response.headers.location).toContain('authenticated=true')
        })
    })
})
