const CACHE_TTL_MS = 15 * 60 * 1000
const rendered = new Map<string, { jpeg: Buffer; at: number }>()

/** Keeps the last card per member so "share" does not render it again. */
export function rememberPortrait(
    userId: string,
    jpeg: Buffer,
    now = Date.now(),
): void {
    for (const [key, entry] of rendered) {
        if (now - entry.at >= CACHE_TTL_MS) rendered.delete(key)
    }
    rendered.set(userId, { jpeg, at: now })
}

export function recallPortrait(
    userId: string,
    now = Date.now(),
): Buffer | null {
    const entry = rendered.get(userId)
    if (!entry || now - entry.at >= CACHE_TTL_MS) return null
    return entry.jpeg
}

/** Test hook. */
export function resetPortraitCache(): void {
    rendered.clear()
}
