import { AsyncLocalStorage } from 'node:async_hooks'
import { infoLog, warnLog } from '../general/log'
import { noteCacheHit, resetHotCacheKeysForTests } from './hotCacheKeys'
import {
    type CachedSpotifyResponse,
    cacheEntryOf,
    deserializeEntry,
    responseOf,
    serializeEntry,
    spotifyCacheKey,
    spotifyCacheTtlSeconds,
} from './spotifyResponseCache'

// One gate for every request to api.spotify.com, in the bot and the backend.
//
// Spotify counts the development mode quota per developer account (all of
// its Client IDs share it), and once it is spent every call answers 429
// QUOTA_EXCEEDED with a Retry-After of hours, up to ~24 h. Before this gate
// only the discord-player extractor honoured that block: the autocomplete,
// the dashboard search suggestions, the artist photos and suggestions, the
// recap and /artist kept calling Spotify through a block, each 429 swallowed
// as an empty result, and none of them logged what it spent (#3495 thread).
//
// installSpotifyGate() wraps the global fetch once per process. A request to
// api.spotify.com is answered locally, without the network, while:
// - Spotify is blocked: the Retry-After of the last 429, kept in Redis so the
//   bot and the backend share it and a restart does not forget it;
// - this process already sent WINDOW_CAP requests in the last 30 seconds
//   (Spotify's rate limit is a rolling 30 second window), or LOW_PRIORITY_CAP
//   for a call made inside withLowSpotifyPriority() (typing suggestions,
//   photos), so what a listener asked for keeps the room.
// The local answer is a 429 like Spotify's, so every caller degrades the way
// it already does, and carries GATE_HEADER so it is never mistaken for one.
// Requests are counted by endpoint and logged once an hour, so the next block
// can be traced to whoever spent the quota.
//
// Catalog reads (search, tracks, albums, artists) are answered first from a
// short-lived Redis cache shared by every process (spotifyResponseCache), and
// identical requests in flight at the same time share one network call. A
// cached answer costs no quota and still works while Spotify is blocked.

export const GATE_HEADER = 'x-lucky-spotify-gate'
const SPOTIFY_API_HOST = 'api.spotify.com'

const WINDOW_MS = 30_000
export const WINDOW_CAP = 40
export const LOW_PRIORITY_CAP = 15
const DEFAULT_BLOCK_MS = 60_000
// A bogus Retry-After (say 1e20) must not stop Spotify for good or push the
// date past what toISOString() accepts.
const MAX_BLOCK_MS = 24 * 60 * 60_000
const REDIS_BLOCK_KEY = 'spotify:blockedUntil'
const HYDRATE_RETRY_MS = 30_000
// A slow Redis must not stall Spotify calls: the block is best effort.
const HYDRATE_TIMEOUT_MS = 500
const SUMMARY_INTERVAL_MS = 60 * 60_000
// A cache read slower than this is a miss: Spotify answers in ~200 ms.
const CACHE_READ_TIMEOUT_MS = 250
// Requests waiting on an identical one in flight give up after this and send
// their own, so one stalled body cannot hold every caller of the same URL.
const SHARED_WAIT_MS = 5_000

type Priority = 'normal' | 'low'
type GateReason = 'blocked' | 'budget'

interface RedisLike {
    get(key: string): Promise<string | null>
    set(key: string, value: string, ttl?: number): Promise<boolean>
}

const priority = new AsyncLocalStorage<Priority>()

let processName = 'unknown'
let defaultPriority: Priority = 'normal'
let blockedUntil = 0
let hydration: Promise<void> | undefined
let hydrationRetryAt = 0
let recent: number[] = []
let hourCounts = new Map<string, number>()
let hourRefused: Record<GateReason, number> = { blocked: 0, budget: 0 }
let hourCache = { hits: 0, shared: 0, misses: 0 }
const inFlight = new Map<string, Promise<CachedSpotifyResponse | null>>()
let unguardedFetch: typeof fetch | undefined
let summaryTimer: NodeJS.Timeout | undefined
let redisOverride: (() => Promise<RedisLike>) | undefined

/** Runs fn with its Spotify calls marked as the first to give up room. */
export function withLowSpotifyPriority<T>(fn: () => Promise<T>): Promise<T> {
    return priority.run('low', fn)
}

export function isSpotifyBlocked(now = Date.now()): boolean {
    return now < blockedUntil
}

export function spotifyBlockRemainingSeconds(now = Date.now()): number {
    return Math.max(0, Math.ceil((blockedUntil - now) / 1000))
}

/** True for a 429 the gate made up, not one Spotify sent. */
export function isGateResponse(response: Response | undefined): boolean {
    return response?.headers.get(GATE_HEADER) != null
}

// Retry-After is either delay-seconds or an HTTP date (RFC 9110 10.2.3).
export function retryAfterMs(
    header: string | null | undefined,
    now = Date.now(),
): number {
    return Math.min(parseRetryAfterMs(header, now), MAX_BLOCK_MS)
}

function parseRetryAfterMs(
    header: string | null | undefined,
    now: number,
): number {
    const value = header?.trim()
    if (value) {
        const seconds = Number(value)
        if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000
        const date = Date.parse(value)
        if (Number.isFinite(date) && date > now) return date - now
    }
    return DEFAULT_BLOCK_MS
}

// Loaded on first use, and only the Redis module: the services barrel pulls
// in Prisma, which a process that never calls Spotify should not load.
async function redis(): Promise<RedisLike> {
    if (redisOverride) return redisOverride()
    return (await import('../../services/redis/index.js')).redisClient
}

// Loads a block persisted by this or another process. Never rejects. Only a
// read that returned a value is memoized: the Redis client answers null both
// for a missing key and for a failed GET, so null is retried after
// HYDRATE_RETRY_MS. A stored value is trusted only inside the same window a
// live Retry-After can set (now, now + MAX_BLOCK_MS].
export function hydrateSpotifyBlock(): Promise<void> {
    if (hydration) return hydration
    if (Date.now() < hydrationRetryAt) return Promise.resolve()
    const attempt: Promise<void> = Promise.resolve().then(() =>
        readStoredBlock(attempt),
    )
    hydration = attempt
    return attempt
}

async function readStoredBlock(attempt: Promise<void>): Promise<void> {
    try {
        const raw = await (await redis()).get(REDIS_BLOCK_KEY)
        if (raw === null) {
            failHydration(attempt)
            return
        }
        const stored = Number(raw)
        const now = Date.now()
        if (
            Number.isFinite(stored) &&
            stored > now &&
            stored <= now + MAX_BLOCK_MS &&
            stored > blockedUntil
        ) {
            blockedUntil = stored
        }
        // A block another process stores later is read again after the
        // retry window, not only at boot.
        failHydration(attempt)
    } catch (error) {
        failHydration(attempt)
        warnLog({ message: 'Spotify block: Redis read failed', error })
    }
}

// Only the attempt that is still current may fail: a read that answers after
// it timed out must not clear a newer attempt.
function failHydration(attempt: Promise<void>): void {
    if (hydration !== attempt) return
    hydration = undefined
    hydrationRetryAt = Date.now() + HYDRATE_RETRY_MS
}

/**
 * Waits at most HYDRATE_TIMEOUT_MS for the persisted block. A read still
 * pending after that is dropped and retried after HYDRATE_RETRY_MS, so a hung
 * GET costs one wait instead of one per Spotify call. Never rejects.
 */
export async function awaitSpotifyBlockHydration(): Promise<void> {
    const pending = hydrateSpotifyBlock()
    let timedOut = false
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(() => {
            timedOut = true
            resolve()
        }, HYDRATE_TIMEOUT_MS)
    })
    try {
        await Promise.race([pending, timeout])
    } finally {
        clearTimeout(timer)
    }
    if (timedOut) failHydration(pending)
}

async function persistBlock(until: number, now: number): Promise<void> {
    try {
        await (
            await redis()
        ).set(
            REDIS_BLOCK_KEY,
            String(until),
            Math.max(1, Math.ceil((until - now) / 1000)),
        )
    } catch (error) {
        warnLog({ message: 'Spotify block: Redis write failed', error })
    }
}

/**
 * The path with ids folded, so counts group by endpoint and never carry the
 * search text: "/v1/artists/:id/top-tracks", "/v1/search?type=track".
 */
export function spotifyEndpointOf(url: URL): string {
    const path = url.pathname
        .replace(/\/$/, '')
        .split('/')
        .map((part) => (/^[0-9A-Za-z]{22}$/.test(part) ? ':id' : part))
        .join('/')
    const type = url.searchParams.get('type')
    return type ? `${path}?type=${type}` : path
}

function topCounts(counts: Map<string, number>): Record<string, number> {
    return Object.fromEntries(
        [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12),
    )
}

function block(
    retryAfter: string | null,
    reason: string | undefined,
    endpoint: string,
    now = Date.now(),
): void {
    const until = now + retryAfterMs(retryAfter, now)
    if (until <= blockedUntil) return
    const wasBlocked = blockedUntil > now
    blockedUntil = until
    void persistBlock(until, now)
    if (wasBlocked) return
    warnLog({
        message:
            'Spotify API answered 429, skipping Spotify calls until it unblocks',
        data: {
            process: processName,
            endpoint,
            reason: reason ?? 'none',
            unblocksAt: new Date(until).toISOString(),
            retryAfter: retryAfter ?? 'none',
            callsLast30s: recent.length,
            callsThisHour: topCounts(hourCounts),
        },
    })
}

async function reasonOf(response: Response): Promise<string | undefined> {
    try {
        const body = (await response.clone().json()) as {
            reason?: unknown
            error?: { reason?: unknown; message?: unknown }
        }
        const reason = body?.reason ?? body?.error?.reason
        if (typeof reason === 'string') return reason
        const message = body?.error?.message
        return typeof message === 'string' ? message.slice(0, 120) : undefined
    } catch {
        return undefined
    }
}

function gateResponse(reason: GateReason, retryAfterSeconds: number): Response {
    hourRefused[reason] += 1
    return new Response(
        JSON.stringify({
            error: { status: 429, message: `Spotify gate: ${reason}` },
        }),
        {
            status: 429,
            headers: {
                'content-type': 'application/json',
                'retry-after': String(Math.max(1, retryAfterSeconds)),
                [GATE_HEADER]: reason,
            },
        },
    )
}

function spotifyUrlOf(input: Parameters<typeof fetch>[0]): URL | null {
    try {
        const raw =
            typeof input === 'string'
                ? input
                : input instanceof URL
                  ? input.href
                  : input.url
        const url = new URL(raw)
        return url.hostname === SPOTIFY_API_HOST ? url : null
    } catch {
        return null
    }
}

async function readCache(key: string): Promise<CachedSpotifyResponse | null> {
    let timer: NodeJS.Timeout | undefined
    try {
        const timeout = new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), CACHE_READ_TIMEOUT_MS)
        })
        const client = await redis()
        return deserializeEntry(await Promise.race([client.get(key), timeout]))
    } catch {
        return null
    } finally {
        clearTimeout(timer)
    }
}

async function writeCache(
    key: string,
    entry: CachedSpotifyResponse,
    ttlSeconds: number,
): Promise<void> {
    const value = serializeEntry(entry)
    if (!value) return
    try {
        await (await redis()).set(key, value, ttlSeconds)
    } catch (error) {
        warnLog({ message: 'Spotify cache: Redis write failed', error })
    }
}

async function guardedFetch(
    original: typeof fetch,
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
): Promise<Response> {
    const url = spotifyUrlOf(input)
    if (!url) return original(input, init)

    // Started now so the cache read and the block read wait side by side.
    const hydrated = awaitSpotifyBlockHydration()
    const send = () => gatedFetch(original, url, hydrated, input, init)
    const key = spotifyCacheKey(url, input, init)
    if (!key) return send()

    const cached = await readCache(key)
    if (cached) {
        hourCache.hits += 1
        noteCacheHit(key, url)
        return responseOf(cached)
    }
    const pending = inFlight.get(key)
    if (pending) {
        const entry = await pending
        if (entry) {
            hourCache.shared += 1
            return responseOf(entry)
        }
        // The first answer was not one to keep (an error, a 429): this
        // request tries on its own. After a 429 the block answers it locally,
        // so a burst of waiters spends no extra quota.
        return send()
    }

    hourCache.misses += 1
    let settle: (entry: CachedSpotifyResponse | null) => void = () => {}
    const shared = new Promise<CachedSpotifyResponse | null>((resolve) => {
        settle = resolve
    })
    inFlight.set(key, shared)
    // Only this flight's own entry is removed: after a give-up, a newer
    // request for the same key may already lead its own flight.
    const release = () => {
        if (inFlight.get(key) === shared) inFlight.delete(key)
    }
    const giveUp = setTimeout(() => {
        settle(null)
        release()
    }, SHARED_WAIT_MS)
    giveUp.unref?.()
    try {
        const response = await send()
        const entry = await cacheEntryOf(response)
        settle(entry)
        if (!entry) return response
        void writeCache(key, entry, spotifyCacheTtlSeconds(url) ?? 0)
        return responseOf(entry)
    } catch (error) {
        settle(null)
        throw error
    } finally {
        clearTimeout(giveUp)
        release()
    }
}

async function gatedFetch(
    original: typeof fetch,
    url: URL,
    hydrated: Promise<void>,
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
): Promise<Response> {
    await hydrated
    const now = Date.now()
    if (isSpotifyBlocked(now)) {
        return gateResponse('blocked', spotifyBlockRemainingSeconds(now))
    }
    recent = recent.filter((at) => now - at < WINDOW_MS)
    const cap =
        (priority.getStore() ?? defaultPriority) === 'low'
            ? LOW_PRIORITY_CAP
            : WINDOW_CAP
    if (recent.length >= cap) {
        const oldest = recent[recent.length - cap] ?? now
        return gateResponse(
            'budget',
            Math.ceil((oldest + WINDOW_MS - now) / 1000),
        )
    }
    recent.push(now)
    const endpoint = spotifyEndpointOf(url)
    hourCounts.set(endpoint, (hourCounts.get(endpoint) ?? 0) + 1)

    const response = await original(input, init)
    if (response.status === 429) {
        block(
            response.headers.get('retry-after'),
            await reasonOf(response),
            endpoint,
        )
    }
    return response
}

/** Logs the last hour's Spotify requests by endpoint, then starts over. */
export function logSpotifyUsage(): void {
    const total = [...hourCounts.values()].reduce((sum, n) => sum + n, 0)
    const refused = hourRefused.blocked + hourRefused.budget
    const served = hourCache.hits + hourCache.shared
    if (total > 0 || refused > 0 || served > 0) {
        infoLog({
            message: 'Spotify API usage in the last hour',
            data: {
                process: processName,
                total,
                byEndpoint: topCounts(hourCounts),
                refusedBlocked: hourRefused.blocked,
                refusedBudget: hourRefused.budget,
                cacheHits: hourCache.hits,
                cacheShared: hourCache.shared,
                cacheMisses: hourCache.misses,
            },
        })
    }
    hourCounts = new Map()
    hourRefused = { blocked: 0, budget: 0 }
    hourCache = { hits: 0, shared: 0, misses: 0 }
}

/**
 * Puts every request to api.spotify.com in this process behind the gate.
 * Call once at startup, before anything talks to Spotify. Idempotent.
 * `priority: 'low'` makes every call of the process low priority, for one
 * (the dashboard backend) where nothing a listener hears waits on Spotify.
 */
export function installSpotifyGate(
    name: string,
    options: { priority?: Priority } = {},
): void {
    processName = name
    defaultPriority = options.priority ?? 'normal'
    if (unguardedFetch) return
    const original = globalThis.fetch
    unguardedFetch = original
    globalThis.fetch = (input, init) => guardedFetch(original, input, init)
    void hydrateSpotifyBlock()
    summaryTimer = setInterval(logSpotifyUsage, SUMMARY_INTERVAL_MS)
    summaryTimer.unref?.()
}

/** Test seam: undo installSpotifyGate and forget every count and block. */
export function resetSpotifyGateForTests(
    redisForTests?: () => Promise<RedisLike>,
): void {
    if (unguardedFetch) globalThis.fetch = unguardedFetch
    unguardedFetch = undefined
    if (summaryTimer) clearInterval(summaryTimer)
    summaryTimer = undefined
    processName = 'unknown'
    defaultPriority = 'normal'
    blockedUntil = 0
    hydration = undefined
    hydrationRetryAt = 0
    recent = []
    hourCounts = new Map()
    hourRefused = { blocked: 0, budget: 0 }
    hourCache = { hits: 0, shared: 0, misses: 0 }
    inFlight.clear()
    resetHotCacheKeysForTests()
    redisOverride = redisForTests
}
