import { warnLog } from '@lucky/shared/utils/general/log'
import { normalizeText } from '../utils/music/trackNormalization'

// Deezer's public catalog API: no key, no per-account quota like Spotify's
// development mode. Autoplay uses it only for metadata (which songs sound like
// the one playing); the audio still comes from YouTube. Deezer's terms allow
// free, non-commercial use, which is what Lucky is today.
//
// Deezer answers an over-limit call with HTTP 200 and { error: { code: 4 } }
// (about 50 calls per 5 s per IP), so a quota error pauses every call for a
// while instead of retrying.

const API_BASE = 'https://api.deezer.com'
const TIMEOUT_MS = 2_000
const QUOTA_PAUSE_MS = 30_000
const ARTIST_CACHE_TTL_MS = 24 * 60 * 60_000
const RADIO_CACHE_TTL_MS = 60 * 60_000
const CACHE_MAX = 500
const RADIO_MAX = 50
const QUOTA_ERROR_CODE = 4
// DATA_NOT_FOUND: e.g. the radio of a small artist that has none.
const NO_DATA_ERROR_CODE = 800

export interface DeezerTrack {
    artist: string
    title: string
    durationSec: number
}

interface DeezerError {
    error?: { code?: number; type?: string; message?: string }
}

interface CacheEntry<T> {
    value: T
    expiresAt: number
}

let pausedUntil = 0
const artistIds = new Map<string, CacheEntry<number | null>>()
const radios = new Map<number, CacheEntry<DeezerTrack[]>>()

export function isDeezerDisabled(): boolean {
    return process.env.DEEZER_DISABLED === 'true'
}

function remember<K, T>(
    cache: Map<K, CacheEntry<T>>,
    key: K,
    value: T,
    ttlMs: number,
): void {
    cache.delete(key)
    if (cache.size >= CACHE_MAX) {
        const oldest = cache.keys().next().value
        if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(key, { value, expiresAt: Date.now() + ttlMs })
}

function recall<K, T>(cache: Map<K, CacheEntry<T>>, key: K): T | undefined {
    const entry = cache.get(key)
    if (!entry) return undefined
    if (entry.expiresAt > Date.now()) return entry.value
    cache.delete(key)
    return undefined
}

/**
 * What an error answer means to the caller. "No data" is an answer, not a
 * failure: it comes back as an empty body.
 */
function onDeezerError<T>(
    error: NonNullable<DeezerError['error']>,
    path: string,
): T | null {
    if (error.code === NO_DATA_ERROR_CODE) return {} as T
    if (error.code === QUOTA_ERROR_CODE) {
        pausedUntil = Date.now() + QUOTA_PAUSE_MS
    }
    warnLog({
        message: 'Deezer API answered an error',
        data: { code: error.code, type: error.type, path: path.split('?')[0] },
    })
    return null
}

/** GET a Deezer path; null on any failure, timeout or quota answer. */
async function deezerGet<T>(
    path: string,
    signal?: AbortSignal,
): Promise<T | null> {
    if (isDeezerDisabled() || Date.now() < pausedUntil) return null
    if (signal?.aborted) return null
    try {
        const timeout = AbortSignal.timeout(TIMEOUT_MS)
        const response = await fetch(`${API_BASE}${path}`, {
            signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
        })
        if (!response.ok) {
            warnLog({
                message: 'Deezer API HTTP error',
                data: { status: response.status, path: path.split('?')[0] },
            })
            return null
        }
        const body = (await response.json()) as T & DeezerError
        if (body?.error) return onDeezerError<T>(body.error, path)
        return body
    } catch (error) {
        // The caller gave up (its own deadline): not a Deezer failure.
        if (signal?.aborted) return null
        warnLog({
            message: 'Deezer API request failed',
            data: { path: path.split('?')[0] },
            error,
        })
        return null
    }
}

/**
 * Deezer id of the artist with exactly this name (accents, case and
 * punctuation folded), or null. A near match is not accepted: "Teto" must not
 * become "Tetê".
 */
export async function findDeezerArtistId(name: string): Promise<number | null> {
    const wanted = normalizeText(name)
    if (!wanted) return null
    const cached = recall(artistIds, wanted)
    if (cached !== undefined) return cached

    const body = await deezerGet<{ data?: { id: number; name: string }[] }>(
        `/search/artist?q=${encodeURIComponent(name)}&limit=5`,
    )
    if (!body) return null
    const match = (body.data ?? []).find(
        (artist) => normalizeText(artist.name) === wanted,
    )
    const id = match?.id ?? null
    remember(artistIds, wanted, id, ARTIST_CACHE_TTL_MS)
    return id
}

/**
 * Deezer's artist radio: songs by the artist and by artists people play
 * with them, in Deezer's order. Empty when the artist is unknown or Deezer
 * fails.
 */
export async function getDeezerArtistRadio(
    artistName: string,
    limit = 25,
): Promise<DeezerTrack[]> {
    const wanted = Math.min(Math.max(Math.trunc(limit) || 0, 0), RADIO_MAX)
    if (wanted === 0) return []
    const id = await findDeezerArtistId(artistName)
    if (id === null) return []
    const cached = recall(radios, id)
    if (cached) return cached.slice(0, wanted)

    // Always the full radio, so one cached answer serves any limit.
    const body = await deezerGet<{
        data?: {
            title?: string
            duration?: number
            artist?: { name?: string }
        }[]
    }>(`/artist/${id}/radio?limit=${RADIO_MAX}`)
    if (!body) return []
    const tracks = (body.data ?? []).flatMap((t) =>
        t.title && t.artist?.name
            ? [
                  {
                      artist: t.artist.name,
                      title: t.title,
                      durationSec: t.duration ?? 0,
                  },
              ]
            : [],
    )
    // An empty radio is an answer too: kept, so the next refill does not ask
    // again. Failures (null above) are not kept.
    remember(radios, id, tracks, RADIO_CACHE_TTL_MS)
    return tracks.slice(0, wanted)
}

export interface DeezerTrackMatch {
    title: string
    artist: string
}

/**
 * Deezer's track search, best match first: title and main artist only. Used
 * where Spotify's search is the first choice and has no answer (429 block,
 * timeout), so it must stay fast: the caller's signal cuts it short. Empty on
 * any failure.
 */
export async function searchDeezerTracks(
    query: string,
    limit = 10,
    signal?: AbortSignal,
): Promise<DeezerTrackMatch[]> {
    const q = query.trim()
    const wanted = Math.min(Math.max(Math.trunc(limit) || 0, 0), 25)
    if (!q || wanted === 0) return []
    const body = await deezerGet<{
        data?: { title?: string; artist?: { name?: string } }[]
    }>(`/search/track?q=${encodeURIComponent(q)}&limit=${wanted}`, signal)
    if (!body) return []
    return (body.data ?? [])
        .flatMap((t) =>
            t.title && t.artist?.name
                ? [{ title: t.title, artist: t.artist.name }]
                : [],
        )
        .slice(0, wanted)
}

/** Test seam: forget caches and any quota pause. */
export function resetDeezerForTests(): void {
    pausedUntil = 0
    artistIds.clear()
    radios.clear()
}
