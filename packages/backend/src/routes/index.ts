import type { Express, Request } from 'express'
import { setupAuthRoutes } from './auth'
import { setupToggleRoutes } from './toggles'
import { setupGuildRoutes } from './guilds'
import { setupManagementRoutes } from './management'
import { setupModerationRoutes } from './moderation'
import { setupLastFmRoutes } from './lastfm'
import { setupSpotifyRoutes } from './spotify'
import { setupGuildSettingsRoutes } from './guildSettings'
import { setupTrackHistoryRoutes } from './trackHistory'
import { setupRecapRoutes } from './recap'
import { setupWeekSettingsRoutes } from './weekSettings'
import { setupRecommendationsRoutes } from './recommendations'
import { setupTwitchRoutes } from './twitch'
import { setupLyricsRoutes } from './lyrics'
import { setupRolesRoutes } from './roles'
import { setupRoleGroupsRoutes } from './roleGroups'
import { setupRbacRoutes } from './rbac'
import { setupGuildAutomationRoutes } from './guildAutomation'
import { setupLevelsRoutes } from './levels'
import { setupMusicRoutes } from './music'
import { setupArtistsRoutes } from './artists'
import { setupTrackSearchRoutes } from './trackSearch'
import { setupInternalNotifyRoutes } from './internalNotify'
import { setupServiceGuildRoutes } from './serviceGuild'
import { setupServiceAnnounceRoutes } from './serviceAnnounce'
import { setupWebhookApiRoutes, setupWebhookPublicRoutes } from './webhooks'
import { setupAdminRoutes } from './admin'
import { apiLimiter, writeLimiter } from '../middleware/rateLimit'
import { requireAuth } from '../middleware/auth'
import {
    requireAdminViewer,
    requireMaintainer,
} from '../middleware/requireAdmin'
import { requireGuildModuleAccess } from '../middleware/guildAccess'
import { errorHandler } from '../middleware/errorHandler'
import { setupHealthRoutes } from './health'
import { setupMetricsRoute } from './metrics'
import { setupStatsRoutes } from './stats'
import { setupForumsRoutes } from './forums'
import { setupInviteRoute } from './invite'
import { setupCommunityRoute } from './community'
import { setupAddRoute } from './add'
import { setupSupportRoutes } from './support'
import { setupSecurityRoutes } from './security'
import { setupBatchJobRoutes } from './batchJobs'
import { setupPortraitRoutes } from './portrait'
import { setupAchievementRoutes } from './achievements'
import { isRolesManagePath } from './rolesManageGuard'

type GuildGuardConfig = {
    path: string
    module: Parameters<typeof requireGuildModuleAccess>[0]
    mode?: Parameters<typeof requireGuildModuleAccess>[1]
    /**
     * When true, this guard is skipped for the request (a different, more
     * specific guard, e.g. `/roles/manage`, is what should apply instead).
     * Without this, `/roles/manage/*` would be double-guarded again: the
     * broad `/roles` prefix still matches it too.
     */
    skip?: (req: Request) => boolean
}

const guildGuardConfigs: GuildGuardConfig[] = [
    { path: '/api/guilds/:guildId/moderation', module: 'moderation' },
    { path: '/api/guilds/:guildId/automod', module: 'moderation' },
    { path: '/api/guilds/:guildId/logs', module: 'moderation' },
    { path: '/api/guilds/:guildId/automessages', module: 'automation' },
    { path: '/api/guilds/:guildId/embeds', module: 'automation' },
    { path: '/api/guilds/:guildId/reaction-roles', module: 'automation' },
    {
        path: '/api/guilds/:guildId/roles',
        module: 'automation',
        skip: isRolesManagePath,
    },
    {
        path: '/api/guilds/:guildId/roles/manage',
        module: 'settings',
        mode: 'manage',
    },
    { path: '/api/guilds/:guildId/music', module: 'music' },
    { path: '/api/guilds/:guildId/twitch', module: 'integrations' },
    { path: '/api/guilds/:guildId/channels', module: 'integrations' },
    { path: '/api/guilds/:guildId/settings', module: 'settings' },
    { path: '/api/guilds/:guildId/modules', module: 'settings' },
    { path: '/api/guilds/:guildId/rbac', module: 'settings', mode: 'manage' },
    {
        path: '/api/guilds/:guildId/automation',
        module: 'settings',
        mode: 'manage',
    },
    { path: '/api/guilds/:guildId/levels', module: 'settings' },
    { path: '/api/guilds/:guildId/recommendations', module: 'settings' },
    // Same module as /reaction-roles: role groups feed the reaction-role
    // panels, and the dashboard lists the page under automation (#2453).
    { path: '/api/guilds/:guildId/role-groups', module: 'automation' },
    { path: '/api/guilds/:guildId/batch-jobs', module: 'moderation' },
]

const routeSetups = [
    setupAuthRoutes,
    setupToggleRoutes,
    setupGuildRoutes,
    setupManagementRoutes,
    setupModerationRoutes,
    setupLastFmRoutes,
    setupSpotifyRoutes,
    setupGuildSettingsRoutes,
    setupTrackHistoryRoutes,
    setupRecapRoutes,
    setupWeekSettingsRoutes,
    setupRecommendationsRoutes,
    setupTwitchRoutes,
    setupLyricsRoutes,
    setupRolesRoutes,
    setupRoleGroupsRoutes,
    setupRbacRoutes,
    setupGuildAutomationRoutes,
    setupLevelsRoutes,
    setupMusicRoutes,
    setupArtistsRoutes,
    setupTrackSearchRoutes,
    setupSupportRoutes,
    setupBatchJobRoutes,
    setupPortraitRoutes,
    setupAchievementRoutes,
]

export function setupRoutes(app: Express): void {
    // Routes mounted above the shared /api limiter carry their own limiter
    // (apiLimiter, writeLimiter or a stricter one). The service key and
    // webhook routes use writeLimiter, 30/min per IP, which also slows key
    // guessing. Keep it that way for any route added here; /metrics is the
    // one exception and is restricted at the network layer instead.
    setupInviteRoute(app)
    setupCommunityRoute(app)
    setupAddRoute(app)
    setupHealthRoutes(app)
    setupMetricsRoute(app)
    setupStatsRoutes(app)
    setupForumsRoutes(app)
    setupInternalNotifyRoutes(app)
    setupServiceGuildRoutes(app)
    setupServiceAnnounceRoutes(app)
    setupWebhookPublicRoutes(app)
    // Public, unauthenticated CSP report sink — registered before the shared
    // /api limiter/guards so it uses its own strict limiter (#1283).
    setupSecurityRoutes(app)
    app.use('/api/', apiLimiter)
    app.use('/api/admin', requireAuth, requireAdminViewer)
    // Maintainers may read the global toggles; writes stay developer-only (the
    // role gate lets non-developers through on GET/HEAD only).
    app.use('/api/toggles/global', requireAuth, requireMaintainer, writeLimiter)
    setupWebhookApiRoutes(app)
    setupAdminRoutes(app)

    for (const config of guildGuardConfigs) {
        const moduleCheck = config.mode
            ? requireGuildModuleAccess(config.module, config.mode)
            : requireGuildModuleAccess(config.module)

        const guard = config.skip
            ? (
                  req: Request,
                  res: Parameters<typeof moduleCheck>[1],
                  next: Parameters<typeof moduleCheck>[2],
              ) => (config.skip?.(req) ? next() : moduleCheck(req, res, next))
            : moduleCheck

        app.use(config.path, requireAuth, guard)
    }

    for (const setupRoute of routeSetups) {
        setupRoute(app)
    }

    app.use(errorHandler)
}
