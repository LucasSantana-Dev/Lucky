import type { Express, Request, Response } from 'express'
import { randomBytes } from 'node:crypto'
import { debugLog, errorLog } from '@lucky/shared/utils'
import { sessionService } from '../services/SessionService'
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth'
import { asyncHandler } from '../middleware/asyncHandler'
import { AppError } from '../errors/AppError'
import { authLimiter } from '../middleware/rateLimit'
import {
    handleOAuthCallback,
    RESTARTED_LOGIN_STATE_PREFIX,
} from './authCallback'
import { getPrimaryFrontendUrl } from '../utils/frontendOrigin'
import { getOAuthRedirectUri } from '../utils/oauthRedirectUri'
import {
    isDeveloperUser,
    resolveAdminRoleWithin,
} from '../middleware/requireAdmin'

// The status call boots the SPA (10 s client timeout): a slow Discord must
// not log anyone out, so the role is optional and bounded.
const ADMIN_ROLE_WAIT_MS = 1_500

const getFrontendUrl = (): string => {
    return getPrimaryFrontendUrl()
}

export function setupAuthRoutes(app: Express): void {
    app.get(
        '/api/auth/discord',
        authLimiter,
        async (req: Request, res: Response) => {
            try {
                req.session.oauthInitiated = true
                req.session.oauthRedirectUri = getOAuthRedirectUri(req)
                const stateBuffer = randomBytes(32)
                const statePrefix =
                    req.query.restarted === '1'
                        ? RESTARTED_LOGIN_STATE_PREFIX
                        : ''
                req.session.oauthState =
                    statePrefix + stateBuffer.toString('hex')

                const saveError = await new Promise<unknown>((resolve) => {
                    req.session.save((err) => resolve(err ?? null))
                })

                if (saveError) {
                    errorLog({
                        message:
                            'Session save failed on OAuth init — aborting redirect to Discord',
                        error: saveError,
                    })
                    const frontendUrl = getFrontendUrl()
                    return res.redirect(
                        `${frontendUrl}/?error=auth_failed&message=session_error`,
                    )
                }

                debugLog({
                    message: 'Session initialized for OAuth',
                    data: { sessionId: req.sessionID },
                })

                const clientId = process.env.CLIENT_ID
                const redirectUri = req.session.oauthRedirectUri
                const scope = 'identify guilds'
                const state = req.session.oauthState

                if (!clientId) {
                    const frontendUrl = getFrontendUrl()
                    return res.redirect(
                        `${frontendUrl}/?error=auth_failed&message=client_id_not_configured`,
                    )
                }

                const authUrl = `https://discord.com/api/oauth2/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scope}&state=${state}`

                res.redirect(authUrl)
            } catch (error) {
                errorLog({
                    message: 'Error in Discord OAuth redirect:',
                    error,
                })
                const frontendUrl = getFrontendUrl()
                res.redirect(
                    `${frontendUrl}/?error=auth_failed&message=redirect_error`,
                )
            }
        },
    )

    app.get('/api/auth/callback', handleOAuthCallback)

    // POST, not GET: a GET carries no Origin header from an <img> or link on
    // another site, so the CORS origin check could not stop a forced logout
    // (decisions/2026-06-05-csrf-posture.md, amendment 2026-11-22).
    app.post(
        '/api/auth/logout',
        requireAuth,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const sessionId = req.sessionId

            if (sessionId) {
                await sessionService.deleteSession(sessionId)
            }

            await new Promise<void>((resolve, reject) => {
                req.session.destroy((err) => {
                    if (err) {
                        errorLog({
                            message: 'Error destroying session:',
                            error: err,
                        })
                        reject(err)
                    } else {
                        resolve()
                    }
                })
            })

            res.json({ success: true })
        }),
    )

    app.get('/api/auth/status', async (req: Request, res: Response) => {
        try {
            const sessionId = req.sessionID
            const cookies = req.headers.cookie

            debugLog({
                message: 'Auth status check',
                data: {
                    sessionId,
                    hasCookies: !!cookies,
                },
            })

            if (!sessionId) {
                debugLog({ message: 'No sessionId found' })
                return res.json({ authenticated: false })
            }

            const sessionData = await sessionService.getSession(sessionId)

            debugLog({
                message: 'Session lookup result',
                data: {
                    sessionId,
                    found: !!sessionData,
                    hasUserId: !!sessionData?.userId,
                },
            })

            if (!sessionData) {
                return res.json({ authenticated: false })
            }

            const adminRole = await resolveAdminRoleWithin(
                sessionData.user.id,
                ADMIN_ROLE_WAIT_MS,
            )
            res.json({
                authenticated: true,
                user: {
                    id: sessionData.user.id,
                    username: sessionData.user.username,
                    discriminator: sessionData.user.discriminator,
                    globalName: sessionData.user.global_name,
                    avatar: sessionData.user.avatar,
                    isDeveloper: isDeveloperUser(sessionData.user.id),
                    adminRole,
                },
            })
        } catch (error) {
            errorLog({
                message: 'Error checking auth status:',
                error,
            })
            res.json({ authenticated: false })
        }
    })

    app.get(
        '/api/auth/user',
        requireAuth,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            if (!req.user) {
                throw AppError.unauthorized()
            }

            res.json({
                id: req.user.id,
                username: req.user.username,
                discriminator: req.user.discriminator,
                globalName: req.user.globalName,
                avatar: req.user.avatar,
            })
        }),
    )
}
