import type { AuthenticatedRequest } from '../middleware/auth'
import { AppError } from '../errors/AppError'
import { warnLog } from '@lucky/shared/utils'
import { guildService } from '../services/GuildService'
import type { GuildRoleManage } from '../services/RoleService'
import {
    assertCanManageRoles,
    assertRequestedPermissionsWithinGrant,
    assertRoleHierarchyAllowed,
    type RoleGuardContext,
} from './roleEscalationGuard'

// /roles/manage/* is only reachable behind the settings:manage guard in
// routes/index.ts, which always populates req.guildContext before these
// handlers run. Failing closed here (rather than assuming it is set) covers
// the case where that invariant is ever broken (#2451).
export function requireGuildContext(
    req: AuthenticatedRequest,
): NonNullable<AuthenticatedRequest['guildContext']> {
    if (!req.guildContext) {
        throw AppError.forbidden('Guild access context is required')
    }
    return req.guildContext
}

// GuildAccessService skips the real member lookup (roleIds) for guild
// owners and for the dashboard's broader MANAGE_GUILD-inclusive `isAdmin`,
// since those callers already get full dashboard access - `roleIds` is `[]`
// in that case but that means "never checked", not "holds no roles"
// (botPresenceChecked distinguishes the two). Map that through so the
// hierarchy check can skip rather than wrongly treat them as @everyone.
export function toRoleGuardContext(
    guildContext: NonNullable<AuthenticatedRequest['guildContext']>,
): RoleGuardContext {
    return {
        owner: guildContext.owner,
        permissions: guildContext.permissions,
        roleIds: guildContext.roleIds,
        roleDataAvailable: guildContext.botPresenceChecked,
    }
}

// The hierarchy check must not silently pass open for a requester whose
// real Discord roles were never fetched (roleDataAvailable=false): that is
// true for the guild owner (genuinely exempt) but also for the dashboard's
// broader MANAGE_GUILD-inclusive `isAdmin`, who is NOT exempt from Discord's
// hierarchy rule (only the owner is). For everyone else in that state, fetch
// their real roles via the bot before running the check; fail closed (403)
// if that fetch cannot be completed (#2451 review).
export async function resolveHierarchyGuardContext(
    req: AuthenticatedRequest,
    guildId: string,
    guildContext: NonNullable<AuthenticatedRequest['guildContext']>,
): Promise<RoleGuardContext> {
    const base = toRoleGuardContext(guildContext)
    if (base.owner || base.roleDataAvailable) {
        return base
    }

    const userId = req.user?.id
    if (!userId) {
        throw AppError.forbidden(
            'Unable to verify role hierarchy right now; please try again',
        )
    }

    try {
        const hasBot = await guildService.hasBotInGuild(guildId)
        if (!hasBot) {
            throw AppError.forbidden(
                'Unable to verify role hierarchy right now; please try again',
            )
        }

        const memberContext = await guildService.getGuildMemberContext(
            guildId,
            userId,
        )
        return {
            ...base,
            roleIds: memberContext.roleIds,
            roleDataAvailable: true,
        }
    } catch (error) {
        if (error instanceof AppError) {
            throw error
        }
        throw AppError.forbidden(
            'Unable to verify role hierarchy right now; please try again',
        )
    }
}

// Discord rejects binding, assigning or editing a role positioned at or above
// the bot's own highest role. Surface that as a clear 400 up front (#2420).
// Skipped when the bot's position cannot be determined; Discord stays the
// source of truth in that case.
export async function assertRolesBelowBot(
    guildId: string,
    roleIds: string[],
    knownRoles?: GuildRoleManage[],
): Promise<void> {
    const botHighest = await guildService.getBotHighestRolePosition(guildId)
    if (botHighest === null) {
        warnLog({
            message: `Bot highest role unknown for guild ${guildId}; skipping role hierarchy check`,
        })
        return
    }
    const roles = knownRoles ?? (await guildService.getFullGuildRoles(guildId))
    for (const roleId of roleIds) {
        const role = roles.find((r) => r.id === roleId)
        if (role && role.position >= botHighest) {
            throw AppError.badRequest(
                `Role "${role.name}" is at or above the bot's highest role. Move the bot's role above it in Discord server settings.`,
            )
        }
    }
}

/**
 * Gate for every dashboard write that makes the bot hand a role to members
 * (reaction-role buttons, level rewards). Binding a role to something a member
 * can trigger is a grant, so it gets the same checks as /roles/manage: the
 * requester must hold Manage Roles, every role must belong to this guild, sit
 * below the requester's highest role and below the bot, and carry no
 * permission the requester lacks. Fails closed when the guild's roles cannot
 * be read.
 */
export async function assertCanGrantRoles(
    req: AuthenticatedRequest,
    guildId: string,
    roleIds: string[],
): Promise<void> {
    if (roleIds.length === 0) return
    const guildContext = requireGuildContext(req)
    assertCanManageRoles(guildContext)

    const roles = await guildService.getFullGuildRoles(guildId)
    if (roles.length === 0) {
        throw AppError.forbidden(
            'Unable to verify the server roles right now; please try again',
        )
    }
    const hierarchyContext = await resolveHierarchyGuardContext(
        req,
        guildId,
        guildContext,
    )
    for (const roleId of roleIds) {
        const role = roles.find((r) => r.id === roleId)
        if (!role) {
            throw AppError.badRequest('Role does not belong to this server')
        }
        assertRequestedPermissionsWithinGrant(guildContext, role.permissions)
        assertRoleHierarchyAllowed(hierarchyContext, roleId, roles)
    }
    await assertRolesBelowBot(guildId, roleIds, roles)
}

/**
 * Gate for the guild automation manifest. `/guildconfig apply` writes each
 * manifest role's `permissions` onto the live role (or creates the role with
 * them), so saving a manifest that changes a role's permissions is a grant.
 * Roles whose permissions match the live role, or carry none, pass untouched,
 * so a captured manifest can still be edited by a settings manager.
 */
export async function assertCanWriteManifestRoles(
    req: AuthenticatedRequest,
    guildId: string,
    manifestRoles: ReadonlyArray<{ id: string; permissions?: string }>,
): Promise<void> {
    const withPermissions = manifestRoles.filter((r) => r.permissions)
    if (withPermissions.length === 0) return

    const guildContext = requireGuildContext(req)
    const roles = await guildService.getFullGuildRoles(guildId)
    if (roles.length === 0) {
        throw AppError.forbidden(
            'Unable to verify the server roles right now; please try again',
        )
    }
    const changed = withPermissions.filter(
        (r) =>
            roles.find((live) => live.id === r.id)?.permissions !==
            r.permissions,
    )
    if (changed.length === 0) return

    assertCanManageRoles(guildContext)
    const hierarchyContext = await resolveHierarchyGuardContext(
        req,
        guildId,
        guildContext,
    )
    for (const role of changed) {
        assertRequestedPermissionsWithinGrant(guildContext, role.permissions)
        if (roles.some((live) => live.id === role.id)) {
            assertRoleHierarchyAllowed(hierarchyContext, role.id, roles)
        }
    }
}
