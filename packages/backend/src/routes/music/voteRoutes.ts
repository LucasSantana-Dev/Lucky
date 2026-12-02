import type { Express, Response } from 'express'
import { z } from 'zod'
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth'
import { requireGuildModuleAccess } from '../../middleware/guildAccess'
import { asyncHandler } from '../../middleware/asyncHandler'
import { validateParams } from '../../middleware/validate'
import { AppError } from '../../errors/AppError'
import { snowflakeId } from '../../schemas/common'
import { musicControlService } from '@lucky/shared/services'
import { param, buildCommand } from './helpers'

const trackVoteParams = z.object({
    guildId: snowflakeId,
    trackId: z.string().min(1).max(128),
})

const voteBodySchema = z.object({
    /** null takes the vote back. */
    vote: z.enum(['like', 'dislike']).nullable(),
    /** Also "More of / Less of" the track's artist, like the Discord reply. */
    artist: z.boolean().optional(),
})

function requireUserId(req: AuthenticatedRequest): string {
    if (!req.userId) throw AppError.unauthorized()
    return req.userId
}

/**
 * 👍/👎 on a track from the dashboard player. A vote is personal and does
 * not change the queue, so viewing the music module is enough. The bot
 * writes it (same rows as the Discord thumbs), so this only forwards.
 */
export function setupVoteRoutes(app: Express): void {
    const path = '/api/guilds/:guildId/music/tracks/:trackId/vote'

    app.get(
        path,
        requireAuth,
        requireGuildModuleAccess('music', 'view'),
        validateParams(trackVoteParams),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = param(req.params.guildId)
            const userId = requireUserId(req)
            res.json(
                await musicControlService.sendCommand(
                    buildCommand(guildId, userId, 'track_vote', {
                        trackId: param(req.params.trackId),
                    }),
                ),
            )
        }),
    )

    app.put(
        path,
        requireAuth,
        requireGuildModuleAccess('music', 'view'),
        validateParams(trackVoteParams),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = param(req.params.guildId)
            const userId = requireUserId(req)
            const body = voteBodySchema.safeParse(req.body)
            if (!body.success) {
                throw AppError.badRequest('vote must be like, dislike or null')
            }
            if (body.data.artist && body.data.vote === null) {
                throw AppError.badRequest('artist needs a like or dislike')
            }
            res.json(
                await musicControlService.sendCommand(
                    buildCommand(guildId, userId, 'track_vote', {
                        trackId: param(req.params.trackId),
                        vote: body.data.vote,
                        ...(body.data.artist ? { artist: true } : {}),
                        username: req.user?.username ?? '',
                    }),
                ),
            )
        }),
    )
}
