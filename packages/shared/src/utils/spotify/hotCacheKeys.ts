import { errorLog } from '../general/log'

// On 2.114.0 (18/12 to 19/12) the bot read the same ~11 Spotify search
// answers from the cache over 3 million times an hour, which kept the main
// thread at 100% until a restart, and nothing said who was asking. A key
// answered more than HOT_KEY_HITS times inside HOT_KEY_WINDOW_MS is a loop,
// not listeners: the first such read logs, once per key per hour, the query
// and the stack of the caller (async frames included), so the next loop names
// its origin in Sentry instead of needing a live profile.

export const HOT_KEY_WINDOW_MS = 60_000
export const HOT_KEY_HITS = 30
const REPORT_EVERY_MS = 60 * 60_000
const MAX_TRACKED_KEYS = 2_000

type KeyWindow = { startedAt: number; hits: number }

const windows = new Map<string, KeyWindow>()
const reportedAt = new Map<string, number>()

/** The Spotify search text of a request URL, for the log. */
function queryOf(url: URL): string | null {
    return url.searchParams.get('q') ?? url.searchParams.get('query')
}

/**
 * Counts one cache answer for `key`. True when this read made the key hot
 * and was logged.
 */
export function noteCacheHit(key: string, url: URL, now = Date.now()): boolean {
    let window = windows.get(key)
    if (!window || now - window.startedAt >= HOT_KEY_WINDOW_MS) {
        if (!window && windows.size >= MAX_TRACKED_KEYS) windows.clear()
        window = { startedAt: now, hits: 0 }
        windows.set(key, window)
    }
    window.hits += 1
    if (window.hits !== HOT_KEY_HITS + 1) return false
    const last = reportedAt.get(key)
    if (last !== undefined && now - last < REPORT_EVERY_MS) return false
    if (reportedAt.size >= MAX_TRACKED_KEYS) reportedAt.clear()
    reportedAt.set(key, now)
    errorLog({
        message: 'Spotify cache: same answer read in a loop',
        error: new Error('Spotify cache hot key'),
        data: {
            endpoint: url.pathname,
            query: queryOf(url),
            hits: window.hits,
            windowMs: HOT_KEY_WINDOW_MS,
        },
    })
    return true
}

/** Test seam. */
export function resetHotCacheKeysForTests(): void {
    windows.clear()
    reportedAt.clear()
}
