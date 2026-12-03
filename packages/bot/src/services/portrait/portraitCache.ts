const CACHE_TTL_MS = 15 * 60 * 1000
const rendered = new Map<string, { jpeg: Buffer; at: number }>()

/** The card carries the member's server name, so it is kept per server. */
const cacheKey = (userId: string, guildId: string) => `${guildId}:${userId}`

/** Keeps the last card per member and server so "share" does not render it again. */
export function rememberPortrait(
    userId: string,
    guildId: string,
    jpeg: Buffer,
    now = Date.now(),
): void {
    for (const [key, entry] of rendered) {
        if (now - entry.at >= CACHE_TTL_MS) rendered.delete(key)
    }
    rendered.set(cacheKey(userId, guildId), { jpeg, at: now })
}

export function recallPortrait(
    userId: string,
    guildId: string,
    now = Date.now(),
): Buffer | null {
    const key = cacheKey(userId, guildId)
    const entry = rendered.get(key)
    if (!entry) return null
    if (now - entry.at >= CACHE_TTL_MS) {
        rendered.delete(key)
        return null
    }
    return entry.jpeg
}

/** Test hook. */
export function resetPortraitCache(): void {
    rendered.clear()
}
