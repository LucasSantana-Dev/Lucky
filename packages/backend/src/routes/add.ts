import { isLinkCrawler, recordInviteClick } from './invite'
import type { Express, Request, Response } from 'express'
import { infoLog } from '@lucky/shared/utils'
import { logAndSwallow } from '@lucky/shared/utils/error'
import { buildBotAddUrl, normalizeLandingSource } from '@lucky/shared/constants'
import { apiLimiter } from '../middleware/rateLimit'
import { getOAuthRedirectUri } from '../utils/oauthRedirectUri'

/**
 * Landing "Add to Discord" target (#2750). Redirects to the canonical bot add
 * URL (same permissions as /invite) with `state=src.<source>.<clickId|untracked>` and the existing
 * OAuth redirect URI. The source is validated against the shared allowlist;
 * the redirect target is always Discord, never user supplied.
 */
export function setupAddRoute(app: Express): void {
    app.get('/api/add', apiLimiter, async (req: Request, res: Response) => {
        const source = normalizeLandingSource(req.query.source)

        const clickId = isLinkCrawler(req.get('user-agent'))
            ? undefined
            : await recordInviteClick({ utm_source: source })
        try {
            infoLog({ message: '[add] click', data: { source } })
        } catch (err) {
            logAndSwallow(err, 'add.infoLog')
        }

        res.redirect(
            302,
            buildBotAddUrl(
                source,
                getOAuthRedirectUri(req),
                undefined,
                clickId ?? 'untracked',
            ),
        )
    })
}
