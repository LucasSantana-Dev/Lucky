/**
 * Last.fm API client for updateNowPlaying and scrobble.
 * Supports per-user session keys (from DB) and fallback to env LASTFM_SESSION_KEY.
 * See https://www.last.fm/api and https://www.last.fm/api/authspec (Section 8: signing).
 */

import crypto from 'node:crypto'
import { LRUCache } from 'lru-cache'
import { lastFmLinkService } from '@lucky/shared/services'
import { logAndSwallow, logAndWarn } from '@lucky/shared/utils/error'
import { warnLog } from '@lucky/shared/utils/general/log'
import { firstCreditedArtist } from '../utils/music/artistCredits'

const API_BASE = 'https://ws.audioscrobbler.com/2.0/'

/**
 * Error thrown when Last.fm session key has expired (error code 9).
 * Caller should re-authenticate the user.
 */
export class LastFmSessionExpiredError extends Error {
    constructor(message = 'Last.fm session key has expired (error code 9)') {
        super(message)
        this.name = 'LastFmSessionExpiredError'
    }
}

// #2160: production runs LOG_LEVEL=2 (debugLog is suppressed), so an HTTP
// error from Last.fm was invisible. One helper for every read call site so
// the logging and the pause below live in a single place.
//
// Last.fm answers a bad or suspended API key (error 10/26) with 403 and a
// rate limit (error 29) with 429. Every read keeps failing until that
// clears, so the bot stops calling for a while instead of hammering a key
// Last.fm already refused (2026-12-01: 915 refusals in five hours). Signed
// calls (now playing, scrobble) are not paused: they carry the listener's
// own session and log their own failures.
const RATE_LIMIT_PAUSE_MS = 2 * 60 * 1000
const REFUSED_PAUSE_MS = 15 * 60 * 1000
let readPausedUntil = 0

export function isLastFmReadPaused(now = Date.now()): boolean {
    return now < readPausedUntil
}

/** Test hook: clear the read pause. */
export function __resetLastFmReadPauseForTests(): void {
    readPausedUntil = 0
}

async function readLastFmError(
    response: Response,
): Promise<{ code?: number; message?: string }> {
    try {
        const body = (await response.json()) as {
            error?: unknown
            message?: unknown
        }
        return {
            code: typeof body.error === 'number' ? body.error : undefined,
            message:
                typeof body.message === 'string' ? body.message : undefined,
        }
    } catch {
        return {}
    }
}

async function warnLastFmHttpError(
    context: string,
    response: Response,
): Promise<void> {
    const { code, message } = await readLastFmError(response)
    const rateLimited = response.status === 429 || code === 29
    const refused = !rateLimited && response.status === 403
    const wasPaused = isLastFmReadPaused()
    if (rateLimited || refused) {
        const pauseMs = rateLimited ? RATE_LIMIT_PAUSE_MS : REFUSED_PAUSE_MS
        readPausedUntil = Math.max(readPausedUntil, Date.now() + pauseMs)
    }
    warnLog({
        message: `lastFmApi: ${context} HTTP error`,
        data: {
            status: response.status,
            statusText: response.statusText,
            lastFmError: code,
            lastFmMessage: message,
            ...((rateLimited || refused) &&
                !wasPaused && {
                    readsPausedForSec: Math.round(
                        (readPausedUntil - Date.now()) / 1000,
                    ),
                }),
        },
    })
}

function getApiConfig(): { apiKey: string; secret: string } | null {
    const apiKey = process.env.LASTFM_API_KEY
    const secret = process.env.LASTFM_API_SECRET
    if (!apiKey || !secret) return null
    return { apiKey, secret }
}

export function isLastFmConfigured(): boolean {
    return getApiConfig() !== null
}

export async function getSessionKeyForUser(
    discordId: string | undefined,
    options?: { allowEnvFallback?: boolean },
): Promise<string | null> {
    const config = getApiConfig()
    if (!config) return null
    const allowEnvFallback = options?.allowEnvFallback ?? true

    if (discordId) {
        const fromDb = await lastFmLinkService.getSessionKey(discordId)
        if (fromDb) return fromDb
        if (!allowEnvFallback) return null
    }

    if (!allowEnvFallback) return null
    const fromEnv = process.env.LASTFM_SESSION_KEY
    return fromEnv ?? null
}

function buildSignature(
    params: Record<string, string>,
    secret: string,
): string {
    const keys = Object.keys(params)
        .filter((k) => k !== 'format' && k !== 'callback')
        .sort((a, b) => a.localeCompare(b))
    const str = keys.map((k) => `${k}${params[k]}`).join('') + secret
    return crypto.createHash('md5').update(str, 'utf8').digest('hex')
}

async function signedPost(
    method: string,
    params: Record<string, string>,
    sessionKey: string,
): Promise<void> {
    const config = getApiConfig()
    if (!config) return
    const { apiKey, secret } = config
    const body: Record<string, string> = {
        method,
        api_key: apiKey,
        sk: sessionKey,
        ...params,
    }
    body.api_sig = buildSignature(body, secret)
    body.format = 'json'
    const form = new URLSearchParams(body).toString()
    const res = await fetch(API_BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
        signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
        const text = await res.text()
        throw new Error(`Last.fm ${method}: ${res.status} ${text}`)
    }
    const data = (await res.json().catch(() => ({}))) as {
        error?: number
        message?: string
    }
    if (data.error) {
        if (data.error === 9) {
            throw new LastFmSessionExpiredError()
        }
        throw new Error(
            `Last.fm ${method}: ${data.error} - ${data.message ?? ''}`,
        )
    }
}

const TOPIC_SUFFIX = / - topic$/i
const TITLE_NOISE_PARENS =
    /\s*[([](official(?:\s+music)?\s+video|official\s+audio|audio|lyric\s+video|lyrics?|live|hd|4k|ft\.?[^)\]]*|feat\.?[^)\]]*)[)\]]/gi
const FEAT_CLAUSE = /(?:[\[(]feat\.?\s+[^\])[]+[\])]|\bfeat\.?\s+[^\s,([]+)/gi

export function normalizeLastFmArtist(raw: string): string {
    return firstCreditedArtist(raw.replace(TOPIC_SUFFIX, ''))
}

export function normalizeLastFmTitle(raw: string): string {
    return raw.replace(TITLE_NOISE_PARENS, '').replace(FEAT_CLAUSE, '').trim()
}

export type LastFmTrackMetadata = {
    artist: string
    title: string
    album: string
    albumArtist: string
    mbid: string
    duration: number
}

// Whitespace bounds use bounded repetition (S5852) so the matcher remains
// strictly linear regardless of input. Last.fm artist strings rarely contain
// runs of internal whitespace, so {0,4}/{1,4} comfortably covers real input.
// No "&": it joins duos and bands that Last.fm lists as one artist
// ("Jorge & Mateus", "Simon & Garfunkel"), so splitting it scrobbled
// "Jorge" alone (2026-12-03).
// Whitespace on both sides: a credit word that opens the name is part of
// it ("X Ambassadors", "FT Island", "With Confidence").
const FEAT_ARTIST_SEPARATORS =
    /\s{1,4}(?:feat\.?|ft\.?|featuring|×|\bx\b|\bvs\.?|\bwith\b)\s{1,4}/i

export function parseArtists(raw: string): {
    primary: string
    featured: string[]
} {
    const normalized = normalizeLastFmArtist(raw)
    const parts = normalized
        .split(FEAT_ARTIST_SEPARATORS)
        .map((s) => s.trim())
        .filter(Boolean)
    return { primary: parts[0] ?? normalized, featured: parts.slice(1) }
}

const TRACK_METADATA_CACHE = new LRUCache<string, LastFmTrackMetadata>({
    max: 5000,
    ttl: 24 * 60 * 60 * 1000,
})
const TRACK_METADATA_IN_FLIGHT = new Map<
    string,
    Promise<LastFmTrackMetadata | null>
>()

export async function getTrackMetadata(
    artist: string,
    title: string,
    options?: { exactArtist?: boolean },
): Promise<LastFmTrackMetadata | null> {
    const config = getApiConfig()
    if (!config) return null
    // Bail before allocating cache / in-flight slots so blank inputs don't
    // pollute the maps or burn a Last.fm request.
    const trimmedArtist = artist?.trim()
    const trimmedTitle = title?.trim()
    if (!trimmedArtist || !trimmedTitle) return null
    const exact = options?.exactArtist === true
    const key = `${exact ? 'exact::' : ''}${trimmedArtist.toLowerCase()}::${trimmedTitle.toLowerCase()}`
    const cached = TRACK_METADATA_CACHE.get(key)
    if (cached) return cached
    if (isLastFmReadPaused()) return null

    // Deduplicate concurrent fetches
    const inFlight = TRACK_METADATA_IN_FLIGHT.get(key)
    if (inFlight) return inFlight

    // Last.fm's track.getInfo does not handle collaboration strings —
    // "Drake feat. Rihanna" returns error 6 (Track not found). Use the
    // primary artist so multi-artist inputs still resolve metadata + art.
    // `exactArtist` skips that split for callers that already cleaned the
    // name, so "Simon & Garfunkel" is not looked up as "Simon".
    const lookupArtist = exact
        ? trimmedArtist
        : parseArtists(trimmedArtist).primary
    const promise = (async () => {
        try {
            const response = await fetch(
                `${API_BASE}?method=track.getInfo&artist=${encodeURIComponent(lookupArtist)}&track=${encodeURIComponent(trimmedTitle)}&autocorrect=1&format=json&api_key=${config.apiKey}`, // NOSONAR
                { signal: AbortSignal.timeout(15_000) },
            )
            if (!response.ok) {
                await warnLastFmHttpError('getTrackMetadata', response)
                return null
            }
            const data = (await response.json()) as {
                error?: number
                track?: {
                    name: string
                    artist: { name: string }
                    album?: { title: string; artist?: string }
                    mbid?: string
                    duration?: string
                }
            }
            if (data.error || !data.track) return null
            const t = data.track
            const album = t.album?.title || ''
            const albumArtist = t.album?.artist || ''
            const mbid = t.mbid || ''
            const durationNum = t.duration ? parseInt(t.duration, 10) || 0 : 0
            const meta: LastFmTrackMetadata = {
                artist: t.artist.name,
                title: t.name,
                album,
                albumArtist,
                mbid,
                duration: durationNum,
            }
            TRACK_METADATA_CACHE.set(key, meta)
            return meta
        } catch (err) {
            logAndSwallow(err, 'lastfm.getTrackMetadata', {
                artist: trimmedArtist,
                title: trimmedTitle,
            })
            return null
        }
    })()

    TRACK_METADATA_IN_FLIGHT.set(key, promise)
    try {
        return await promise
    } finally {
        TRACK_METADATA_IN_FLIGHT.delete(key)
    }
}

export type LastFmSearchHit = { artist: string; title: string }

/**
 * track.search: Last.fm's own fuzzy match for a free-text query. Used when
 * track.getInfo cannot place an upload title ("Artist, Feat - Song (Video)")
 * so the scrobble can still land on the catalog track.
 */
export async function searchTrack(
    query: string,
    limit = 5,
): Promise<LastFmSearchHit[]> {
    const config = getApiConfig()
    const trimmed = query?.trim()
    if (!config || !trimmed || isLastFmReadPaused()) return []
    const params = new URLSearchParams({
        method: 'track.search',
        track: trimmed,
        limit: String(limit),
        api_key: config.apiKey,
        format: 'json',
    })
    try {
        const res = await fetch(`${API_BASE}?${params.toString()}`, {
            signal: AbortSignal.timeout(15_000),
        })
        if (!res.ok) {
            await warnLastFmHttpError('searchTrack', res)
            return []
        }
        const data = (await res.json()) as {
            results?: {
                trackmatches?: {
                    track?: Array<{ name?: string; artist?: string }>
                }
            }
        }
        return (data.results?.trackmatches?.track ?? [])
            .filter((t) => t.name && t.artist)
            .map((t) => ({ artist: String(t.artist), title: String(t.name) }))
    } catch (err) {
        logAndSwallow(err, 'lastfm.searchTrack', { query: trimmed })
        return []
    }
}

/**
 * Test-only: reset the module-level metadata caches so each test starts with
 * a clean slate. The maps are intentionally module-private at runtime; this
 * helper exists purely to keep `lastFmApi.spec.ts` test cases isolated.
 */
export function __resetMetadataCacheForTests(): void {
    TRACK_METADATA_CACHE.clear()
    TRACK_METADATA_IN_FLIGHT.clear()
}

export type LastFmTopTrack = {
    artist: string
    title: string
    playCount: number
}
export type LastFmPeriod = '7day' | '1month' | '3month' | '6month' | '12month'

export async function getTopTracks(
    lastFmUsername: string,
    period: LastFmPeriod = '3month',
    limit = 20,
): Promise<LastFmTopTrack[]> {
    const config = getApiConfig()
    if (!config || isLastFmReadPaused()) return []
    const params = new URLSearchParams({
        method: 'user.getTopTracks',
        user: lastFmUsername,
        period,
        limit: String(limit),
        api_key: config.apiKey,
        format: 'json',
    })
    try {
        const res = await fetch(`${API_BASE}?${params.toString()}`, {
            signal: AbortSignal.timeout(15_000),
        })
        if (!res.ok) {
            await warnLastFmHttpError('getTopTracks', res)
            return []
        }
        const data = (await res.json()) as {
            toptracks?: {
                track?: Array<{
                    name: string
                    artist: { name: string }
                    playcount: string
                }>
            }
        }
        return (data.toptracks?.track ?? []).map((t) => ({
            artist: t.artist.name,
            title: t.name,
            playCount: parseInt(t.playcount, 10) || 0,
        }))
    } catch (err) {
        logAndWarn(err, 'lastfm.getTopTracks')
        return []
    }
}

export async function updateNowPlaying(
    artist: string,
    track: string,
    durationSec?: number,
    sessionKey?: string | null,
    metadata?: LastFmTrackMetadata,
): Promise<void> {
    if (!sessionKey || !getApiConfig()) return
    if (!artist?.trim() || !track?.trim()) return
    const params: Record<string, string> = {
        // Prefer Last.fm's canonical (autocorrected) artist/title when a
        // resolved metadata payload is supplied; only fall back to local
        // parsing when the caller had no metadata to thread through.
        artist: metadata?.artist?.trim() || parseArtists(artist).primary,
        track: metadata?.title?.trim() || normalizeLastFmTitle(track),
    }
    if (durationSec != null && durationSec > 0) {
        params.duration = String(Math.round(durationSec))
    }
    if (metadata?.album) params.album = metadata.album
    if (metadata?.albumArtist) params.albumArtist = metadata.albumArtist
    if (metadata?.mbid) params.mbid = metadata.mbid
    await signedPost('track.updateNowPlaying', params, sessionKey)
}

export async function scrobble(
    artist: string,
    track: string,
    timestamp: number,
    durationSec?: number,
    sessionKey?: string | null,
    metadata?: LastFmTrackMetadata,
): Promise<void> {
    if (!sessionKey || !getApiConfig()) return
    if (!artist?.trim() || !track?.trim()) return
    const params: Record<string, string> = {
        // Prefer Last.fm's canonical (autocorrected) artist/title when a
        // resolved metadata payload is supplied; only fall back to local
        // parsing when the caller had no metadata to thread through.
        artist: metadata?.artist?.trim() || parseArtists(artist).primary,
        track: metadata?.title?.trim() || normalizeLastFmTitle(track),
        timestamp: String(Math.floor(timestamp)),
    }
    if (durationSec != null && durationSec > 0) {
        params.duration = String(Math.round(durationSec))
    }
    if (metadata?.album) params.album = metadata.album
    if (metadata?.albumArtist) params.albumArtist = metadata.albumArtist
    if (metadata?.mbid) params.mbid = metadata.mbid
    await signedPost('track.scrobble', params, sessionKey)
}

export function isLastFmInvalidSessionError(error: unknown): boolean {
    if (error instanceof LastFmSessionExpiredError) return true
    if (!(error instanceof Error)) return false

    const message = error.message.toLowerCase()
    const hasErrorCodeNine = /"error"\s*:\s*9/.test(message)
    return (
        message.includes('invalid session key') ||
        hasErrorCodeNine ||
        message.includes(' 9 - ')
    )
}

export async function getRecentTracks(
    lastFmUsername: string,
    limit = 20,
): Promise<{ artist: string; title: string }[]> {
    const config = getApiConfig()
    if (!config || isLastFmReadPaused()) return []
    try {
        const response = await fetch(
            `${API_BASE}?method=user.getrecenttracks&user=${encodeURIComponent(lastFmUsername)}&limit=${limit}&format=json&api_key=${config.apiKey}`,
            { signal: AbortSignal.timeout(15_000) },
        )
        if (!response.ok) {
            await warnLastFmHttpError('getRecentTracks', response)
            return []
        }
        const data = (await response.json()) as {
            recenttracks?: {
                track?: Array<{
                    name: string
                    artist: { name: string } | string
                    '@attr'?: { nowplaying: string }
                }>
            }
        }
        return (data.recenttracks?.track ?? [])
            .filter((t) => !t['@attr']?.nowplaying)
            .map((t) => ({
                artist:
                    typeof t.artist === 'string'
                        ? t.artist
                        : ((t.artist as Record<string, string>)['#text'] ??
                          t.artist.name ??
                          ''),
                title: t.name,
            }))
    } catch (err) {
        logAndWarn(err, 'lastfm.getRecentTracks', { username: lastFmUsername })
        return []
    }
}

const ARTIST_TAG_CACHE = new LRUCache<string, string[]>({
    max: 5000,
    ttl: 24 * 60 * 60 * 1000,
})
const ARTIST_TAG_IN_FLIGHT = new Map<string, Promise<string[]>>()

export async function getArtistTopTags(
    artist: string,
    limit = 8,
): Promise<string[]> {
    const config = getApiConfig()
    if (!config) return []
    const trimmed = artist?.trim()
    if (!trimmed) return []

    const cacheKey = `${trimmed.toLowerCase()}::${limit}`
    const cached = ARTIST_TAG_CACHE.get(cacheKey)
    if (cached) {
        return cached
    }
    if (isLastFmReadPaused()) return []

    // Deduplicate concurrent fetches
    const inFlight = ARTIST_TAG_IN_FLIGHT.get(cacheKey)
    if (inFlight) return inFlight

    const promise = (async () => {
        try {
            const response = await fetch(
                `${API_BASE}?method=artist.gettoptags&artist=${encodeURIComponent(trimmed)}&autocorrect=1&format=json&api_key=${config.apiKey}`, // NOSONAR
                { signal: AbortSignal.timeout(15_000) },
            )
            if (!response.ok) {
                await warnLastFmHttpError('getArtistTopTags', response)
                return []
            }
            const data = (await response.json()) as {
                error?: number
                message?: string
                toptags?: {
                    tag?: Array<{ name: string; count?: number }>
                }
            }
            if (typeof data.error === 'number') return []
            const tags = (data.toptags?.tag ?? [])
                .slice(0, limit)
                .map((t) => t.name?.toLowerCase().trim())
                .filter((name): name is string => !!name)

            ARTIST_TAG_CACHE.set(cacheKey, tags)

            return tags
        } catch (err) {
            // Surface tag-fetch failures so autoplay tag-based recommendations
            // remain debuggable when Last.fm is rate-limiting or DNS-flaky.
            logAndWarn(err, 'lastfm.getArtistTopTags', { artist: trimmed })
            return []
        }
    })()

    ARTIST_TAG_IN_FLIGHT.set(cacheKey, promise)
    try {
        return await promise
    } finally {
        ARTIST_TAG_IN_FLIGHT.delete(cacheKey)
    }
}

export async function getSimilarTracks(
    artist: string,
    title: string,
    limit = 10,
): Promise<{ artist: string; title: string; match: number }[]> {
    const config = getApiConfig()
    if (!config || isLastFmReadPaused()) return []
    try {
        const response = await fetch(
            `${API_BASE}?method=track.getSimilar&artist=${encodeURIComponent(artist)}&track=${encodeURIComponent(title)}&limit=${limit}&autocorrect=1&format=json&api_key=${config.apiKey}`,
            { signal: AbortSignal.timeout(15_000) },
        )
        if (!response.ok) {
            await warnLastFmHttpError('getSimilarTracks', response)
            return []
        }
        const data = (await response.json()) as {
            similartracks?: {
                track?: Array<{
                    name: string
                    artist: { name: string }
                    match: string
                }>
            }
        }
        return (data.similartracks?.track ?? []).map((t) => ({
            artist: t.artist.name,
            title: t.name,
            match: parseFloat(t.match) || 0,
        }))
    } catch (err) {
        logAndWarn(err, 'lastfm.getSimilarTracks', { artist, title })
        return []
    }
}

export async function getSimilarArtists(
    artist: string,
    limit = 5,
): Promise<{ name: string; match: number }[]> {
    const config = getApiConfig()
    if (!config || isLastFmReadPaused()) return []
    try {
        const response = await fetch(
            `${API_BASE}?method=artist.getSimilar&artist=${encodeURIComponent(artist)}&limit=${limit}&autocorrect=1&format=json&api_key=${config.apiKey}`,
            { signal: AbortSignal.timeout(15_000) },
        )
        if (!response.ok) {
            await warnLastFmHttpError('getSimilarArtists', response)
            return []
        }
        const data = (await response.json()) as {
            similarartists?: { artist?: Array<{ name: string; match: string }> }
        }
        return (data.similarartists?.artist ?? []).map((a) => ({
            name: a.name,
            match: parseFloat(a.match) || 0,
        }))
    } catch (err) {
        logAndWarn(err, 'lastfm.getSimilarArtists', { artist })
        return []
    }
}

export async function getArtistTopTracks(
    artist: string,
    limit = 5,
): Promise<{ artist: string; title: string }[]> {
    const config = getApiConfig()
    if (!config || isLastFmReadPaused()) return []
    try {
        const response = await fetch(
            `${API_BASE}?method=artist.getTopTracks&artist=${encodeURIComponent(artist)}&limit=${limit}&autocorrect=1&format=json&api_key=${config.apiKey}`,
            { signal: AbortSignal.timeout(15_000) },
        )
        if (!response.ok) {
            await warnLastFmHttpError('getArtistTopTracks', response)
            return []
        }
        const data = (await response.json()) as {
            toptracks?: {
                track?: Array<{ name: string; artist: { name: string } }>
            }
        }
        return (data.toptracks?.track ?? []).map((t) => ({
            artist: t.artist.name,
            title: t.name,
        }))
    } catch (err) {
        logAndWarn(err, 'lastfm.getArtistTopTracks', { artist })
        return []
    }
}

export async function getTagTopTracks(
    tag: string,
    limit = 30,
): Promise<{ artist: string; title: string }[]> {
    const config = getApiConfig()
    if (!config || isLastFmReadPaused()) return []
    try {
        const response = await fetch(
            `${API_BASE}?method=tag.getTopTracks&tag=${encodeURIComponent(tag)}&limit=${limit}&format=json&api_key=${config.apiKey}`,
            { signal: AbortSignal.timeout(15_000) },
        )
        if (!response.ok) {
            await warnLastFmHttpError('getTagTopTracks', response)
            return []
        }
        const data = (await response.json()) as {
            toptracks?: {
                track?: Array<{
                    name: string
                    artist: { name: string }
                }>
            }
        }
        return (data.toptracks?.track ?? []).map((t) => ({
            artist: t.artist.name,
            title: t.name,
        }))
    } catch (err) {
        logAndWarn(err, 'lastfm.getTagTopTracks', { tag })
        return []
    }
}

export async function getLovedTracks(
    username: string,
    limit = 50,
): Promise<{ artist: string; title: string }[]> {
    const config = getApiConfig()
    if (!config || isLastFmReadPaused()) return []
    try {
        const response = await fetch(
            `${API_BASE}?method=user.getlovedtracks&user=${encodeURIComponent(username)}&limit=${limit}&format=json&api_key=${config.apiKey}`,
            { signal: AbortSignal.timeout(15_000) },
        )
        if (!response.ok) {
            await warnLastFmHttpError('getLovedTracks', response)
            return []
        }
        const data = (await response.json()) as {
            lovedtracks?: {
                track?: Array<{
                    name: string
                    artist: { name: string }
                }>
            }
        }
        return (data.lovedtracks?.track ?? []).map((t) => ({
            artist:
                (t.artist as Record<string, string>)['#text'] ??
                t.artist.name ??
                '',
            title: t.name,
        }))
    } catch (err) {
        logAndWarn(err, 'lastfm.getLovedTracks', { username })
        return []
    }
}
