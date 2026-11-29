import type { Express, Response } from 'express'
import { z } from 'zod'
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth'
import { apiLimiter } from '../middleware/rateLimit'
import { validateQuery } from '../middleware/validate'
import { asyncHandler } from '../middleware/asyncHandler'
import { suggestTracks } from '../services/trackSearch'

const searchQuery = z.object({
    q: z.string().trim().min(1, 'Search query is required').max(200),
})

export function setupTrackSearchRoutes(app: Express): void {
    // Songs for the dashboard search box, offered while the person types.
    app.get(
        '/api/music/search',
        apiLimiter,
        requireAuth,
        validateQuery(searchQuery),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const q = typeof req.query.q === 'string' ? req.query.q : ''
            res.json({ tracks: await suggestTracks(q) })
        }),
    )
}
