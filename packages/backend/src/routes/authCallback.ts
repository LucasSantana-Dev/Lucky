import type { Request, Response } from 'express'
import { timingSafeEqual } from 'node:crypto'
import {
    debugLog,
    errorLog,
    infoLog,
    telemetryLog,
    warnLog,
} from '@lucky/shared/utils'
import { parseAddStateDetails } from '@lucky/shared/constants'
import { discordOAuthService } from '../services/DiscordOAuthService'
import {
    linkInviteClickToGuild,
    recordGuildJoinSource,
} from '../services/guildJoinSourceService'
import { sessionService } from '../services/SessionService'
import { getPrimaryFrontendUrl } from '../utils/frontendOrigin'
import { getOAuthRedirectUri } from '../utils/oauthRedirectUri'

/**
 * Marks the state of a login that was already restarted once. A second lost
 * state then shows the error instead of sending the user around again.
 */
export const RESTARTED_LOGIN_STATE_PREFIX = 'r.'

export async function handleOAuthCallback(
    req: Request,
    res: Response,
): Promise<void> {
    try {
        const { code, error, state } = req.query
        const frontendUrl = getPrimaryFrontendUrl()

        if (error) {
            // `access_denied` is the user pressing Cancel on Discord's consent
            // screen (LUCKY-7E): expected, so it stays out of Sentry. Any other
            // value is a misconfiguration or a Discord fault and is an error.
            const log = error === 'access_denied' ? warnLog : errorLog
            log({
                message: 'Discord OAuth error',
                data: { error: String(error) },
            })
            res.redirect(
                `${frontendUrl}/?error=auth_failed&message=${encodeURIComponent(String(error))}`,
            )
            return
        }

        // Landing add flow (#2750): `state=src.<source>`, scope `bot`. Not a
        // login, so it never touches the session. The query `guild_id` is
        // attacker controlled, so the code is exchanged with Discord and the
        // guild id is taken from the token response; a forged request has no
        // valid code and records nothing.
        const addState = parseAddStateDetails(state)
        if (addState !== null) {
            const addSource = addState.source
            let joinedGuildId: string | null = null
            try {
                if (!code || typeof code !== 'string') {
                    warnLog({
                        message: 'Landing add callback without a code',
                        data: { source: addSource },
                    })
                } else {
                    let tokenData: Awaited<
                        ReturnType<
                            typeof discordOAuthService.exchangeCodeForToken
                        >
                    > | null = null
                    try {
                        tokenData =
                            await discordOAuthService.exchangeCodeForToken(
                                code,
                                getOAuthRedirectUri(req),
                            )
                    } catch (e) {
                        // Expected when a refreshed page reuses a consumed
                        // code; the service already logged the cause.
                        warnLog({
                            message:
                                'Landing add callback: code exchange failed',
                            data: {
                                source: addSource,
                                reason: e instanceof Error ? e.name : 'unknown',
                            },
                        })
                    }
                    const guildId = tokenData?.guild?.id
                    if (tokenData && !guildId) {
                        warnLog({
                            message:
                                'Landing add callback: token response has no guild',
                            data: { source: addSource },
                        })
                    } else if (guildId) {
                        const recorded = await recordGuildJoinSource(
                            guildId,
                            addSource,
                        )
                        if (recorded) joinedGuildId = guildId
                        else {
                            warnLog({
                                message:
                                    'Landing add callback: invalid guild id from Discord',
                                data: { source: addSource },
                            })
                        }
                        const clickLinked =
                            recorded && addState.clickId
                                ? await linkInviteClickToGuild(
                                      addState.clickId,
                                      guildId,
                                  ).catch((error: unknown) => {
                                      warnLog({
                                          message:
                                              'Landing add callback: could not link the invite click',
                                          error,
                                          data: {
                                              guildId,
                                              clickId: addState.clickId,
                                          },
                                      })
                                      return false
                                  })
                                : false
                        // Info, not debug: this line is what ties a guild
                        // join to its channel in the logs (query by guildId
                        // or clickId next to "[invite] click").
                        infoLog({
                            message: 'Guild join source',
                            data: {
                                guildId,
                                source: addSource,
                                clickId: addState.clickId,
                                recorded,
                                clickLinked,
                            },
                        })
                    }
                }
            } catch (e) {
                errorLog({
                    message: 'Failed to record guild join source',
                    error: e,
                })
            }
            // The landing page confirms the join and links to that server.
            res.redirect(
                `${frontendUrl}/?added=1${joinedGuildId ? `&guild=${joinedGuildId}` : ''}`,
            )
            return
        }

        if (!state || typeof state !== 'string') {
            // Discord always sends the state back, so this is a crawler or a
            // hand-typed URL (LUCKY-7E, 20/12): not an error of ours.
            warnLog({
                message: 'OAuth state validation failed: missing state',
            })
            res.redirect(
                `${frontendUrl}/?error=auth_failed&message=invalid_state`,
            )
            return
        }

        const sessionState = req.session.oauthState
        if (!sessionState) {
            // Replay of a callback this session already completed (LUCKY-7E):
            // the first request was slow, the browser dropped it (nginx 499)
            // and asked again with the same, now consumed, state. The session
            // is logged in, so send the user on instead of showing an error.
            // The code is never used here, so this cannot log anyone in.
            // Login regenerates the session id, so this only matches when
            // the browser already holds the new cookie. A retry carrying the
            // pre-login cookie restarts the login below: linking that old
            // id to the logged-in session would undo the regeneration.
            if (req.session.authenticated && req.session.userId) {
                debugLog({
                    message:
                        'OAuth callback replay on an authenticated session',
                })
                res.redirect(`${frontendUrl}/?authenticated=true`)
                return
            }
            const hasSessionCookie = /(?:^|;\s*)sessionId=/.test(
                req.headers.cookie ?? '',
            )
            // The code is dropped and a new login starts with its own state,
            // so nothing about this request is trusted.
            if (!state.startsWith(RESTARTED_LOGIN_STATE_PREFIX)) {
                warnLog({
                    message:
                        'OAuth callback without a session state: restarting',
                    data: { hasSessionCookie },
                })
                res.redirect('/api/auth/discord?restarted=1')
                return
            }
            errorLog({
                message: 'OAuth state validation failed: no state in session',
                data: { hasSessionCookie },
            })
            res.redirect(
                `${frontendUrl}/?error=auth_failed&message=invalid_state`,
            )
            return
        }

        try {
            const stateBuffer = Buffer.from(state)
            const sessionStateBuffer = Buffer.from(sessionState)

            if (
                stateBuffer.length !== sessionStateBuffer.length ||
                !timingSafeEqual(stateBuffer, sessionStateBuffer)
            ) {
                errorLog({
                    message: 'OAuth state validation failed: state mismatch',
                })
                res.redirect(
                    `${frontendUrl}/?error=auth_failed&message=invalid_state`,
                )
                return
            }
        } catch (e) {
            errorLog({
                message: 'OAuth state validation failed: comparison error',
                error: e,
            })
            res.redirect(
                `${frontendUrl}/?error=auth_failed&message=invalid_state`,
            )
            return
        }

        delete req.session.oauthState

        if (!code || typeof code !== 'string') {
            res.redirect(`${frontendUrl}/?error=missing_code`)
            return
        }

        // The authorization code is a credential until it is exchanged, so
        // only the fact that one arrived is logged, never any of its value.
        debugLog({ message: 'Discord OAuth callback received' })

        const redirectUri = getOAuthRedirectUri(
            req,
            req.session.oauthRedirectUri,
        )
        const tokenData = await discordOAuthService.exchangeCodeForToken(
            code,
            redirectUri,
        )
        const userInfo = await discordOAuthService.getUserInfo(
            tokenData.access_token,
        )

        // The pre-login session id may have been set by someone else, so
        // the login gets a fresh one. The old session only held the OAuth
        // state and redirect uri, both already used above, so nothing is
        // carried over.
        await new Promise<void>((resolve, reject) => {
            req.session.regenerate((err) => {
                if (err) {
                    reject(err)
                    return
                }
                resolve()
            })
        })

        const sessionId = req.sessionID

        if (!sessionId) {
            res.redirect(`${frontendUrl}/?error=session_failed`)
            return
        }

        const expiresAt = Date.now() + tokenData.expires_in * 1000
        await sessionService.setSession(sessionId, {
            userId: userInfo.id,
            accessToken: tokenData.access_token,
            refreshToken: tokenData.refresh_token,
            user: userInfo,
            expiresAt,
        })

        req.session.authenticated = true
        req.session.userId = userInfo.id

        debugLog({
            message: 'User authenticated successfully',
            data: {
                userId: userInfo.id,
                sessionId,
                hasCookie: !!req.session.cookie,
            },
        })

        await new Promise<void>((resolve, reject) => {
            req.session.save((err) => {
                if (err) {
                    errorLog({ message: 'Error saving session:', error: err })
                    reject(err)
                    return
                }
                debugLog({
                    message: 'Session saved successfully',
                    data: {
                        sessionId,
                        cookieSet: !!res.getHeader('Set-Cookie'),
                    },
                })
                resolve()
            })
        })

        debugLog({
            message: 'Redirecting to frontend',
            data: {
                frontendUrl,
                sessionId,
                cookieSet: !!res.getHeader('Set-Cookie'),
            },
        })

        // Activation telemetry (#2471): counts logins per week; no raw
        // Discord user id, no other fields.
        telemetryLog('dashboard_login')

        res.redirect(`${frontendUrl}/?authenticated=true`)
    } catch (error) {
        errorLog({ message: 'Error in Discord OAuth callback:', error })
        const frontendUrl = getPrimaryFrontendUrl()
        res.redirect(
            `${frontendUrl}/?error=auth_failed&message=authentication_error`,
        )
    }
}
