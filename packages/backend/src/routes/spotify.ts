import type { Express, Request, Response } from 'express'
import crypto from 'node:crypto'
import { z } from 'zod'
import { errorLog, debugLog } from '@lucky/shared/utils'
import {
    isSpotifyIntegrationEnabled,
    spotifyLinkService,
} from '@lucky/shared/services'
import {
    exchangeCodeForToken,
    isSpotifyAuthConfigured,
} from '../services/SpotifyAuthService'
import {
    optionalAuth,
    requireAuth,
    type AuthenticatedRequest,
} from '../middleware/auth'
import { apiLimiter } from '../middleware/rateLimit'
import { asyncHandler } from '../middleware/asyncHandler'
import { getPrimaryFrontendUrl } from '../utils/frontendOrigin'
import { getOAuthRedirectUri } from '../utils/oauthRedirectUri'
import { timingSafeKeyCompare } from '../utils/timingSafeKeyCompare'

const SPOTIFY_STATE_COOKIE = 'spotify_state'
const STATE_MAX_AGE_SEC = 600

const spotifyCallbackQuery = z.object({
    code: z.string().min(1),
    state: z.string().min(1).optional(),
})

// Schema for validating the state value extracted from cookies
const stateCookieSchema = z.string().min(1, 'State cookie must be non-empty')

function getLinkSecret(): string {
    const secret =
        process.env.SPOTIFY_LINK_SECRET || process.env.WEBAPP_SESSION_SECRET
    if (!secret)
        throw new Error(
            'SPOTIFY_LINK_SECRET or WEBAPP_SESSION_SECRET required for Spotify link',
        )
    return secret
}

function encodeState(discordId: string, secret: string): string {
    const payload = Buffer.from(discordId, 'utf8').toString('base64url')
    const sig = crypto
        .createHmac('sha256', secret)
        .update(discordId, 'utf8')
        .digest('hex')
    return `${payload}.${sig}`
}

function decodeAndVerifyState(state: string, secret: string): string | null {
    const parts = state.split('.')
    if (parts.length !== 2) return null
    const [payloadB64, sig] = parts
    let discordId: string
    try {
        discordId = Buffer.from(payloadB64, 'base64url').toString('utf8')
    } catch {
        return null
    }
    const expected = crypto
        .createHmac('sha256', secret)
        .update(discordId, 'utf8')
        .digest('hex')
    const sigBuf = Buffer.from(sig, 'utf8')
    const expectedBuf = Buffer.from(expected, 'utf8')
    if (
        sigBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(sigBuf, expectedBuf)
    ) {
        return discordId
    }
    return null
}

function getFrontendUrl(): string {
    return getPrimaryFrontendUrl()
}

function parseAbsoluteOrigin(url: string): string | null {
    try {
        return new URL(url).origin
    } catch {
        return null
    }
}

function resolveBackendBaseUrl(req: Request): string {
    const fromEnv = process.env.WEBAPP_BACKEND_URL?.trim()
    const envOrigin = fromEnv ? parseAbsoluteOrigin(fromEnv) : null
    if (envOrigin) {
        return envOrigin
    }
    return new URL(getOAuthRedirectUri(req)).origin
}

export function setupSpotifyRoutes(app: Express): void {
    app.get(
        '/api/spotify/status',
        requireAuth,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const discordId = req.user?.id
            if (!discordId) {
                res.status(401).json({ error: 'Not authenticated' })
                return
            }
            // With the integration off the page has nothing to offer: say so
            // and leave the account details out.
            if (!(await isSpotifyIntegrationEnabled())) {
                res.json({
                    enabled: false,
                    configured: false,
                    linked: false,
                    username: null,
                })
                return
            }
            const link = await spotifyLinkService.getByDiscordId(discordId)
            const configured = isSpotifyAuthConfigured()
            res.json({
                enabled: true,
                configured,
                linked: !!link,
                username: link?.spotifyUsername ?? null,
            })
        }),
    )

    app.delete(
        '/api/spotify/unlink',
        requireAuth,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const discordId = req.user?.id
            if (!discordId) {
                res.status(401).json({ error: 'Not authenticated' })
                return
            }
            const ok = await spotifyLinkService.unlink(discordId)
            if (!ok) {
                res.status(404).json({ error: 'No Spotify link found' })
                return
            }
            debugLog({
                message: 'Spotify unlinked via API',
                data: { discordId },
            })
            res.json({ success: true })
        }),
    )

    app.get(
        '/api/spotify/connect',
        apiLimiter,
        optionalAuth,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            try {
                if (
                    !(await isSpotifyIntegrationEnabled()) ||
                    !isSpotifyAuthConfigured()
                ) {
                    const frontendUrl = getFrontendUrl()
                    return res.redirect(
                        `${frontendUrl}/?error=spotify_not_configured`,
                    )
                }
                const secret = getLinkSecret()
                const stateFromQuery = req.query.state
                const providedState =
                    typeof stateFromQuery === 'string' ? stateFromQuery : null
                const discordIdFromState = providedState
                    ? decodeAndVerifyState(providedState, secret)
                    : null
                const discordId = req.user?.id ?? discordIdFromState

                if (!discordId) {
                    const frontendUrl = getFrontendUrl()
                    return res.redirect(
                        `${frontendUrl}/?error=spotify_invalid_state`,
                    )
                }
                // Authenticated requests always get a fresh state bound to the
                // authenticated identity, since a client-supplied `providedState` here
                // could encode a DIFFERENT discordId (e.g. a state value seen from
                // another user's connect/callback flow), which would otherwise let
                // an authenticated session get its Spotify link written under a
                // different Discord account than the one it's actually signed in as.
                const state = req.user?.id
                    ? encodeState(req.user.id, secret)
                    : (providedState ?? encodeState(discordId, secret))

                res.cookie(SPOTIFY_STATE_COOKIE, state, {
                    httpOnly: true,
                    secure: process.env.NODE_ENV === 'production',
                    sameSite: 'lax',
                    maxAge: STATE_MAX_AGE_SEC * 1000,
                    path: '/',
                })
                const clientId = process.env.SPOTIFY_CLIENT_ID
                if (!clientId) {
                    const frontendUrl = getFrontendUrl()
                    return res.redirect(
                        `${frontendUrl}/?error=spotify_not_configured`,
                    )
                }
                const backendBaseUrl = resolveBackendBaseUrl(req)
                const callbackUrl = `${backendBaseUrl}/api/spotify/callback?state=${encodeURIComponent(state)}`
                // Playlists feed autoplay's taste (#3495). Links made before
                // they were asked for keep working without them until the
                // person links Spotify again.
                const scopes = [
                    'user-top-read',
                    'user-read-recently-played',
                    'user-library-read',
                    'playlist-read-private',
                    'playlist-read-collaborative',
                ]
                const authUrl = `https://accounts.spotify.com/authorize?client_id=${encodeURIComponent(clientId)}&response_type=code&redirect_uri=${encodeURIComponent(callbackUrl)}&scope=${encodeURIComponent(scopes.join(' '))}`
                res.redirect(authUrl)
            } catch (error) {
                errorLog({ message: 'Spotify connect error', error })
                const frontendUrl = getFrontendUrl()
                res.redirect(`${frontendUrl}/?error=spotify_connect_error`)
            }
        }),
    )

    app.get(
        '/api/spotify/callback',
        apiLimiter,
        asyncHandler(async (req: Request, res: Response) => {
            const frontendUrl = getFrontendUrl()
            // Validate query parameters
            const parsedQuery = spotifyCallbackQuery.safeParse(req.query)
            res.clearCookie(SPOTIFY_STATE_COOKIE, { path: '/' })

            if (!(await isSpotifyIntegrationEnabled())) {
                return res.redirect(
                    `${frontendUrl}/?error=spotify_not_configured`,
                )
            }

            if (!parsedQuery.success) {
                return res.redirect(
                    `${frontendUrl}/?error=spotify_missing_code`,
                )
            }

            // Extract and validate state from query and cookies
            const stateFromQuery = parsedQuery.data.state
            const stateFromCookieRaw: unknown =
                req.cookies?.[SPOTIFY_STATE_COOKIE]
            const stateFromCookieValidated =
                stateCookieSchema.safeParse(stateFromCookieRaw)

            // Both query state and cookie state must exist
            if (!stateFromQuery) {
                return res.redirect(
                    `${frontendUrl}/?error=spotify_missing_state`,
                )
            }

            if (!stateFromCookieValidated.success) {
                return res.redirect(
                    `${frontendUrl}/?error=spotify_missing_state`,
                )
            }

            // Query state must match cookie state (constant time) to prevent CSRF
            if (
                !timingSafeKeyCompare(
                    stateFromQuery,
                    stateFromCookieValidated.data,
                )
            ) {
                return res.redirect(
                    `${frontendUrl}/?error=spotify_invalid_state`,
                )
            }

            const state = stateFromQuery
            const secret = getLinkSecret()
            const discordId = decodeAndVerifyState(state, secret)
            if (!discordId) {
                return res.redirect(
                    `${frontendUrl}/?error=spotify_invalid_state`,
                )
            }
            const token = await exchangeCodeForToken(parsedQuery.data.code)
            if (!token) {
                return res.redirect(
                    `${frontendUrl}/?error=spotify_exchange_failed`,
                )
            }
            // The flag may have been switched off during the exchange.
            if (!(await isSpotifyIntegrationEnabled())) {
                return res.redirect(
                    `${frontendUrl}/?error=spotify_not_configured`,
                )
            }
            const tokenExpiresAt = new Date(Date.now() + token.expiresIn * 1000)
            const ok = await spotifyLinkService.set({
                discordId,
                spotifyId: token.spotifyId,
                accessToken: token.accessToken,
                refreshToken: token.refreshToken,
                tokenExpiresAt,
                spotifyUsername: token.spotifyUsername,
            })
            if (!ok) {
                return res.redirect(`${frontendUrl}/?error=spotify_save_failed`)
            }
            debugLog({
                message: 'Spotify linked',
                data: { discordId, username: token.spotifyUsername },
            })
            res.redirect(`${frontendUrl}/?spotify_linked=true`)
        }),
    )
}
