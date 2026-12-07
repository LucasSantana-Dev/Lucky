import { isIP } from 'node:net'
import { discardBody, mediaType, readCappedBody } from './recapHttp'

/** Hard cap per cover, matching the renderer's own limit (64 KB decoded). */
export const COVER_MAX_BYTES = 64 * 1024
const COVER_TIMEOUT_MS = 1500
const COVER_PHASE_TIMEOUT_MS = 5000
const COVER_CONCURRENCY = 5
const TEXT_MAX_CODE_POINTS = 200

const COVER_HOSTS = new Set([
    'i.ytimg.com',
    'img.youtube.com',
    'i.scdn.co',
    'mosaic.scdn.co',
    'image-cdn-ak.spotifycdn.com',
    'image-cdn-fa.spotifycdn.com',
    // Deezer album art (the main catalog since #3613).
    'cdn-images.dzcdn.net',
    'e-cdns-images.dzcdn.net',
])
// SoundCloud artwork shards i1..i9, matched exactly (no i10, xi1 or suffix tricks).
const SOUNDCLOUD_SHARD = /^i[1-9]\.sndcdn\.com$/
const COVER_HOST_SUFFIXES = ['.mzstatic.com']
const YOUTUBE_HOSTS = new Set(['i.ytimg.com', 'img.youtube.com'])
const YOUTUBE_THUMB_PATH = /^\/vi(?:_webp)?\/([\w-]{6,20})\/[^/]+$/
// Spotify album art: ab67616d + size code (b273 = 640px, 1e02 = 300px,
// 4851 = 64px) + image id. The 640px file is usually over the 64 KB cap.
const SPOTIFY_ALBUM_PATH =
    /^\/image\/ab67616d0000(?:b273|1e02|4851)([0-9a-f]{24})$/
const SPOTIFY_FALLBACK_SIZES = ['1e02', '4851']
// Spotify artist photos: ab676161 + size code (e5eb = 640px, 5174 = 320px,
// f178 = 160px) + image id.
const SPOTIFY_ARTIST_PATH =
    /^\/image\/ab6761610000(?:e5eb|5174|f178)([0-9a-f]{24})$/
const SPOTIFY_ARTIST_SIZES = ['5174', 'f178']
// Deezer art: /images/<kind>/<md5>/<w>x<h>-<suffix>.jpg. cover_big (500px)
// can pass the 64 KB cap, so the 250px file is tried first.
const DEEZER_HOSTS = new Set([
    'cdn-images.dzcdn.net',
    'e-cdns-images.dzcdn.net',
])
const DEEZER_IMAGE_PATH =
    /^\/images\/(cover|artist)\/([0-9a-f]{32})\/\d{2,4}x\d{2,4}(-[\w-]+\.jpg)$/
const DEEZER_FALLBACK_SIZE = '250x250'

// Stripped from card text: zero-width and bidi marks (200B-200F), bidi
// embeddings/overrides (202A-202E), word joiner and invisible operators
// (2060-2064), bidi isolates (2066-2069), BOM, Arabic letter mark, combining
// grapheme joiner, and C0/C1 controls. Written as \u escapes so no invisible
// character lives in the source.
/* eslint-disable no-control-regex, no-misleading-character-class */
const INVISIBLE =
    /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u061C\u034F\u0000-\u001F\u007F-\u009F]/g
/* eslint-enable no-control-regex, no-misleading-character-class */
const LONE_SURROGATE =
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/**
 * Track metadata is untrusted and goes into an image. The renderer sanitizes
 * too; this strips invisible and control characters and bounds the length in
 * code points so a huge title cannot bloat the request.
 */
export function sanitizeCardText(
    text: string,
    max = TEXT_MAX_CODE_POINTS,
): string {
    return Array.from(text.replace(LONE_SURROGATE, '').replace(INVISIBLE, ''))
        .slice(0, max)
        .join('')
}

/**
 * The URL to fetch for a stored thumbnail, or null when it is not an https
 * URL on the explicit CDN allowlist. No ports, credentials or IP literals.
 */
export function resolveCoverUrl(raw: string | null | undefined): URL | null {
    if (!raw) return null
    let url: URL
    try {
        url = new URL(raw)
    } catch {
        return null
    }
    if (url.protocol !== 'https:') return null
    if (url.port !== '' || url.username !== '' || url.password !== '') {
        return null
    }
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    if (isIP(host.replace(/^\[|\]$/g, '')) !== 0) return null
    const allowed =
        COVER_HOSTS.has(host) ||
        SOUNDCLOUD_SHARD.test(host) ||
        COVER_HOST_SUFFIXES.some(
            (suffix) => host.endsWith(suffix) && host.length > suffix.length,
        )
    if (!allowed) return null

    if (YOUTUBE_HOSTS.has(host)) {
        // hqdefault/maxresdefault carry letterbox bars; mqdefault is 16:9 clean.
        const match = YOUTUBE_THUMB_PATH.exec(url.pathname)
        if (!match) return null
        return new URL(`https://${host}/vi/${match[1]}/mqdefault.jpg`)
    }
    return coverCandidates(url)[0]
}

/** URLs to try in order: smaller Spotify album sizes when the first is too big. */
function coverCandidates(url: URL): URL[] {
    const host = url.hostname.replace(/\.$/, '')
    if (DEEZER_HOSTS.has(host)) {
        const deezer = DEEZER_IMAGE_PATH.exec(url.pathname)
        if (!deezer) return [url]
        const small = new URL(
            `https://${host}/images/${deezer[1]}/${deezer[2]}/${DEEZER_FALLBACK_SIZE}${deezer[3]}`,
        )
        return small.href === url.href ? [url] : [small, url]
    }
    if (host !== 'i.scdn.co') return [url]
    const album = SPOTIFY_ALBUM_PATH.exec(url.pathname)
    if (album) {
        return SPOTIFY_FALLBACK_SIZES.map(
            (size) =>
                new URL(
                    `https://i.scdn.co/image/ab67616d0000${size}${album[1]}`,
                ),
        )
    }
    const artist = SPOTIFY_ARTIST_PATH.exec(url.pathname)
    if (artist) {
        return SPOTIFY_ARTIST_SIZES.map(
            (size) =>
                new URL(
                    `https://i.scdn.co/image/ab6761610000${size}${artist[1]}`,
                ),
        )
    }
    return [url]
}

const JPEG_MAGIC = [0xff, 0xd8, 0xff]
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function startsWith(bytes: Buffer, magic: number[]): boolean {
    return magic.every((b, i) => bytes[i] === b)
}

/**
 * Counts from one cover phase, for the info log (#3309). Both count distinct
 * URLs, not tracks: tracks that share art share one URL.
 */
export type CoverStats = {
    /** URLs that failed because their timeout or the phase budget fired. */
    timedOut: number
    /** URLs never requested because the phase budget ran out first. */
    skipped: number
}

type FetchCoverOptions = {
    fetch?: typeof fetch
    /** Aborts the fetch when the whole cover phase runs out of time. */
    signal?: AbortSignal
    /** Filled in place, so a caller can tell timeouts from CDN failures. */
    stats?: CoverStats
}

/** Base64 bytes of the cover, or null on any failure (the tile has no cover). */
export async function fetchCover(
    raw: string | null | undefined,
    options: FetchCoverOptions = {},
): Promise<string | null> {
    const url = resolveCoverUrl(raw)
    if (!url) return null
    for (const candidate of coverCandidates(url)) {
        const timeout = AbortSignal.timeout(COVER_TIMEOUT_MS)
        const signal = options.signal
            ? AbortSignal.any([timeout, options.signal])
            : timeout
        const cover = await fetchOne(candidate, signal, options.fetch)
        if (cover) return cover
        // A stalled CDN would stall the fallback too: keep the phase budget.
        if (signal.aborted) {
            if (options.stats) options.stats.timedOut++
            return null
        }
    }
    return null
}

async function fetchOne(
    url: URL,
    signal: AbortSignal,
    fetchFn: typeof fetch = fetch,
): Promise<string | null> {
    try {
        const response = await fetchFn(url.toString(), {
            redirect: 'error',
            signal,
        })
        if (!response.ok) {
            await discardBody(response)
            return null
        }
        const type = mediaType(response)
        if (type !== 'image/jpeg' && type !== 'image/png') {
            await discardBody(response)
            return null
        }
        const bytes = await readCappedBody(response, COVER_MAX_BYTES)
        // The content-type header is the CDN's word; the bytes must agree.
        if (
            !bytes ||
            !(startsWith(bytes, JPEG_MAGIC) || startsWith(bytes, PNG_MAGIC))
        ) {
            return null
        }
        return bytes.toString('base64')
    } catch {
        return null
    }
}

type FetchCoversOptions = FetchCoverOptions & {
    concurrency?: number
    phaseTimeoutMs?: number
}

/** Covers for each URL in order (null where missing or failed), at most 5 in flight. */
export async function fetchCovers(
    urls: Array<string | null | undefined>,
    options: FetchCoversOptions = {},
): Promise<Array<string | null>> {
    const phase = AbortSignal.timeout(
        options.phaseTimeoutMs ?? COVER_PHASE_TIMEOUT_MS,
    )
    const signal = options.signal
        ? AbortSignal.any([phase, options.signal])
        : phase
    const results: Array<string | null> = urls.map(() => null)
    let next = 0
    const worker = async () => {
        while (next < urls.length && !signal.aborted) {
            const index = next++
            results[index] = await fetchCover(urls[index], {
                fetch: options.fetch,
                signal,
                stats: options.stats,
            })
        }
    }
    await Promise.all(
        Array.from(
            {
                length: Math.min(
                    options.concurrency ?? COVER_CONCURRENCY,
                    urls.length,
                ),
            },
            worker,
        ),
    )
    if (options.stats) options.stats.skipped += urls.length - next
    return results
}
