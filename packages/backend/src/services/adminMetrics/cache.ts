// A page load fires several of these at once and people refresh: one
// minute keeps Postgres out of it without making the numbers stale.
const TTL_MS = 60_000
const MAX_ENTRIES = 200

const entries = new Map<string, { until: number; value: unknown }>()
const inflight = new Map<string, Promise<unknown>>()

function store(key: string, value: unknown, now: number): void {
    if (!entries.has(key) && entries.size >= MAX_ENTRIES) {
        // Drop what is already stale first; only then the oldest live entry.
        for (const [k, e] of entries) if (e.until <= now) entries.delete(k)
        if (entries.size >= MAX_ENTRIES) {
            const oldest = entries.keys().next().value
            if (oldest !== undefined) entries.delete(oldest)
        }
    }
    entries.set(key, { until: now + TTL_MS, value })
}

/** Concurrent misses for one key share a single load. */
export async function cached<T>(
    key: string,
    load: () => Promise<T>,
    now = Date.now(),
): Promise<T> {
    const hit = entries.get(key)
    if (hit && hit.until > now) return hit.value as T
    const pending = inflight.get(key)
    if (pending) return pending as Promise<T>
    const run: Promise<T> = load()
        .then((value) => {
            if (inflight.get(key) === run) store(key, value, now)
            return value
        })
        .finally(() => {
            if (inflight.get(key) === run) inflight.delete(key)
        })
    inflight.set(key, run)
    return run
}

export function resetAdminMetricsCacheForTests(): void {
    entries.clear()
    inflight.clear()
}

/** An older request must not refill a count after a support update. */
export function invalidateSupportOverview(): void {
    for (const key of entries.keys())
        if (key.startsWith('overview|')) entries.delete(key)
    for (const key of inflight.keys())
        if (key.startsWith('overview|')) inflight.delete(key)
}
