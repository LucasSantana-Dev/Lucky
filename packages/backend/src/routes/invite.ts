import type { Express, Request, Response } from 'express'
import { randomBytes } from 'node:crypto'
import { getPrismaClient, infoLog } from '@lucky/shared/utils'
import { logAndSwallow, logAndWarn } from '@lucky/shared/utils/error'
import { buildBotAddUrl, normalizeLandingSource } from '@lucky/shared/constants'
import { INVITE_ATTEMPT_VERSION } from '../services/guildJoinSourceService'
import { apiLimiter } from '../middleware/rateLimit'
import { getOAuthRedirectUri } from '../utils/oauthRedirectUri'
import {
    bridgeLanguage,
    isMetaInAppBrowser,
    renderInviteBridge,
} from './inviteBridge'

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
        // Logging failed too; OAuth must still proceed.
    }
}

// Only expose a claimable state after INSERT commits. A slow database
// must not strand the browser. Late writes remain unlinked.
export async function recordInviteClick(
    fields: InviteClickFields,
): Promise<string | undefined> {
    const clickId = newInviteClickId()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
        const insert = getPrismaClient()
            .inviteClick.create({
                data: {
                    id: clickId,
                    attemptVersion: INVITE_ATTEMPT_VERSION,
                    utmSource: fields.utm_source
                        ? normalizeLandingSource(fields.utm_source)
                        : null,
                    utmMedium: cap(fields.utm_medium),
                    utmCampaign: cap(fields.utm_campaign),
                    utmContent: cap(fields.utm_content),
                    referrerHost: referrerHostOf(fields.referer),
                },
            })
            .then(() => clickId)
        return await Promise.race([
            insert,
            new Promise<never>((_, reject) => {
                timer = setTimeout(
                    () => reject(new Error('Invite insert timed out')),
                    300,
                )
            }),
        ])
    } catch (err) {
        reportClickFailure(err)
        return undefined
    } finally {
        clearTimeout(timer)
    }
}

// The link the bridge page offers to pass to a server admin: same origin as
// the OAuth callback, `utm_medium=share` so those clicks read apart from the
// ad's own, and the ad's campaign kept for attribution.
export function buildShareUrl(
    redirectUri: string,
    utmCampaign: string | undefined,
): string {
    const url = new URL('/invite', new URL(redirectUri).origin)
    url.searchParams.set('utm_source', 'meta')
    url.searchParams.set('utm_medium', 'share')
    if (utmCampaign)
        url.searchParams.set('utm_campaign', cap(utmCampaign) ?? '')
    return url.toString()
}

// Link-preview and ad-review crawlers open the ad URL many times when an ad
// is saved or published (Meta opened it ~100 times per edit on 18/12).
// They are not people, so they must not count as invite clicks.
const LINK_CRAWLER_UA =
    /facebookexternalhit|facebot|meta-external(agent|fetcher)|adsbot|googlebot|bingbot|twitterbot|discordbot|slackbot|telegrambot|linkedinbot|whatsapp/i

export function isLinkCrawler(userAgent: string | undefined): boolean {
    return LINK_CRAWLER_UA.test(userAgent ?? '')
}

export function setupInviteRoute(app: Express): void {
    app.get('/invite', apiLimiter, async (req: Request, res: Response) => {
        const utm_source = toUtmString(req.query.utm_source)
        const utm_medium = toUtmString(req.query.utm_medium)
        const utm_campaign = toUtmString(req.query.utm_campaign)
        const utm_content = toUtmString(req.query.utm_content)
        const userAgent = req.get('user-agent')
        const crawler = isLinkCrawler(userAgent)
        const clickId = crawler
            ? undefined
            : await recordInviteClick({
                  utm_source,
                  utm_medium,
                  utm_campaign,
                  utm_content,
                  referer: req.get('referer'),
              })

        try {
            infoLog({
                message: '[invite] click',
                data: {
                    tracked: Boolean(clickId),
                    utm_source,
                    utm_medium,
                    utm_campaign,
                    utm_content,
                    inAppBrowser: isMetaInAppBrowser(userAgent),
                    crawler,
                },
            })
        } catch (err) {
            logAndSwallow(err, 'invite.infoLog')
        }

        const redirectUri = getOAuthRedirectUri(req)
        const authorizeUrl = buildBotAddUrl(
            utm_source,
            redirectUri,
            undefined,
            clickId ?? 'untracked',
        )

        if (isMetaInAppBrowser(userAgent)) {
            res.status(200)
                .type('html')
                .set('Cache-Control', 'no-store')
                .send(
                    renderInviteBridge({
                        authorizeUrl,
                        shareUrl: buildShareUrl(redirectUri, utm_campaign),
                        language: bridgeLanguage(
                            utm_campaign,
                            req.get('accept-language'),
                        ),
                        isAndroid: /Android/i.test(userAgent ?? ''),
                    }),
                )
        } else {
            res.redirect(302, authorizeUrl)
        }
    })
}
