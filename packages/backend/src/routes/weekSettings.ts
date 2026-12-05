import type { Express, Response } from 'express'
import { z } from 'zod'
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth'
import { requireGuildModuleAccess } from '../middleware/guildAccess'
import { validateParams } from '../middleware/validate'
import { asyncHandler } from '../middleware/asyncHandler'
import { managementSchemas as s } from '../schemas/management'
import { AppError } from '../errors/AppError'
import {
    musicControlService,
    type MusicCommandResult,
} from '@lucky/shared/services'
import { paramToString as p } from '../utils/paramCoerce'
import { buildCommand } from './music/helpers'
import { assertChannelInGuild } from '../utils/assertChannelInGuild'

const RECAP_CHANNEL_TYPES: readonly number[] = [0, 2]

const stayConnectedBody = z.object({ enabled: z.boolean() })
const recapChannelBody = z.object({
    channelId: z.string().regex(/^\d{17,20}$/),
})

/** Bot answers that mean the request itself is wrong, not the bot. */
const CHANNEL_ERRORS = new Set([
    'missing_channel',
    'unsupported_channel_type',
    'missing_permissions',
])

/**
 * Turns a bot answer into the HTTP reply. The bot being away (offline,
 * restarting, Redis down) is a 503 the page can explain; a channel Lucky
 * cannot post in is a 400 carrying the reason.
 */
function sendResult(res: Response, result: MusicCommandResult): void {
    if (result.success) {
        res.json(result.data ?? {})
        return
    }
    const reason = result.error ?? 'unknown'
    if (CHANNEL_ERRORS.has(reason)) {
        throw AppError.badRequest('Recap channel unusable', { reason })
    }
    throw AppError.serviceUnavailable('Bot unavailable')
}

function requireUserId(req: AuthenticatedRequest): string {
    if (!req.userId) throw AppError.unauthorized()
    return req.userId
}

/**
 * Dashboard writes for the server's week page: 24/7 mode and the weekly
 * recap. They are forwarded to the bot, like the web player's commands, so a
 * queue that is playing follows 24/7 at once and the recap keeps the bot as
 * its only writer (#2678). Server settings, like /247 and /recap which need
 * Manage Server: a member also needs settings access, not only music.
 */
export function setupWeekSettingsRoutes(app: Express): void {
    const guards = [
        requireAuth,
        requireGuildModuleAccess('music', 'manage'),
        requireGuildModuleAccess('settings', 'manage'),
        validateParams(s.guildIdParam),
    ]

    app.put(
        '/api/guilds/:guildId/music/stay-connected',
        ...guards,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const body = stayConnectedBody.safeParse(req.body)
            if (!body.success) throw AppError.badRequest('enabled is required')
            const cmd = buildCommand(
                p(req.params.guildId),
                requireUserId(req),
                'stay_connected',
                { enabled: body.data.enabled },
            )
            sendResult(res, await musicControlService.sendCommand(cmd))
        }),
    )

    app.put(
        '/api/guilds/:guildId/music/recap/channel',
        ...guards,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const body = recapChannelBody.safeParse(req.body)
            if (!body.success)
                throw AppError.badRequest('channelId is required')
            // The recap posts to text or voice channels (bot: resolveRecapChannel).
            await assertChannelInGuild(
                p(req.params.guildId),
                body.data.channelId,
                RECAP_CHANNEL_TYPES,
            )
            const cmd = buildCommand(
                p(req.params.guildId),
                requireUserId(req),
                'recap_channel',
                { channelId: body.data.channelId },
            )
            sendResult(res, await musicControlService.sendCommand(cmd))
        }),
    )

    app.delete(
        '/api/guilds/:guildId/music/recap/channel',
        ...guards,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const cmd = buildCommand(
                p(req.params.guildId),
                requireUserId(req),
                'recap_off',
            )
            sendResult(res, await musicControlService.sendCommand(cmd))
        }),
    )
}
