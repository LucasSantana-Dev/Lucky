import type { Express, Response } from 'express'
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth'
import { requireGuildModuleAccess } from '../middleware/guildAccess'
import { validateParams } from '../middleware/validate'
import { asyncHandler } from '../middleware/asyncHandler'
import { managementSchemas as s } from '../schemas/management'
import { getWeeklyRecap } from '@lucky/shared/services'
import {
    latestRecapBoundary,
    nextRecapBoundary,
} from '@lucky/shared/services/recapTiming'
import { getPrismaClient } from '@lucky/shared/utils'
import { paramToString as p } from '../utils/paramCoerce'

/**
 * Read-only view of a guild's weekly recap for the dashboard: where it posts,
 * when the next one goes out, and the week so far. The /recap command and the
 * scheduler stay the only writers of the recap columns (#2678).
 */
export function setupRecapRoutes(app: Express): void {
    app.get(
        '/api/guilds/:guildId/music/recap',
        requireAuth,
        requireGuildModuleAccess('music', 'view'),
        validateParams(s.guildIdParam),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = p(req.params.guildId)
            const now = new Date()
            const weekStart = latestRecapBoundary(now)
            const [row, week] = await Promise.all([
                getPrismaClient().guildSettings.findUnique({
                    where: { guildId },
                    select: {
                        recapChannelId: true,
                        recapLastPostedAt: true,
                        recapYearPostedFor: true,
                        stayConnected: true,
                    },
                }),
                getWeeklyRecap(guildId, weekStart, now),
            ])
            const channelId = row?.recapChannelId ?? null
            const closesAt = nextRecapBoundary(now).toISOString()
            res.json({
                channelId,
                lastPostedAt: row?.recapLastPostedAt?.toISOString() ?? null,
                nextPostAt: channelId ? closesAt : null,
                yearPostedFor: row?.recapYearPostedFor ?? null,
                stayConnected: row?.stayConnected ?? false,
                week: {
                    from: week.from,
                    to: week.to,
                    closesAt,
                    plays: week.plays,
                    listenedSeconds: week.listenedSeconds,
                    topTracks: week.topTracks,
                    topArtists: week.topArtists,
                },
            })
        }),
    )
}
