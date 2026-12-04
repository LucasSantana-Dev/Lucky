import type { Express, Request, Response } from 'express'
import { infoLog } from '@lucky/shared/utils'
import { logAndSwallow } from '@lucky/shared/utils/error'
import { SUPPORT_SERVER_INVITE_URL } from '@lucky/shared/constants'
import { apiLimiter } from '../middleware/rateLimit'

// The support server invite is a plain discord.gg link, so nobody could tell
// how many people clicked it from /help or the recap (read 2026-12-04: one
// active member). This route logs the click with its utm_* fields and then
// redirects to the invite. Only the log line is kept: Sentry is where the
// weekly reports already read clicks and joins.

const MAX_FIELD_LENGTH = 100

function utm(value: unknown): string | undefined {
    const first: unknown = Array.isArray(value)
        ? (value as unknown[])[0]
        : value
    return typeof first === 'string'
        ? first.slice(0, MAX_FIELD_LENGTH)
        : undefined
}

export function setupCommunityRoute(app: Express): void {
    app.get('/community', apiLimiter, (req: Request, res: Response) => {
        try {
            infoLog({
                message: '[community] click',
                data: {
                    utm_source: utm(req.query.utm_source),
                    utm_medium: utm(req.query.utm_medium),
                },
            })
        } catch (err) {
            logAndSwallow(err, 'community.infoLog')
        }
        res.redirect(302, SUPPORT_SERVER_INVITE_URL)
    })
}
