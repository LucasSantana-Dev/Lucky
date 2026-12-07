import type { Express, NextFunction, Request, Response } from 'express'
import { featureToggleService } from '@lucky/shared/services'
import { warnLog } from '@lucky/shared/utils'

/**
 * Server management API (moderation, automod, logs, auto messages, embeds,
 * reaction roles, roles, role groups, Twitch, levels, batch jobs and server
 * automation). It is being retired: 0 uses in 30 days (2026-12-06 review,
 * reports/2026-12-06-simplificacao.md). With the global MANAGEMENT_SUITE flag
 * off every route below answers 404, as if it did not exist; the flag can be
 * switched back on in /admin/flags while the code still exists.
 */
const MANAGEMENT_GUILD_SEGMENTS = [
    'moderation',
    'automod',
    'logs',
    'automessages',
    'embeds',
    'reaction-roles',
    'roles',
    'role-groups',
    'twitch',
    'levels',
    'batch-jobs',
    'automation',
]

const MANAGEMENT_PATH = new RegExp(
    `^/api/(?:guilds/[^/]+/(?:${MANAGEMENT_GUILD_SEGMENTS.join('|')})|twitch)(?:/|$)`,
    // Express routing is case-insensitive by default, so the gate must be too.
    'i',
)

export function isManagementSuitePath(path: string): boolean {
    // Collapse repeated slashes so `//api//guilds/1/logs` cannot slip past.
    return MANAGEMENT_PATH.test(path.replace(/\/{2,}/g, '/'))
}

async function isManagementSuiteOn(): Promise<boolean> {
    try {
        return await featureToggleService.isEnabledGlobal('MANAGEMENT_SUITE')
    } catch (error) {
        warnLog({
            message: 'Failed to read MANAGEMENT_SUITE; treating it as off',
            error,
        })
        return false
    }
}

export function setupManagementSuiteGate(app: Express): void {
    app.use(async (req: Request, res: Response, next: NextFunction) => {
        if (!isManagementSuitePath(req.path)) {
            next()
            return
        }
        if (await isManagementSuiteOn()) {
            next()
            return
        }
        res.status(404).json({ error: 'Not found' })
    })
}
