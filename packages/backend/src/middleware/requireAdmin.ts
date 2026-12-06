import type { Response, NextFunction } from 'express'
import { SUPPORT_GUILD_ID } from '@lucky/shared/constants'
import { errorLog } from '@lucky/shared/utils'
import type { AuthenticatedRequest } from './auth'
import { getBotToken } from '../utils/discordClientAccessor'

const DISCORD_API_BASE_URL = 'https://discord.com/api/v10'
const MEMBER_CACHE_MS = 5 * 60_000
const ROLES_CACHE_MS = 10 * 60_000
// A Discord outage must not lock staff out for minutes, nor be retried on
// every request: a short negative entry covers both.
const FAILURE_CACHE_MS = 30_000

/** developer: writes and everything. maintainer and support: read-only tiers. */
export type AdminRole = 'developer' | 'maintainer' | 'support'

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

const SNOWFLAKE = /^\d{17,20}$/

/**
 * Entries of ADMIN_MAINTAINER_ROLES / ADMIN_SUPPORT_ROLES: a role id or a
 * role name (matched case-insensitively against the support server's roles).
 */
function roleEntries(envKey: string, fallback: string): string[] {
    const raw = process.env[envKey]
    return (raw === undefined || raw.trim() === '' ? fallback : raw)
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0)
}

type Cached<T> = { until: number; value: T }

const MEMBER_CACHE_MAX = 1_000
const memberCache = new Map<string, Cached<string[]>>()
let rolesCache: Cached<Map<string, string>> | null = null
const inflightRoles = new Map<string, Promise<AdminRole | null>>()

export function adminRoleCacheSizeForTests(): number {
    return memberCache.size
}

export function resetAdminRoleCacheForTests(): void {
    memberCache.clear()
    rolesCache = null
    inflightRoles.clear()
}

async function discordGet(path: string): ReturnType<typeof fetch> {
    const token = getBotToken()
    if (!token) throw new Error('no bot token')
    return fetch(`${DISCORD_API_BASE_URL}${path}`, {
        headers: { Authorization: `Bot ${token}` },
        signal: AbortSignal.timeout(5_000),
    })
}

/** role id -> lowercase name, for the support server. Empty on failure. */
async function loadGuildRoleNames(now: number): Promise<Map<string, string>> {
    if (rolesCache && rolesCache.until > now) return rolesCache.value
    try {
        const response = await discordGet(`/guilds/${SUPPORT_GUILD_ID}/roles`)
        if (!response.ok) throw new Error(`roles ${response.status}`)
        const roles = (await response.json()) as Array<{
            id: string
            name: string
        }>
        const value = new Map(roles.map((r) => [r.id, r.name.toLowerCase()]))
        rolesCache = { until: now + ROLES_CACHE_MS, value }
        return value
    } catch (error) {
        errorLog({ message: 'Support server role list failed', error })
        rolesCache = { until: now + FAILURE_CACHE_MS, value: new Map() }
        return rolesCache.value
    }
}

/** Role ids of the user in the support server; [] when not a member or on failure. */
async function loadMemberRoleIds(
    userId: string,
    now: number,
): Promise<string[]> {
    const cached = memberCache.get(userId)
    if (cached && cached.until > now) return cached.value
    const remember = (value: string[], ttl: number): string[] => {
        if (!memberCache.has(userId) && memberCache.size >= MEMBER_CACHE_MAX) {
            for (const [id, entry] of memberCache) {
                if (entry.until <= now) memberCache.delete(id)
            }
            if (memberCache.size >= MEMBER_CACHE_MAX) {
                const oldest = memberCache.keys().next().value
                if (oldest !== undefined) memberCache.delete(oldest)
            }
        }
        memberCache.set(userId, { until: now + ttl, value })
        return value
    }
    try {
        const response = await discordGet(
            `/guilds/${SUPPORT_GUILD_ID}/members/${userId}`,
        )
        if (response.status === 404) return remember([], MEMBER_CACHE_MS)
        if (!response.ok) return remember([], FAILURE_CACHE_MS)
        const payload = (await response.json()) as { roles?: string[] }
        return remember(payload.roles ?? [], MEMBER_CACHE_MS)
    } catch (error) {
        errorLog({ message: 'Support server member lookup failed', error })
        return remember([], FAILURE_CACHE_MS)
    }
}

function holdsAny(
    memberRoleIds: string[],
    entries: string[],
    roleNames: Map<string, string>,
): boolean {
    const names = new Set(
        entries.filter((e) => !SNOWFLAKE.test(e)).map((e) => e.toLowerCase()),
    )
    const ids = new Set(entries.filter((e) => SNOWFLAKE.test(e)))
    return memberRoleIds.some(
        (id) => ids.has(id) || names.has(roleNames.get(id) ?? '\u0000'),
    )
}

/**
 * Highest role wins: developer (DEVELOPER_USER_IDS), then maintainer, then
 * support (Discord roles in the support server). Fails closed (null).
 */
export async function resolveAdminRole(
    userId?: string,
    now = Date.now(),
): Promise<AdminRole | null> {
    if (!userId) return null
    if (isDeveloperUser(userId)) return 'developer'
    // The id goes into a Discord URL: only a real snowflake gets that far.
    if (!SNOWFLAKE.test(userId)) return null

    // Concurrent cold requests for one user share a single lookup.
    const pending = inflightRoles.get(userId)
    if (pending) return pending
    const run: Promise<AdminRole | null> = lookupRole(userId, now).finally(
        () => {
            // A reset may have replaced the entry meanwhile.
            if (inflightRoles.get(userId) === run) inflightRoles.delete(userId)
        },
    )
    inflightRoles.set(userId, run)
    return run
}

async function lookupRole(
    userId: string,
    now: number,
): Promise<AdminRole | null> {
    const maintainer = roleEntries('ADMIN_MAINTAINER_ROLES', 'Maintainer')
    const support = roleEntries('ADMIN_SUPPORT_ROLES', 'Support')
    if (!getBotToken()) return null

    const memberRoleIds = await loadMemberRoleIds(userId, now)
    if (memberRoleIds.length === 0) return null

    const needsNames = [...maintainer, ...support].some(
        (e) => !SNOWFLAKE.test(e),
    )
    const roleNames = needsNames ? await loadGuildRoleNames(now) : new Map()
    if (holdsAny(memberRoleIds, maintainer, roleNames)) return 'maintainer'
    if (holdsAny(memberRoleIds, support, roleNames)) return 'support'
    return null
}

/**
 * For callers that must not hang on Discord (the boot-time auth status):
 * null once `timeoutMs` passes. The lookup keeps running and caches its own
 * result, so a timeout is never remembered as "no role".
 */
export async function resolveAdminRoleWithin(
    userId: string | undefined,
    timeoutMs: number,
): Promise<AdminRole | null> {
    let timer: NodeJS.Timeout | undefined
    try {
        return await Promise.race([
            resolveAdminRole(userId),
            new Promise<null>((resolve) => {
                timer = setTimeout(() => resolve(null), timeoutMs)
            }),
        ])
    } finally {
        clearTimeout(timer)
    }
}

const READ_METHODS = new Set(['GET', 'HEAD'])

/**
 * Per-route gate. Developers always pass; maintainers and support only for
 * the tiers listed, and only on GET/HEAD so a write route can never be
 * reached by a read-only tier even if it is listed by mistake.
 */
export function requireAdminRole(...allowed: AdminRole[]) {
    return async (
        req: AuthenticatedRequest,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        if (!req.userId) {
            res.status(401).json({ error: 'Not authenticated' })
            return
        }
        try {
            const role = await resolveAdminRole(req.userId)
            const pass =
                role === 'developer' ||
                (role !== null &&
                    allowed.includes(role) &&
                    READ_METHODS.has(req.method))
            if (pass) {
                next()
                return
            }
        } catch (error) {
            next(error)
            return
        }
        res.status(403).json({ error: 'Admin access required' })
    }
}

/** Any admin role, read-only for the non-developers. */
export const requireAdminViewer = requireAdminRole('maintainer', 'support')

/** Maintainers and developers only (support is excluded). */
export const requireMaintainer = requireAdminRole('maintainer')
