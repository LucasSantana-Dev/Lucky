import type { Express, Request, Response } from 'express'
import { randomBytes } from 'node:crypto'
import { getPrismaClient, infoLog } from '@lucky/shared/utils'
import { logAndSwallow, logAndWarn } from '@lucky/shared/utils/error'
import { buildBotAddUrl } from '@lucky/shared/constants'
import { apiLimiter } from '../middleware/rateLimit'
import { getOAuthRedirectUri } from '../utils/oauthRedirectUri'

// Permissions come from the shared invite URL (#1894, #1923). The redirect
// goes through the add flow (#2750), so `utm_source` survives the Discord
// OAuth as `state=src.<source>.<clickId>`: the callback records where the
// guild came from and links the guild to this click's row. Sources off the
// allowlist are stored as `unknown`.

// Stored values are capped so a crafted link cannot write large rows.
const MAX_FIELD_LENGTH = 100

// A repeated key arrives as an array. Keep the first value: discordbotlist
// appends its own `utm_source=discordbotlist.com` after the listing's link,
// which turned every click from that listing into `unknown`.
function toUtmString(value: unknown): string | undefined {
    const first: unknown = Array.isArray(value)
        ? (value as unknown[])[0]
        : value
    return typeof first === 'string' ? first : undefined
}

function cap(value: string | undefined): string | null {
    return value ? value.slice(0, MAX_FIELD_LENGTH) : null
}

/** Host of the Referer header, or null. Never the path or query. */
export function referrerHostOf(referer: string | undefined): string | null {
    if (!referer) return null
    try {
        return cap(new URL(referer).hostname || undefined)
    } catch {
        return null
    }
}

/** Short random id: the invite_clicks row id and the state's click id. */
export function newInviteClickId(): string {
    return randomBytes(9).toString('base64url')
}

type InviteClickFields = {
    clickId: string
    utm_source?: string
    utm_medium?: string
    utm_campaign?: string
    utm_content?: string
    referer?: string
}

// A lost click is logged at warn (prod runs without debug). The guard keeps a
// throwing log sink from turning into an unhandled rejection.
function reportClickFailure(err: unknown): void {
    try {
        logAndWarn(err, 'invite.recordClick')
    } catch {
        // Logging failed too; the redirect is already sent, nothing else to do.
    }
}

// Fire-and-forget (obs P4, #2395): the redirect never waits on this write and
// a failure only logs.
function recordInviteClick(fields: InviteClickFields): void {
    try {
        getPrismaClient()
            .inviteClick.create({
                data: {
                    id: fields.clickId,
                    utmSource: cap(fields.utm_source),
                    utmMedium: cap(fields.utm_medium),
                    utmCampaign: cap(fields.utm_campaign),
                    utmContent: cap(fields.utm_content),
                    referrerHost: referrerHostOf(fields.referer),
                },
            })
            .catch(reportClickFailure)
    } catch (err) {
        reportClickFailure(err)
    }
}

export function setupInviteRoute(app: Express): void {
    app.get('/invite', apiLimiter, (req: Request, res: Response) => {
        const utm_source = toUtmString(req.query.utm_source)
        const utm_medium = toUtmString(req.query.utm_medium)
        const utm_campaign = toUtmString(req.query.utm_campaign)
        const utm_content = toUtmString(req.query.utm_content)
        const clickId = newInviteClickId()

        try {
            infoLog({
                message: '[invite] click',
                data: {
                    clickId,
                    utm_source,
                    utm_medium,
                    utm_campaign,
                    utm_content,
                },
            })
        } catch (err) {
            logAndSwallow(err, 'invite.infoLog')
        }

        res.redirect(
            302,
            buildBotAddUrl(
                utm_source,
                getOAuthRedirectUri(req),
                undefined,
                clickId,
            ),
        )

        recordInviteClick({
            clickId,
            utm_source,
            utm_medium,
            utm_campaign,
            utm_content,
            referer: req.get('referer'),
        })
    })
}
