import { warnLog } from '../general/log'
import { normalizeArtistKey } from '../artistKey'

// Deezer's public catalog API, for the dashboard when Spotify's search has no
// answer (development-mode quota, 429 blocks of 1 to 24 h). No key and no
// per-account quota: about 50 calls per 5 s per IP, and an over-limit call is
// HTTP 200 with { error: { code: 4 } }, so a quota answer pauses every call
// for a while instead of retrying. Deezer's terms allow free, non-commercial
// use, which is what Lucky is today. DEEZER_DISABLED=true turns it off (the
// bot's autoplay client reads the same switch).

const API_BASE = 'https://api.deezer.com'
const TIMEOUT_MS = 2_500
const QUOTA_PAUSE_MS = 30_000
const QUOTA_ERROR_CODE = 4
const MAX_LIMIT = 25

let pausedUntil = 0

export interface DeezerCatalogTrack {
    title: string
    artist: string
    album: string | null
    durationMs: number | null
    /** 250 px album cover, for lists. */
    imageUrl: string | null
    /** 500 px album cover, for a now-playing card. */
    coverUrl: string | null
}

function isDisabled(): boolean {
    return process.env.DEEZER_DISABLED === 'true'
}

async function deezerGet<T>(
    path: string,
    signal?: AbortSignal,
): Promise<T | null> {
    if (isDisabled() || Date.now() < pausedUntil || signal?.aborted) {
        return null
    }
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
        const body = (await response.json()) as T & {
            error?: { code?: number; type?: string }
        }
        if (body?.error) {
            if (body.error.code === QUOTA_ERROR_CODE) {
                pausedUntil = Date.now() + QUOTA_PAUSE_MS
            }
            warnLog({
                message: 'Deezer API answered an error',
                data: { code: body.error.code, path: path.split('?')[0] },
            })
            return null
        }
        return body
    } catch (error) {
        if (signal?.aborted) return null
        warnLog({
            message: 'Deezer API request failed',
            data: { path: path.split('?')[0] },
            error,
        })
        return null
    }
}

function clampLimit(limit: number): number {
    return Math.min(Math.max(Math.trunc(limit) || 0, 0), MAX_LIMIT)
}

/**
 * Deezer's real pictures only: an artist with none gets a URL with an empty
 * image hash ("/images/artist//"), which shows Deezer's grey placeholder.
 */
function realPicture(url: unknown): string | null {
    if (typeof url !== 'string' || !url) return null
    return url.includes('/artist//') ? null : url
}

/** Track search, best match first. Empty on any failure. */
export async function searchDeezerCatalogTracks(
    query: string,
    limit = 10,
    signal?: AbortSignal,
): Promise<DeezerCatalogTrack[]> {
    const q = query.trim()
    const wanted = clampLimit(limit)
    if (!q || wanted === 0) return []
    const body = await deezerGet<{
        data?: {
            title?: string
            duration?: number
            artist?: { name?: string }
            album?: {
                title?: string
                cover_medium?: string
                cover_big?: string
            }
        }[]
    }>(`/search/track?q=${encodeURIComponent(q)}&limit=${wanted}`, signal)
    if (!body) return []
    return (body.data ?? [])
        .flatMap((t) =>
            t.title && t.artist?.name
                ? [
                      {
                          title: t.title,
                          artist: t.artist.name,
                          album: t.album?.title || null,
                          durationMs:
                              typeof t.duration === 'number' && t.duration > 0
                                  ? t.duration * 1000
                                  : null,
                          imageUrl: t.album?.cover_medium || null,
                          coverUrl:
                              t.album?.cover_big ||
                              t.album?.cover_medium ||
                              null,
                      },
                  ]
                : [],
        )
        .slice(0, wanted)
}

/**
 * Picture of the artist with exactly this name (case, spacing and
 * punctuation folded), or null. A near match is not accepted: "Teto" must
 * not show "Tetê".
 */
export async function findDeezerArtistPicture(
    name: string,
    signal?: AbortSignal,
): Promise<string | null> {
    const wanted = normalizeArtistKey(name)
    if (!wanted) return null
    const body = await deezerGet<{
        data?: { name?: string; picture_medium?: string }[]
    }>(`/search/artist?q=${encodeURIComponent(name)}&limit=5`, signal)
    const match = (body?.data ?? []).find(
        (artist) =>
            typeof artist.name === 'string' &&
            normalizeArtistKey(artist.name) === wanted,
    )
    return realPicture(match?.picture_medium)
}

export interface DeezerCatalogArtist {
    /** Deezer's numeric artist id, as a string. */
    id: string
    name: string
    /** 250 px picture, null when Deezer has only its placeholder. */
    imageUrl: string | null
    fans: number
}

type RawDeezerArtist = {
    id?: number
    name?: string
    picture_medium?: string
    nb_fan?: number
}

function mapArtists(raw: RawDeezerArtist[] | undefined): DeezerCatalogArtist[] {
    return (raw ?? []).flatMap((a) =>
        typeof a.id === 'number' && typeof a.name === 'string' && a.name
            ? [
                  {
                      id: String(a.id),
                      name: a.name,
                      imageUrl: realPicture(a.picture_medium),
                      fans: typeof a.nb_fan === 'number' ? a.nb_fan : 0,
                  },
              ]
            : [],
    )
}

/** Artist search, Deezer's relevance order. Empty on any failure. */
export async function searchDeezerArtists(
    query: string,
    limit = 12,
    signal?: AbortSignal,
): Promise<DeezerCatalogArtist[]> {
    const q = query.trim()
    const wanted = clampLimit(limit)
    if (!q || wanted === 0) return []
    const body = await deezerGet<{ data?: RawDeezerArtist[] }>(
        `/search/artist?q=${encodeURIComponent(q)}&limit=${wanted}`,
        signal,
    )
    return mapArtists(body?.data).slice(0, wanted)
}

/**
 * The Deezer artist with exactly this name (folded like artist keys), or
 * null. The first exact match wins: Deezer ranks by relevance, so the
 * well-known artist comes before a namesake.
 */
export async function findDeezerArtist(
    name: string,
    signal?: AbortSignal,
): Promise<DeezerCatalogArtist | null> {
    const wanted = normalizeArtistKey(name)
    if (!wanted) return null
    const found = await searchDeezerArtists(name, 5, signal)
    return found.find((a) => normalizeArtistKey(a.name) === wanted) ?? null
}

/** Deezer's "fans also like" list for an artist id. Empty on any failure. */
export async function getDeezerRelatedArtists(
    deezerArtistId: string,
    limit = 25,
    signal?: AbortSignal,
): Promise<DeezerCatalogArtist[]> {
    const wanted = clampLimit(limit)
    if (!/^\d+$/.test(deezerArtistId) || wanted === 0) return []
    const body = await deezerGet<{ data?: RawDeezerArtist[] }>(
        `/artist/${deezerArtistId}/related?limit=${wanted}`,
        signal,
    )
    return mapArtists(body?.data).slice(0, wanted)
}

/** Test seam: forget any quota pause. */
export function resetDeezerCatalogForTests(): void {
    pausedUntil = 0
}
