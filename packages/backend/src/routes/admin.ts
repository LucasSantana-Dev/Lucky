import type { Express, Response } from 'express'
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth'
import {
    requireAdmin,
    requireAdminViewer,
    requireMaintainer,
} from '../middleware/requireAdmin'

import { asyncHandler } from '../middleware/asyncHandler'
import { guildService } from '../services/GuildService'
import { readLiveSessions, readRecentErrors } from '../services/operations'
import { AppError } from '../errors/AppError'
import { guildIdParam } from '../schemas/common'
import { adminMetrics, parseAdminQuery } from '../services/adminMetrics'

export interface AdminGuildSummary {
    id: string
    name: string
    iconUrl: string | null
    memberCount: number | null
    textChannelCount: number | null
    voiceChannelCount: number | null
    roleCount: number | null
}

export function setupAdminRoutes(app: Express): void {
    app.get(
        '/api/admin/guilds',
        requireAuth,
        requireAdmin,
        asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
            const summaries = await guildService.getAllBotGuilds()
            res.json({ guilds: summaries })
        }),
    )

    // Operations: read-only view of what is happening now (live music
    // sessions from the bot, recent errors from the configured tracker).
    app.get(
        '/api/admin/operations',
        requireAuth,
        requireAdminViewer,
        asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
            const [live, errors] = await Promise.all([
                readLiveSessions(),
                readRecentErrors(),
            ])
            res.set('Cache-Control', 'no-store')
            res.json({ live, errors })
        }),
    )

    // Metric endpoints: read-only, never cached by the browser (the service
    // keeps a 60 s in-memory copy). Access tiers: support sees overview and
    // servers, maintainers also commands, acquisition and system, developers
    // everything.
    app.get(
        '/api/admin/overview',
        requireAuth,
        requireAdminViewer,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const { period, scope } = parseAdminQuery(req.query)
            const body = await adminMetrics.overview(period, scope)
            res.set('Cache-Control', 'no-store')
            res.json(body)
        }),
    )

    app.get(
        '/api/admin/servers',
        requireAuth,
        requireAdminViewer,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const { period, scope } = parseAdminQuery(req.query)
            const body = await adminMetrics.servers(period, scope)
            res.set('Cache-Control', 'no-store')
            res.json(body)
        }),
    )

    app.get(
        '/api/admin/servers/:guildId',
        requireAuth,
        requireAdminViewer,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const params = guildIdParam.safeParse(req.params)
            if (!params.success) {
                throw AppError.badRequest('Invalid guild id')
            }
            const { period, scope } = parseAdminQuery(req.query)
            const body = await adminMetrics.serverDetail(
                params.data.guildId,
                period,
                scope,
            )
            res.set('Cache-Control', 'no-store')
            res.json(body)
        }),
    )

    app.get(
        '/api/admin/commands',
        requireAuth,
        requireMaintainer,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const { period, scope } = parseAdminQuery(req.query)
            const body = await adminMetrics.commands(period, scope)
            res.set('Cache-Control', 'no-store')
            res.json(body)
        }),
    )

    app.get(
        '/api/admin/acquisition',
        requireAuth,
        requireMaintainer,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const { period, scope } = parseAdminQuery(req.query)
            const body = await adminMetrics.acquisition(period, scope)
            res.set('Cache-Control', 'no-store')
            res.json(body)
        }),
    )

    app.get(
        '/api/admin/system',
        requireAuth,
        requireMaintainer,
        asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
            const body = await adminMetrics.system()
            res.set('Cache-Control', 'no-store')
            res.json(body)
        }),
    )
}
