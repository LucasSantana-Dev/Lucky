import type { Response, NextFunction } from 'express'
import { SUPPORT_GUILD_ID } from '@lucky/shared/constants'
import { errorLog } from '@lucky/shared/utils'
import type { AuthenticatedRequest } from './auth'
import { getBotToken } from '../utils/discordClientAccessor'

const DISCORD_API_BASE_URL = 'https://discord.com/api/v10'
const STAFF_CACHE_MS = 5 * 60_000
// A Discord outage must not lock staff out for minutes, nor be retried on
// every request: a short negative entry covers both.
const STAFF_FAILURE_CACHE_MS = 30_000

export type AdminRole = 'developer' | 'staff'

let developerUserIds: Set<string> | null = null
let cachedEnvValue: string | undefined = undefined

function getDeveloperUserIds(): Set<string> {
    const currentEnv = process.env.DEVELOPER_USER_IDS
    if (cachedEnvValue !== currentEnv) {
        developerUserIds = null
        cachedEnvValue = currentEnv
    }

    if (developerUserIds === null) {
        developerUserIds = new Set(
            (currentEnv ?? '')
                .split(',')
                .map((id) => id.trim())
                .filter((id) => id.length > 0),
        )
    }
    return developerUserIds
}

export function isDeveloperUser(userId?: string): boolean {
    if (!userId) {
        return false
    }

    return getDeveloperUserIds().has(userId)
}

export function requireAdmin(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
): void {
    if (!req.userId) {
        res.status(401).json({ error: 'Not authenticated' })
        return
    }

    if (!isDeveloperUser(req.userId)) {
        res.status(403).json({ error: 'Admin access required' })
        return
    }

    next()
}

function getStaffRoleIds(): Set<string> {
    return new Set(
        (process.env.ADMIN_STAFF_ROLE_IDS ?? '')
            .split(',')
            .map((id) => id.trim())
            .filter((id) => /^\d{17,20}$/.test(id)),
    )
}

const staffCache = new Map<string, { until: number; isStaff: boolean }>()

export function resetAdminRoleCacheForTests(): void {
    staffCache.clear()
}

async function isStaffUser(userId: string, now: number): Promise<boolean> {
    if (getStaffRoleIds().size === 0) return false

    const cached = staffCache.get(userId)
    if (cached && cached.until > now) return cached.isStaff

    const token = getBotToken()
    if (!token) return false

    const remember = (isStaff: boolean, ttl: number): boolean => {
        staffCache.set(userId, { until: now + ttl, isStaff })
        return isStaff
    }

    try {
        const response = await fetch(
            `${DISCORD_API_BASE_URL}/guilds/${SUPPORT_GUILD_ID}/members/${userId}`,
            {
                headers: { Authorization: `Bot ${token}` },
                signal: AbortSignal.timeout(5_000),
            },
        )
        if (response.status === 404) return remember(false, STAFF_CACHE_MS)
        if (!response.ok) return remember(false, STAFF_FAILURE_CACHE_MS)
        const payload = (await response.json()) as { roles?: string[] }
        const roles = getStaffRoleIds()
        return remember(
            (payload.roles ?? []).some((id) => roles.has(id)),
            STAFF_CACHE_MS,
        )
    } catch (error) {
        errorLog({ message: 'Staff role lookup failed', error })
        return remember(false, STAFF_FAILURE_CACHE_MS)
    }
}

/**
 * developer: listed in DEVELOPER_USER_IDS. staff: holds a role from
 * ADMIN_STAFF_ROLE_IDS in the support server. Fails closed (null).
 */
export async function resolveAdminRole(
    userId?: string,
    now = Date.now(),
): Promise<AdminRole | null> {
    if (!userId) return null
    if (isDeveloperUser(userId)) return 'developer'
    return (await isStaffUser(userId, now)) ? 'staff' : null
}

const READ_METHODS = new Set(['GET', 'HEAD'])

/**
 * Read-only panel access: developers fully, staff for GET/HEAD only. The
 * method check keeps a future write route from being open to staff by
 * accident; write routes also carry requireAdmin explicitly.
 */
export async function requireAdminViewer(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
): Promise<void> {
    if (!req.userId) {
        res.status(401).json({ error: 'Not authenticated' })
        return
    }
    try {
        const role = await resolveAdminRole(req.userId)
        const allowed =
            role === 'developer' ||
            (role === 'staff' && READ_METHODS.has(req.method))
        if (allowed) {
            next()
            return
        }
    } catch (error) {
        next(error)
        return
    }
    res.status(403).json({ error: 'Admin access required' })
}
