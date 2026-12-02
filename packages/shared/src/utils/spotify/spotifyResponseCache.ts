import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'

// Short-lived cache of Spotify catalog answers, shared by the bot and the
// backend through Redis.
//
// The development mode quota counts every request, and most of what Lucky
// asks is asked again soon: autoplay looks up the same Last.fm suggestion in
// every server that plays the same artist, the next refill repeats the last
// one's seeds, the dashboard suggestions retype the same words. One answer
// kept for a few hours serves all of them, even while Spotify is blocked.
//
// A search sent with a listener's token and no market is answered for that
// listener's country, so two countries can see slightly different results.
// The cache shares them anyway: Lucky only takes names and ids from them and
// plays the audio from elsewhere, so availability per market does not matter.
//
// Only public catalog reads are kept (search, tracks, albums, artists): never
// anything under /v1/me or tied to a user. Spotify's terms allow temporary
// caching of metadata and cover art for performance, hence hours, not days.

export const SEARCH_TTL_SECONDS = 12 * 60 * 60
export const CATALOG_TTL_SECONDS = 24 * 60 * 60
const KEY_PREFIX = 'spotify:resp:v1:'
// The Redis shared with sessions evicts LRU at 256 MB: one entry stays small.
export const MAX_STORED_BYTES = 48 * 1024

const ID = '[0-9A-Za-z]{22}'
const SEARCH_PATH = /^\/v1\/search$/
const CATALOG_PATHS = [
    new RegExp(`^/v1/(tracks|albums|artists)/${ID}$`),
    new RegExp(`^/v1/artists/${ID}/(top-tracks|albums|related-artists)$`),
    new RegExp(`^/v1/albums/${ID}/tracks$`),
    /^\/v1\/(tracks|albums|artists)$/,
]

export interface CachedSpotifyResponse {
    status: number
    contentType: string
    body: string
}

function methodOf(
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
): string {
    const fromInit = init?.method
    if (fromInit) return fromInit.toUpperCase()
    if (typeof input === 'object' && 'method' in input) {
        return input.method.toUpperCase()
    }
    return 'GET'
}

function normalizedQuery(value: string): string {
    return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Seconds an answer to this URL may be kept, or null when it never is. */
export function spotifyCacheTtlSeconds(url: URL): number | null {
    const path = url.pathname.replace(/\/$/, '')
    if (url.searchParams.get('market') === 'from_token') return null
    if (SEARCH_PATH.test(path)) return SEARCH_TTL_SECONDS
    return CATALOG_PATHS.some((re) => re.test(path))
        ? CATALOG_TTL_SECONDS
        : null
}

/**
 * Redis key for a cacheable GET, or null. Parameters are sorted and the
 * search text folded (case, spacing), so "Daft Punk  One More Time" and
 * "daft punk one more time" share one answer.
 */
export function spotifyCacheKey(
    url: URL,
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
): string | null {
    if (methodOf(input, init) !== 'GET') return null
    if (spotifyCacheTtlSeconds(url) === null) return null
    const params = [...url.searchParams.entries()]
        .map(([k, v]) => [k, k === 'q' ? normalizedQuery(v) : v] as const)
        .sort(([a, av], [b, bv]) =>
            a === b ? av.localeCompare(bv) : a.localeCompare(b),
        )
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&')
    const path = url.pathname.replace(/\/$/, '')
    const digest = createHash('sha256')
        .update(`${path}?${params}`)
        .digest('base64url')
    return `${KEY_PREFIX}${digest}`
}

/**
 * Reads a 200 JSON answer into a cache entry. Returns null, leaving the
 * response unread, for anything else (errors, 429s, the gate's own answers).
 */
export async function cacheEntryOf(
    response: Response,
): Promise<CachedSpotifyResponse | null> {
    if (response.status !== 200) return null
    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.includes('json')) return null
    return { status: 200, contentType, body: await response.text() }
}

export function responseOf(entry: CachedSpotifyResponse): Response {
    return new Response(entry.body, {
        status: entry.status,
        headers: { 'content-type': entry.contentType },
    })
}

// available_markets lists ~185 country codes per track and per album, most of
// a search answer, and nothing in Lucky reads it.
function slimmed(body: string): string {
    try {
        return JSON.stringify(
            JSON.parse(body, (key, value: unknown) =>
                key === 'available_markets' ? undefined : value,
            ),
        )
    } catch {
        return body
    }
}

/** The value kept in Redis, or null when it is too big to keep. */
export function serializeEntry(entry: CachedSpotifyResponse): string | null {
    const packed = gzipSync(slimmed(entry.body)).toString('base64')
    if (packed.length > MAX_STORED_BYTES) return null
    return JSON.stringify({ t: entry.contentType, z: packed })
}

/** Never throws: anything unreadable is a miss. */
export function deserializeEntry(
    raw: string | null,
): CachedSpotifyResponse | null {
    if (!raw) return null
    try {
        const parsed = JSON.parse(raw) as { t?: unknown; z?: unknown }
        if (typeof parsed?.z !== 'string' || typeof parsed.t !== 'string') {
            return null
        }
        const body = gunzipSync(Buffer.from(parsed.z, 'base64')).toString(
            'utf8',
        )
        return { status: 200, contentType: parsed.t, body }
    } catch {
        return null
    }
}
