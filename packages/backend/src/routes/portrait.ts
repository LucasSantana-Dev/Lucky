import type { Express, Response } from 'express'
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth'
import { apiLimiter } from '../middleware/rateLimit'
import { asyncHandler } from '../middleware/asyncHandler'
import { TOP_GG_VOTE_URL } from '@lucky/shared/constants'
import {
    MIN_PORTRAIT_PLAYS,
    renderPortrait,
} from '@lucky/shared/services/render/portraitCard'
import { portraitUnlockedUntil } from '@lucky/shared/services/render/portraitAccess'
import { portraitLanguage } from '@lucky/shared/services/render/portraitText'
import { errorLog, telemetryLog } from '@lucky/shared/utils'

/** A rendered card is reused for this long: rendering costs the sidecar ~1 s. */
const CACHE_MS = 10 * 60 * 1000
const MAX_CACHED = 200
const cache = new Map<string, { jpeg: Buffer; at: number }>()

/** Test hook. */
export function resetPortraitRouteCache(): void {
    cache.clear()
}

function cached(key: string, now: number): Buffer | null {
    const entry = cache.get(key)
    if (!entry || now - entry.at >= CACHE_MS) return null
    return entry.jpeg
}

function remember(key: string, jpeg: Buffer, now: number): void {
    for (const [k, entry] of cache) {
        if (now - entry.at >= CACHE_MS) cache.delete(k)
    }
    if (cache.size >= MAX_CACHED) {
        const oldest = cache.keys().next().value
        if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(key, { jpeg, at: now })
}

function renderEnabled(): boolean {
    const raw = process.env.RECAP_RENDER_ENABLED?.trim().toLowerCase()
    return raw !== 'false' && raw !== '0'
}

/**
 * The signed-in member's music portrait as a JPEG, the same card `/portrait`
 * sends in Discord. A top.gg vote in the last 12 hours unlocks it; otherwise
 * 403 with the vote link. 409 when there are too few requests to draw it.
 */
export function setupPortraitRoutes(app: Express): void {
    app.get(
        '/api/me/portrait',
        requireAuth,
        apiLimiter,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const user = req.user
            if (!user?.id) {
                res.status(401).json({ error: 'Not authenticated' })
                return
            }
            res.setHeader('Cache-Control', 'private, no-store')
            try {
                const until = await portraitUnlockedUntil(user.id)
                if (!until) {
                    telemetryLog('portrait', {
                        kind: 'locked',
                        surface: 'panel',
                    })
                    res.status(403).json({
                        error: 'locked',
                        voteUrl: TOP_GG_VOTE_URL,
                    })
                    return
                }
                const language = portraitLanguage(
                    typeof req.query.lang === 'string' ? req.query.lang : null,
                )
                const key = `${user.id}:${language}`
                const now = Date.now()
                let jpeg = cached(key, now)
                if (!jpeg) {
                    const result = await renderPortrait(
                        user.id,
                        user.globalName || user.username,
                        'panel',
                        language,
                        { renderEnabled: renderEnabled() },
                    )
                    if (!result.ok) {
                        telemetryLog('portrait', {
                            kind: result.reason,
                            surface: 'panel',
                        })
                        if (result.reason === 'not_enough') {
                            res.status(409).json({
                                error: 'not_enough',
                                plays: result.plays,
                                min: MIN_PORTRAIT_PLAYS,
                            })
                        } else {
                            res.status(503).json({ error: 'unavailable' })
                        }
                        return
                    }
                    jpeg = result.jpeg
                    remember(key, jpeg, now)
                    telemetryLog('portrait', {
                        kind: 'rendered',
                        surface: 'panel',
                    })
                }
                res.setHeader('X-Portrait-Unlocked-Until', until.toISOString())
                res.type('image/jpeg').send(jpeg)
            } catch (error) {
                errorLog({ message: 'portrait route failed', error })
                res.status(500).json({ error: 'Failed to load portrait' })
            }
        }),
    )
}
