import type { Express, Response } from 'express'
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth'
import { asyncHandler } from '../middleware/asyncHandler'
import {
    achievementText,
    getAchievements,
} from '@lucky/shared/services/achievements/index'
import { portraitLanguage } from '@lucky/shared/services/render/portraitText'
import { errorLog } from '@lucky/shared/utils'

/**
 * The signed-in member's earned achievements, with their names in the
 * requested language, the same words `/portrait` shows in Discord. Free for
 * everyone: the top.gg vote does not gate it. Only earned badges come back,
 * so the page never shows a to-do list.
 */
export function setupAchievementRoutes(app: Express): void {
    app.get(
        '/api/me/achievements',
        // The shared /api limiter already covers this route.
        requireAuth,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const user = req.user
            if (!user?.id) {
                res.status(401).json({ error: 'Not authenticated' })
                return
            }
            res.setHeader('Cache-Control', 'private, no-store')
            try {
                const language = portraitLanguage(
                    typeof req.query.lang === 'string' ? req.query.lang : null,
                )
                const text = achievementText(language)
                const achievements = (await getAchievements(user.id))
                    .filter((a) => a.earned)
                    .map((a) => ({
                        key: a.key,
                        ...text.items[a.key],
                        earnedAt: a.earnedAt?.toISOString() ?? null,
                    }))
                res.json({ heading: text.heading, achievements })
            } catch (error) {
                errorLog({ message: 'achievements route failed', error })
                res.status(500).json({ error: 'Failed to load achievements' })
            }
        }),
    )
}
