// A page load fires several of these at once and people refresh: one
// minute keeps Postgres out of it without making the numbers stale.
const TTL_MS = 60_000
const MAX_ENTRIES = 200

const entries = new Map<string, { until: number; value: unknown }>()

export async function cached<T>(
    key: string,
    load: () => Promise<T>,
    now = Date.now(),
): Promise<T> {
    const hit = entries.get(key)
    if (hit && hit.until > now) return hit.value as T
    const value = await load()
    if (entries.size >= MAX_ENTRIES) {
        const oldest = entries.keys().next().value
        if (oldest !== undefined) entries.delete(oldest)
    }
    entries.set(key, { until: now + TTL_MS, value })
    return value
}

export function resetAdminMetricsCacheForTests(): void {
    entries.clear()
}
