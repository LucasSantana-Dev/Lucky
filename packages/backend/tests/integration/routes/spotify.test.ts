import { signLinkState } from '@lucky/shared/utils/linkState'
import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import request from 'supertest'
import type { Express } from 'express'
import { errorHandler } from '../../../src/middleware/errorHandler'
import express from 'express'
import { setupMiddleware } from '../../../src/middleware'

const mockSpotifyLinkService = {
    getByDiscordId: jest.fn() as any,
    unlink: jest.fn() as any,
    set: jest.fn() as any,
}

const mockIsSpotifyIntegrationEnabled = jest.fn() as any

const mockSpotifyAuthService = {
    exchangeCodeForToken: jest.fn() as any,
    isSpotifyAuthConfigured: jest.fn() as any,
}

jest.mock('@lucky/shared/services', () => ({
    spotifyLinkService: mockSpotifyLinkService,
    isSpotifyIntegrationEnabled: () => mockIsSpotifyIntegrationEnabled(),
}))

jest.mock(
    '../../../src/services/SpotifyAuthService',
    () => mockSpotifyAuthService,
)

import { setupSpotifyRoutes } from '../../../src/routes/spotify'

const mockAuthState: { user: { id: string } | null } = {
    user: { id: '123456789012345678' },
}

jest.mock('../../../src/middleware/auth', () => ({
    requireAuth: (req: any, res: any, next: any) => {
        req.user = { id: '123456789012345678' }
        next()
    },
    optionalAuth: (req: any, res: any, next: any) => {
        if (mockAuthState.user) req.user = mockAuthState.user
        next()
    },
}))

jest.mock('../../../src/utils/frontendOrigin', () => ({
    getFrontendOrigins: () => ['https://lucky.lucassantana.tech'],
    getPrimaryFrontendUrl: () => 'https://lucky.lucassantana.tech',
}))

jest.mock('../../../src/utils/oauthRedirectUri', () => ({
    getOAuthRedirectUri: () =>
        'https://api.lucassantana.tech/api/spotify/callback',
}))

jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    captureException: jest.fn(),
    errorLog: jest.fn(),
    debugLog: jest.fn(),
    LINK_STATE_TTL_SEC: jest.requireActual<
        typeof import('@lucky/shared/utils/linkState')
    >('@lucky/shared/utils/linkState').LINK_STATE_TTL_SEC,
    signLinkState: jest.requireActual<
        typeof import('@lucky/shared/utils/linkState')
    >('@lucky/shared/utils/linkState').signLinkState,
    verifyLinkState: jest.requireActual<
        typeof import('@lucky/shared/utils/linkState')
    >('@lucky/shared/utils/linkState').verifyLinkState,
}))

// Builds a signed callback state the same way the routes do, for tests that
// need a valid or attacker-controlled state.
function buildState(discordId: string, secret = 'test-secret'): string {
    return signLinkState(discordId, secret)
}

describe('Spotify Routes', () => {
    let app: Express

    beforeEach(() => {
        jest.clearAllMocks()
        mockIsSpotifyIntegrationEnabled.mockResolvedValue(true)
        app = express()
        process.env.WEBAPP_SESSION_SECRET = 'test-secret'
        setupMiddleware(app)
        setupSpotifyRoutes(app)
        app.use(errorHandler)

        process.env.SPOTIFY_CLIENT_ID = 'test-client-id'
        process.env.SPOTIFY_CLIENT_SECRET = 'test-client-secret'
        process.env.SPOTIFY_REDIRECT_URI =
            'https://api.lucassantana.tech/api/spotify/callback'
    })

    describe('GET /api/spotify/status', () => {
        it('returns configured and linked status', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)
            mockSpotifyLinkService.getByDiscordId.mockResolvedValue({
                spotifyId: 'spotify-123',
                accessToken: 'token',
                refreshToken: 'refresh',
                tokenExpiresAt: new Date(),
                spotifyUsername: 'test-user',
            })

            const res = await request(app).get('/api/spotify/status')

            expect(res.status).toBe(200)
            expect(res.body).toEqual({
                enabled: true,
                configured: true,
                linked: true,
                username: 'test-user',
            })
        })

        it('reports the integration as off and hides the link while the flag is off', async () => {
            mockIsSpotifyIntegrationEnabled.mockResolvedValue(false)
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)

            const res = await request(app).get('/api/spotify/status')

            expect(res.status).toBe(200)
            expect(res.body).toEqual({
                enabled: false,
                configured: false,
                linked: false,
                username: null,
            })
            expect(mockSpotifyLinkService.getByDiscordId).not.toHaveBeenCalled()
        })

        it('returns not linked when no link found', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)
            mockSpotifyLinkService.getByDiscordId.mockResolvedValue(null)

            const res = await request(app).get('/api/spotify/status')

            expect(res.status).toBe(200)
            expect(res.body.linked).toBe(false)
        })
    })

    describe('DELETE /api/spotify/unlink', () => {
        it('rejects an untrusted origin before unlinking', async () => {
            mockSpotifyLinkService.unlink.mockResolvedValue(true)
            const res = await request(app)
                .delete('/api/spotify/unlink')
                .set('Cookie', 'sessionId=synthetic')
                .set('Origin', 'https://untrusted.example')

            expect(res.status).toBe(403)
            expect(mockSpotifyLinkService.unlink).not.toHaveBeenCalled()
        })

        it('unlinks Spotify account', async () => {
            mockSpotifyLinkService.unlink.mockResolvedValue(true)

            const res = await request(app).delete('/api/spotify/unlink')

            expect(res.status).toBe(200)
            expect(res.body.success).toBe(true)
            expect(mockSpotifyLinkService.unlink).toHaveBeenCalledWith(
                '123456789012345678',
            )
        })

        it('returns 404 when no link found', async () => {
            mockSpotifyLinkService.unlink.mockResolvedValue(false)

            const res = await request(app).delete('/api/spotify/unlink')

            expect(res.status).toBe(404)
        })
    })

    describe('with the Spotify integration off', () => {
        it('does not start a link from /connect', async () => {
            mockIsSpotifyIntegrationEnabled.mockResolvedValue(false)
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)

            const res = await request(app).get('/api/spotify/connect')

            expect(res.status).toBe(302)
            expect(res.headers.location).toBe(
                'https://lucky.lucassantana.tech/?error=spotify_not_configured',
            )
        })

        it('does not save a link from /callback', async () => {
            mockIsSpotifyIntegrationEnabled.mockResolvedValue(false)

            const res = await request(app).get(
                '/api/spotify/callback?code=abc&state=xyz',
            )

            expect(res.status).toBe(302)
            expect(res.headers.location).toBe(
                'https://lucky.lucassantana.tech/?error=spotify_not_configured',
            )
            expect(
                mockSpotifyAuthService.exchangeCodeForToken,
            ).not.toHaveBeenCalled()
            expect(mockSpotifyLinkService.set).not.toHaveBeenCalled()
        })
    })

    describe('GET /api/spotify/connect', () => {
        it('redirects to Spotify authorization', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)

            const res = await request(app).get('/api/spotify/connect')

            expect(res.status).toBe(302)
            expect(res.header.location).toContain(
                'https://accounts.spotify.com/authorize',
            )
            expect(res.header.location).toContain('client_id=test-client-id')
        })

        it('redirects to frontend with error when not configured', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(
                false,
            )

            const res = await request(app).get('/api/spotify/connect')

            expect(res.status).toBe(302)
            expect(res.header.location).toContain(
                'error=spotify_not_configured',
            )
        })

        it('sets a state cookie for the session id, not a foreign signed state, when authenticated', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)

            const attackerId = '987654321098765432'
            const attackerPayload =
                Buffer.from(attackerId).toString('base64url')
            const attackerSig = require('crypto')
                .createHmac('sha256', 'test-secret')
                .update(attackerId)
                .digest('hex')
            const foreignState = `${attackerPayload}.${attackerSig}`

            const res = await request(app).get(
                `/api/spotify/connect?state=${foreignState}`,
            )

            expect(res.status).toBe(302)
            const cookies = res.header['set-cookie']
            const stateCookie = Array.isArray(cookies)
                ? cookies.find((c: string) => c.startsWith('spotify_state='))
                : undefined
            expect(stateCookie).toBeDefined()
            const cookieValue = stateCookie!.split(';')[0].split('=')[1]
            const decodedPayload = cookieValue.split('.')[0]
            const decodedId = Buffer.from(decodedPayload, 'base64url').toString(
                'utf8',
            )

            expect(decodedId).toBe('123456789012345678')
            expect(decodedId).not.toBe(attackerId)
        })

        it('keeps the provided signed state when the request is unauthenticated', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)
            mockAuthState.user = null
            try {
                const providedState = buildState('555555555555555555')

                const res = await request(app).get(
                    `/api/spotify/connect?state=${providedState}`,
                )

                expect(res.status).toBe(302)
                expect(res.header.location).toContain('accounts.spotify.com')
                const cookies = res.header['set-cookie']
                const stateCookie = Array.isArray(cookies)
                    ? cookies.find((c: string) =>
                          c.startsWith('spotify_state='),
                      )
                    : undefined
                expect(stateCookie).toBeDefined()
                expect(stateCookie!.split(';')[0].split('=')[1]).toBe(
                    providedState,
                )
            } finally {
                mockAuthState.user = { id: '123456789012345678' }
            }
        })
    })

    describe('GET /api/spotify/callback', () => {
        it('exchanges code and links account', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)
            mockSpotifyAuthService.exchangeCodeForToken.mockResolvedValue({
                accessToken: 'access-token',
                refreshToken: 'refresh-token',
                expiresIn: 3600,
                spotifyId: 'spotify-123',
                spotifyUsername: 'test-user',
            })
            mockSpotifyLinkService.set.mockResolvedValue(true)

            const encodedState = buildState('123456789012345678')

            const res = await request(app)
                .get(
                    `/api/spotify/callback?code=auth-code&state=${encodedState}`,
                )
                .set('Cookie', [`spotify_state=${encodedState}`])

            expect(res.status).toBe(302)
            expect(res.header.location).toContain('spotify_linked=true')
        })

        it('returns error when exchange fails', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)
            mockSpotifyAuthService.exchangeCodeForToken.mockResolvedValue(null)

            const encodedState = buildState('123456789012345678')

            const res = await request(app)
                .get(
                    `/api/spotify/callback?code=bad-code&state=${encodedState}`,
                )
                .set('Cookie', [`spotify_state=${encodedState}`])

            expect(res.status).toBe(302)
            expect(res.header.location).toContain(
                'error=spotify_exchange_failed',
            )
        })

        it('redirects with error when code is missing', async () => {
            const res = await request(app).get('/api/spotify/callback')
            expect(res.status).toBe(302)
            expect(res.header.location).toContain('error=spotify_missing_code')
        })

        it('redirects with error when state is invalid hmac', async () => {
            const badState = `${Buffer.from('user-x').toString('base64url')}.badhmacsignature`
            const res = await request(app)
                .get(`/api/spotify/callback?code=code&state=${badState}`)
                .set('Cookie', [`spotify_state=${badState}`])
            expect(res.status).toBe(302)
            expect(res.header.location).toContain('error=spotify_invalid_state')
        })

        it('rejects when the state query param is missing', async () => {
            const encodedState = buildState('123456789012345678')

            const res = await request(app)
                .get('/api/spotify/callback?code=auth-code')
                .set('Cookie', [`spotify_state=${encodedState}`])

            expect(res.status).toBe(302)
            expect(res.header.location).toContain('error=spotify_missing_state')
            expect(
                mockSpotifyAuthService.exchangeCodeForToken,
            ).not.toHaveBeenCalled()
        })

        it('rejects when the state cookie is missing', async () => {
            const encodedState = buildState('123456789012345678')

            const res = await request(app).get(
                `/api/spotify/callback?code=auth-code&state=${encodedState}`,
            )

            expect(res.status).toBe(302)
            expect(res.header.location).toContain('error=spotify_missing_state')
            expect(
                mockSpotifyAuthService.exchangeCodeForToken,
            ).not.toHaveBeenCalled()
        })

        it('rejects when the query state does not match the cookie state (CSRF)', async () => {
            const queryState = buildState('123456789012345678')
            const cookieState = buildState('987654321098765432')

            const res = await request(app)
                .get(`/api/spotify/callback?code=auth-code&state=${queryState}`)
                .set('Cookie', [`spotify_state=${cookieState}`])

            expect(res.status).toBe(302)
            expect(res.header.location).toContain('error=spotify_invalid_state')
            expect(
                mockSpotifyAuthService.exchangeCodeForToken,
            ).not.toHaveBeenCalled()
        })

        it('redirects with error when set fails', async () => {
            mockSpotifyAuthService.exchangeCodeForToken.mockResolvedValue({
                accessToken: 'at',
                refreshToken: 'rt',
                expiresIn: 3600,
                spotifyId: 'sid',
                spotifyUsername: 'user',
            })
            mockSpotifyLinkService.set.mockResolvedValue(null)

            const encodedState = buildState('123456789012345678')

            const res = await request(app)
                .get(`/api/spotify/callback?code=code&state=${encodedState}`)
                .set('Cookie', [`spotify_state=${encodedState}`])
            expect(res.status).toBe(302)
            expect(res.header.location).toContain('error=spotify_save_failed')
        })
    })

    describe('GET /api/spotify/connect edge cases', () => {
        it('refuses a missing or non-string state when unauthenticated', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)
            mockAuthState.user = null
            try {
                const valid = signLinkState('555555555555555555', 'test-secret')
                for (const query of ['', `?state=${valid}&state=${valid}`]) {
                    const res = await request(app).get(
                        `/api/spotify/connect${query}`,
                    )
                    expect(res.status).toBe(302)
                    expect(res.header.location).toContain(
                        'spotify_invalid_state',
                    )
                }
            } finally {
                mockAuthState.user = { id: '123456789012345678' }
            }
        })

        it('redirects with error when no discord id resolvable', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)
            const app2 = express()
            app2.use(express.json())
            jest.doMock('../../../src/middleware/auth', () => ({
                requireAuth: (_: any, __: any, next: any) => next(),
                optionalAuth: (_: any, __: any, next: any) => next(),
            }))
            setupSpotifyRoutes(app2)

            const res = await request(app2).get(
                '/api/spotify/connect?state=invalid.state',
            )
            expect(res.status).toBe(302)
        })

        it('refuses a leaked state once it has expired', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)
            mockAuthState.user = null
            try {
                const issuedAt = Math.floor(Date.now() / 1000) - 60 * 60
                const stale = signLinkState(
                    '555555555555555555',
                    'test-secret',
                    issuedAt,
                )
                const res = await request(app).get(
                    `/api/spotify/connect?state=${stale}`,
                )
                expect(res.status).toBe(302)
                expect(res.header.location).toContain('spotify_invalid_state')
                expect(res.header.location).not.toContain(
                    'accounts.spotify.com',
                )
            } finally {
                mockAuthState.user = { id: '123456789012345678' }
            }
        })

        it('redirects to spotify auth when discord_id in query', async () => {
            mockSpotifyAuthService.isSpotifyAuthConfigured.mockReturnValue(true)
            const res = await request(app).get('/api/spotify/connect')
            expect(res.status).toBe(302)
            expect(res.header.location).toContain('accounts.spotify.com')
        })
    })

    describe('error catch paths', () => {
        it('status returns 500 on unexpected error', async () => {
            mockSpotifyLinkService.getByDiscordId.mockRejectedValue(
                new Error('db error'),
            )
            const res = await request(app).get('/api/spotify/status')
            expect(res.status).toBe(500)
        })

        it('unlink returns 500 on unexpected error', async () => {
            mockSpotifyLinkService.unlink.mockRejectedValue(
                new Error('db error'),
            )
            const res = await request(app).delete('/api/spotify/unlink')
            expect(res.status).toBe(500)
        })

        it('callback returns 500 on unexpected error during exchange', async () => {
            mockSpotifyAuthService.exchangeCodeForToken.mockRejectedValue(
                new Error('token exchange error'),
            )

            const encodedState = buildState('123456789012345678')

            const res = await request(app)
                .get(
                    `/api/spotify/callback?code=auth-code&state=${encodedState}`,
                )
                .set('Cookie', [`spotify_state=${encodedState}`])

            expect(res.status).toBe(500)
            expect(res.body.error).toBe('Internal server error')
        })
    })
})
