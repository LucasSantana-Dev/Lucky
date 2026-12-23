import { getInternalGuildIds } from './internalGuilds'

/**
 * Servers where the owner has admin power never hold a deploy (owner rule,
 * 2026-12-07): the swap plan counts them as cuttable and the per-guild
 * handover moves them at once instead of at the next track. A server is the
 * owner's when it is internal (internalGuilds.ts), when one of
 * DEVELOPER_USER_IDS owns it, or when one of them has Administrator there.
 *
 * Checks are synchronous so the handover sweep can call them. A member not
 * in the discord.js cache is fetched by refreshOwnerAdminGuilds (async) and
 * the answer kept for ADMIN_TTL_MS. No imports beyond internalGuilds on
 * purpose, like internalGuilds itself.
 */

/** discord.js PermissionFlagsBits.Administrator (1 << 3). */
const ADMINISTRATOR = BigInt(8)
export const ADMIN_TTL_MS = 10 * 60_000
/**
 * "Not a member" rarely changes and the metrics scrape asks for it: at ten
 * minutes it was ~770 of the bot's Discord requests a day, all answered 404
 * (LUCKY-9W). Late news only means a deploy still waits for that server.
 */
export const NOT_A_MEMBER_TTL_MS = 6 * 60 * 60_000
/** A fetch that failed for another reason (timeout, rate limit) retries soon. */
export const FAILED_FETCH_TTL_MS = 30_000
/** Discord error codes that mean the owner is not in this server. */
const NOT_A_MEMBER_CODES = new Set([10007, 10013])

type AdminMember = {
    permissions?: { has(permission: bigint): boolean } | null
}

export type OwnerAdminGuild = {
    id: string
    ownerId?: string | null
    members?: {
        cache?: { get(id: string): AdminMember | undefined }
        fetch?(id: string): Promise<AdminMember>
    } | null
}

const fetched = new Map<string, { at: number; ttl: number; admin: boolean }>()
const inFlight = new Map<string, Promise<void>>()

/** Discord ids of the owner (DEVELOPER_USER_IDS, comma separated). */
export function getDeveloperUserIds(): Set<string> {
    const raw = process.env.DEVELOPER_USER_IDS ?? ''
    return new Set(
        raw
            .split(',')
            .map((id) => id.trim())
            .filter((id) => /^\d{17,20}$/.test(id)),
    )
}

function key(guildId: string, userId: string): string {
    return `${guildId}:${userId}`
}

function memberIsAdmin(member: AdminMember | undefined | null): boolean {
    try {
        return Boolean(member?.permissions?.has(ADMINISTRATOR))
    } catch {
        return false
    }
}

function freshFetched(
    guildId: string,
    userId: string,
    now: number,
): boolean | undefined {
    const entry = fetched.get(key(guildId, userId))
    if (!entry || now - entry.at >= entry.ttl) return undefined
    return entry.admin
}

/** Whether this server must never hold a deploy. */
export function isOwnerAdminGuild(
    guild: OwnerAdminGuild | null | undefined,
    now = Date.now(),
): boolean {
    if (!guild) return false
    if (getInternalGuildIds().has(guild.id)) return true
    const developers = getDeveloperUserIds()
    if (developers.size === 0) return false
    if (guild.ownerId && developers.has(guild.ownerId)) return true
    for (const userId of developers) {
        const cached = guild.members?.cache?.get(userId)
        if (cached) {
            if (memberIsAdmin(cached)) return true
            continue
        }
        if (freshFetched(guild.id, userId, now)) return true
    }
    return false
}

async function fetchAdmin(
    guild: OwnerAdminGuild,
    userId: string,
): Promise<void> {
    let admin = false
    let ttl = ADMIN_TTL_MS
    try {
        admin = memberIsAdmin(await guild.members?.fetch?.(userId))
    } catch (error) {
        // Unknown Member or Unknown User: not the owner's, kept for hours.
        // Anything else (gateway timeout, rate limit) is not an answer, so
        // it is retried after FAILED_FETCH_TTL_MS instead.
        const code = (error as { code?: unknown } | null)?.code
        ttl =
            typeof code === 'number' && NOT_A_MEMBER_CODES.has(code)
                ? NOT_A_MEMBER_TTL_MS
                : FAILED_FETCH_TTL_MS
    }
    fetched.set(key(guild.id, userId), { at: Date.now(), ttl, admin })
}

/** The fetch for one owner id, or null when the answer is already known. */
function pendingFetch(
    guild: OwnerAdminGuild,
    userId: string,
    now: number,
): Promise<void> | null {
    if (guild.members?.cache?.get(userId)) return null
    if (freshFetched(guild.id, userId, now) !== undefined) return null
    const k = key(guild.id, userId)
    let pending = inFlight.get(k)
    if (!pending) {
        pending = fetchAdmin(guild, userId).finally(() => {
            inFlight.delete(k)
        })
        inFlight.set(k, pending)
    }
    return pending
}

/** Longest a caller waits for the fetches; the rest land in the background. */
export const REFRESH_WAIT_MS = 3_000

/**
 * Fetches the owner's membership in each server where the cache has no
 * answer, at most once per ADMIN_TTL_MS (NOT_A_MEMBER_TTL_MS where the owner
 * is not a member) per server and owner id. Returns
 * after REFRESH_WAIT_MS at most, so a slow Discord never delays a deploy
 * step. Never throws.
 */
export async function refreshOwnerAdminGuilds(
    guilds: Iterable<OwnerAdminGuild | null | undefined>,
    now = Date.now(),
): Promise<void> {
    const developers = getDeveloperUserIds()
    if (developers.size === 0) return
    const internal = getInternalGuildIds()
    const work: Promise<void>[] = []
    for (const guild of guilds) {
        if (!guild || internal.has(guild.id)) continue
        if (guild.ownerId && developers.has(guild.ownerId)) continue
        if (!guild.members?.fetch) continue
        for (const userId of developers) {
            const pending = pendingFetch(guild, userId, now)
            if (pending) work.push(pending)
        }
    }
    if (work.length === 0) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, REFRESH_WAIT_MS)
        timer.unref?.()
    })
    try {
        await Promise.race([Promise.all(work).then(() => undefined), deadline])
    } finally {
        clearTimeout(timer)
    }
}

/** Test seam. */
export function resetOwnerAdminGuildsForTests(): void {
    fetched.clear()
    inFlight.clear()
}
