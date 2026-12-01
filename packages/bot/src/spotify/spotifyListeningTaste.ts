import { createHash } from 'node:crypto'
import { LRUCache } from 'lru-cache'
import {
    isSpotifyIntegrationEnabled,
    spotifyLinkService,
} from '@lucky/shared/services'
import { logAndSwallow } from '@lucky/shared/utils/error'
import { debugLog } from '@lucky/shared/utils/general/log'
import {
    isSpotifyBlocked,
    withLowSpotifyPriority,
} from '@lucky/shared/utils/spotify/spotifyGate'

/**
 * What one person listens to on Spotify, as artist names: their top artists
 * of the last weeks, and the artists of the songs most recently added to
 * their latest playlists (one entry per song, so an artist that fills a
 * playlist weighs more). Read with their own linked account.
 */
export interface SpotifyListeningTaste {
    topArtists: string[]
    playlistArtists: string[]
    /**
     * False when the account was linked before Lucky asked for playlist
     * access: they can link Spotify again to add their playlists.
     */
    playlistsAllowed: boolean
}

const API = 'https://api.spotify.com/v1'
const FETCH_TIMEOUT_MS = 6000
export const TOP_ARTISTS_LIMIT = 20
/** Latest playlists read, newest first as Spotify lists them. */
export const PLAYLISTS_READ = 3
/** Songs read from the end (the most recently added) of each playlist. */
export const SONGS_PER_PLAYLIST = 50

/**
 * Hours, not minutes: Spotify's quota is shared by the whole bot (#3496) and
 * someone's taste does not change during a session. About 5 calls per
 * person per 6 hours.
 */
const TASTE_TTL_MS = 6 * 60 * 60 * 1000
/** Spotify refused or had nothing: ask again later, not on every refill. */
const MISS_TTL_MS = 30 * 60 * 1000

/**
 * `link` changes when the person links Spotify again (a new refresh token),
 * so a link that just gained playlist access is read at once.
 */
type Entry = { taste: SpotifyListeningTaste | null; link: string }
const cache = new LRUCache<string, Entry>({ max: 500, ttl: TASTE_TTL_MS })
const inFlight = new Map<string, Promise<SpotifyListeningTaste | null>>()

export function __resetSpotifyListeningTasteForTests(): void {
    cache.clear()
    inFlight.clear()
}

function linkStamp(refreshToken: string): string {
    return createHash('sha256').update(refreshToken).digest('hex').slice(0, 16)
}

async function getJson<T>(url: string, token: string): Promise<T | number> {
    const headers = new Headers()
    headers.set('Authorization', 'Bearer '.concat(token))
    const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!res.ok) {
        await res.body?.cancel().catch(() => undefined)
        return res.status
    }
    return (await res.json()) as T
}

function artistNames(
    items: ReadonlyArray<{ name?: string | null } | null> | undefined,
): string[] {
    return (items ?? [])
        .map((a) => a?.name?.trim() ?? '')
        .filter((name) => name.length > 0)
}

async function readTopArtists(token: string): Promise<string[]> {
    const data = await getJson<{ items?: { name?: string }[] }>(
        `${API}/me/top/artists?limit=${TOP_ARTISTS_LIMIT}&time_range=short_term`,
        token,
    )
    return typeof data === 'number' ? [] : artistNames(data.items)
}

type PlaylistPage = {
    items?: Array<{ id?: string; tracks?: { total?: number } } | null>
}
type PlaylistSongs = {
    items?: Array<{
        track?: { artists?: { name?: string }[] } | null
    } | null>
}

/** First credited artist of each song recently added to one playlist. */
async function readPlaylistSongArtists(
    token: string,
    playlistId: string,
    total: number,
): Promise<string[]> {
    const offset = Math.max(0, total - SONGS_PER_PLAYLIST)
    const songs = await getJson<PlaylistSongs>(
        `${API}/playlists/${encodeURIComponent(playlistId)}/tracks?offset=${offset}&limit=${SONGS_PER_PLAYLIST}&fields=items(track(artists(name)))`,
        token,
    )
    if (typeof songs === 'number') return []
    return (songs.items ?? []).flatMap((item) =>
        artistNames(item?.track?.artists).slice(0, 1),
    )
}

/** Null when the link has no playlist permission (linked before it). */
async function readPlaylistArtists(token: string): Promise<string[] | null> {
    const page = await getJson<PlaylistPage>(
        `${API}/me/playlists?limit=${PLAYLISTS_READ}`,
        token,
    )
    if (page === 401 || page === 403) return null
    if (typeof page === 'number') return []
    const reads = (page.items ?? [])
        .slice(0, PLAYLISTS_READ)
        .flatMap((playlist) => {
            const total = playlist?.tracks?.total ?? 0
            return playlist?.id && total > 0
                ? [readPlaylistSongArtists(token, playlist.id, total)]
                : []
        })
    return (await Promise.all(reads)).flat()
}

async function readTaste(
    userId: string,
): Promise<SpotifyListeningTaste | null> {
    const token = await spotifyLinkService.getValidAccessToken(userId)
    if (!token) return null
    return withLowSpotifyPriority(async () => {
        const topArtists = await readTopArtists(token)
        const playlistArtists = await readPlaylistArtists(token)
        return {
            topArtists,
            playlistArtists: playlistArtists ?? [],
            playlistsAllowed: playlistArtists !== null,
        }
    })
}

function isEmpty(taste: SpotifyListeningTaste | null): boolean {
    return (
        !taste ||
        (taste.topArtists.length === 0 && taste.playlistArtists.length === 0)
    )
}

/**
 * One person's Spotify taste, cached for hours per link. Null when they have
 * not linked Spotify, Spotify is blocking the bot, or the read failed. Never
 * throws.
 */
export async function getSpotifyListeningTaste(
    userId: string,
): Promise<SpotifyListeningTaste | null> {
    try {
        const linked = await spotifyLinkService.getByDiscordId(userId)
        if (!linked) return null
        const link = linkStamp(linked.refreshToken)
        const cached = cache.get(userId)
        if (cached?.link === link) return cached.taste
        if (isSpotifyBlocked()) return null
        const running = inFlight.get(userId)
        if (running) return await running

        const read = readAndCache(userId, link).finally(() =>
            inFlight.delete(userId),
        )
        inFlight.set(userId, read)
        return await read
    } catch (error: unknown) {
        logAndSwallow(error, 'spotifyListeningTaste.get', { userId })
        return null
    }
}

async function readAndCache(
    userId: string,
    link: string,
): Promise<SpotifyListeningTaste | null> {
    let taste: SpotifyListeningTaste | null = null
    try {
        taste = await readTaste(userId)
    } catch (error: unknown) {
        logAndSwallow(error, 'spotifyListeningTaste.read', { userId })
    }
    cache.set(
        userId,
        { taste, link },
        { ttl: isEmpty(taste) ? MISS_TTL_MS : TASTE_TTL_MS },
    )
    debugLog({
        message: 'Spotify listening taste read',
        data: {
            userId,
            topArtists: taste?.topArtists.length ?? 0,
            playlistArtists: taste?.playlistArtists.length ?? 0,
            playlistsAllowed: taste?.playlistsAllowed ?? null,
        },
    })
    return taste
}

/**
 * The Spotify taste of everyone in the call who linked an account, waiting
 * at most `waitMs`: a slow first read keeps going and fills the cache for
 * the next refill instead of holding this one. Empty while the
 * SPOTIFY_INTEGRATION flag is off.
 */
export async function spotifyTasteOfMembers(
    memberIds: readonly string[],
    waitMs: number,
): Promise<SpotifyListeningTaste[]> {
    // With the Spotify integration off, linked accounts are not read: no
    // autoplay source, no "From your Spotify" in /taste, no relink nudge.
    // The flag read counts against the same deadline; a slow one means off.
    const ids = [...new Set(memberIds.filter(Boolean))]
    if (ids.length === 0) return []
    let flagTimer: ReturnType<typeof setTimeout> | undefined
    const enabled = await Promise.race([
        isSpotifyIntegrationEnabled(),
        new Promise<boolean>((resolve) => {
            flagTimer = setTimeout(() => resolve(false), waitMs)
        }),
    ])
    if (flagTimer) clearTimeout(flagTimer)
    if (!enabled) return []
    const found: SpotifyListeningTaste[] = []
    const reads = ids.map((id) =>
        getSpotifyListeningTaste(id).then((taste) => {
            if (taste) found.push(taste)
        }),
    )
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
        Promise.all(reads),
        new Promise<void>((resolve) => {
            timer = setTimeout(resolve, waitMs)
        }),
    ])
    if (timer) clearTimeout(timer)
    return [...found]
}
