import type { Express, Response } from 'express'
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth'
import { requireAdmin } from '../middleware/requireAdmin'
import { asyncHandler } from '../middleware/asyncHandler'
import { guildService } from '../services/GuildService'
import { readLiveSessions, readRecentErrors } from '../services/operations'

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
        requireAdmin,
        asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
            const [live, errors] = await Promise.all([
                readLiveSessions(),
                readRecentErrors(),
            ])
            res.set('Cache-Control', 'no-store')
            res.json({ live, errors })
        }),
    )
}
