import type { Express, Response } from 'express'
import type { AuthenticatedRequest } from '../middleware/auth'
import { requireGuildModuleAccess } from '../middleware/guildAccess'
import { validateBody, validateParams } from '../middleware/validate'
import { writeLimiter } from '../middleware/rateLimit'
import { asyncHandler } from '../middleware/asyncHandler'
import { AppError } from '../errors/AppError'
import { managementSchemas as s } from '../schemas/management'
import {
    guildAutomationService,
    validateGuildAutomationManifest,
} from '@lucky/shared/services'
import { guildAutomationUsageTotal } from '../utils/prometheus'
import { infoLog } from '@lucky/shared/utils'
import { paramToString as p } from '../utils/paramCoerce'
import { assertCanWriteManifestRoles } from './roleGrantGuard'

function requireUserId(req: AuthenticatedRequest): string {
    if (!req.userId) {
        throw AppError.unauthorized()
    }

    return req.userId
}

/**
 * Records a Guild Automation usage attempt (per-guild, non-PII): increments the
 * Prometheus counter and logs operation + guildId only. Called right after auth,
 * before body validation, so attempts that later fail validation are still counted
 * (unauthenticated 401s are not — those aren't real demand). Usage demand is the
 * input the freeze-gate decision needs. The bot's `/guildconfig` command increments
 * a matching counter (packages/bot/.../monitoring/prometheus.ts) so the demand
 * signal spans both surfaces; sum the two at decision time.
 */
function recordAutomationUsage(
    operation: 'plan' | 'apply' | 'reconcile',
    guildId: string,
): void {
    guildAutomationUsageTotal.inc({ operation })
    infoLog({ message: 'Guild Automation usage', data: { operation, guildId } })
}

export function setupGuildAutomationRoutes(app: Express): void {
    app.get(
        '/api/guilds/:guildId/automation/manifest',
        requireGuildModuleAccess('settings', 'view'),
        validateParams(s.guildIdParam),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = p(req.params.guildId)
            const manifest = await guildAutomationService.getManifest(guildId)

            if (!manifest) {
                res.status(404).json({ error: 'Automation manifest not found' })
                return
            }

            res.json(manifest)
        }),
    )

    app.put(
        '/api/guilds/:guildId/automation/manifest',
        requireGuildModuleAccess('settings', 'manage'),
        writeLimiter,
        validateParams(s.guildIdParam),
        validateBody(s.guildAutomationManifestBody),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = p(req.params.guildId)
            const userId = requireUserId(req)
            const manifest = validateGuildAutomationManifest(req.body)
            // Applying the manifest edits live roles and dashboard access, so
            // saving it needs the same rights as making those edits directly.
            if (manifest.commandaccess && !req.guildContext?.canManageRbac) {
                throw AppError.forbidden(
                    'RBAC can only be managed by server administrators',
                )
            }
            await assertCanWriteManifestRoles(
                req,
                guildId,
                manifest.roles?.roles ?? [],
            )
            const saved = await guildAutomationService.saveManifest(
                guildId,
                manifest,
                { createdBy: userId },
            )

            res.json({
                guildId: saved.guildId,
                version: saved.version,
                updatedAt: saved.updatedAt,
            })
        }),
    )

    app.post(
        '/api/guilds/:guildId/automation/capture',
        requireGuildModuleAccess('settings', 'manage'),
        writeLimiter,
        validateParams(s.guildIdParam),
        validateBody(s.guildAutomationManifestBody),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = p(req.params.guildId)
            const userId = requireUserId(req)
            const captured = validateGuildAutomationManifest(req.body)
            const result = await guildAutomationService.recordCapture(
                guildId,
                captured,
                userId,
            )

            res.status(201).json(result)
        }),
    )

    app.post(
        '/api/guilds/:guildId/automation/plan',
        requireGuildModuleAccess('settings', 'manage'),
        writeLimiter,
        validateParams(s.guildIdParam),
        validateBody(s.guildAutomationRunBody),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = p(req.params.guildId)
            const userId = requireUserId(req)
            recordAutomationUsage('plan', guildId)
            const body = s.guildAutomationRunBody.parse(req.body)
            const actualState = body.actualState
                ? validateGuildAutomationManifest(body.actualState)
                : undefined
            const plan = await guildAutomationService.createPlan(guildId, {
                actualState,
                initiatedBy: userId,
                runType: 'plan',
            })

            res.json(plan)
        }),
    )

    app.post(
        '/api/guilds/:guildId/automation/apply',
        requireGuildModuleAccess('settings', 'manage'),
        writeLimiter,
        validateParams(s.guildIdParam),
        validateBody(s.guildAutomationRunBody),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = p(req.params.guildId)
            const userId = requireUserId(req)
            recordAutomationUsage('apply', guildId)
            const body = s.guildAutomationRunBody.parse(req.body)
            const actualState = body.actualState
                ? validateGuildAutomationManifest(body.actualState)
                : undefined
            const result = await guildAutomationService.createApplyRun(
                guildId,
                {
                    actualState,
                    initiatedBy: userId,
                    allowProtected: body.allowProtected === true,
                    runType: 'apply',
                },
            )

            res.json(result)
        }),
    )

    app.post(
        '/api/guilds/:guildId/automation/reconcile',
        requireGuildModuleAccess('settings', 'manage'),
        writeLimiter,
        validateParams(s.guildIdParam),
        validateBody(s.guildAutomationRunBody),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = p(req.params.guildId)
            const userId = requireUserId(req)
            recordAutomationUsage('reconcile', guildId)
            const body = s.guildAutomationRunBody.parse(req.body)
            const actualState = body.actualState
                ? validateGuildAutomationManifest(body.actualState)
                : undefined
            const result = await guildAutomationService.createApplyRun(
                guildId,
                {
                    actualState,
                    initiatedBy: userId,
                    allowProtected: body.allowProtected === true,
                    runType: 'reconcile',
                },
            )

            res.json(result)
        }),
    )

    app.get(
        '/api/guilds/:guildId/automation/status',
        requireGuildModuleAccess('settings', 'view'),
        validateParams(s.guildIdParam),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = p(req.params.guildId)
            const [status, runs] = await Promise.all([
                guildAutomationService.getStatus(guildId),
                guildAutomationService.listRuns(guildId),
            ])

            res.json({ status, runs })
        }),
    )

    app.post(
        '/api/guilds/:guildId/automation/cutover',
        requireGuildModuleAccess('settings', 'manage'),
        writeLimiter,
        validateParams(s.guildIdParam),
        validateBody(s.guildAutomationRunBody),
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const guildId = p(req.params.guildId)
            const userId = requireUserId(req)
            const body = s.guildAutomationRunBody.parse(req.body)
            const result = await guildAutomationService.runCutover(guildId, {
                initiatedBy: userId,
                completeChecklist: body.completeChecklist === true,
            })

            res.json(result)
        }),
    )
}
