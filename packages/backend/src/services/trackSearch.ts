import {
    getSpotifyClientToken,
    isSpotifyBlocked,
    searchDeezerCatalogTracks,
    searchSpotifyTracks,
    type DeezerCatalogTrack,
    type SpotifyTrackRef,
} from '@lucky/shared/utils'

/** One song the dashboard search box offers while the person types. */
export interface TrackSuggestion {
    title: string
    artist: string
    /**
     * Sent as the play query: "Artist - Title" for a Deezer match (the bot
     * searches it), the track URL for a Spotify one (plays exactly).
     */
    url: string
    durationMs: number | null
    imageUrl: string | null
    album: string | null
}

const CACHE_TTL_MS = 60_000
const CACHE_MAX = 300
const LOOKUP_TIMEOUT_MS = 4000
// Deezer answers first, so it gets part of the time and Spotify the rest.
const DEEZER_TIMEOUT_MS = 2000
export const MIN_TYPED = 2
const MAX_SUGGESTIONS = 8

const cache = new Map<
    string,
    { tracks: TrackSuggestion[]; expiresAt: number }
>()

/** Test helper: forget cached suggestions. */
export function resetTrackSearchCache(): void {
    cache.clear()
}

function fromSpotify(track: SpotifyTrackRef): TrackSuggestion {
    return {
        title: track.name,
        artist: track.artist,
        url: track.url,
        durationMs: track.durationMs ?? null,
        imageUrl: track.album?.imageUrl ?? null,
        album: track.album?.name ?? null,
    }
}

function fromDeezer(track: DeezerCatalogTrack): TrackSuggestion {
    return {
        title: track.title,
        artist: track.artist,
        url: `${track.artist} - ${track.title}`,
        durationMs: track.durationMs,
        imageUrl: track.imageUrl,
        album: track.album,
    }
}

async function spotifyLookup(search: string): Promise<TrackSuggestion[]> {
    // While Spotify is 429-blocked its search can only come back empty.
    if (isSpotifyBlocked()) return []
    const accessToken = await getSpotifyClientToken()
    if (!accessToken) return []
    const tracks = await searchSpotifyTracks(
        accessToken,
        search,
        MAX_SUGGESTIONS,
        AbortSignal.timeout(LOOKUP_TIMEOUT_MS - DEEZER_TIMEOUT_MS),
    )
    return tracks.map(fromSpotify)
}

/**
 * Deezer is the catalog of record (Luk, 2026-12-06): no per-account quota
 * and better coverage of Brazilian artists. Spotify only answers when Deezer
 * has nothing (outage, quota pause, DEEZER_DISABLED).
 */
async function lookup(search: string): Promise<TrackSuggestion[]> {
    const deezer = await searchDeezerCatalogTracks(
        search,
        MAX_SUGGESTIONS,
        AbortSignal.timeout(DEEZER_TIMEOUT_MS),
    )
    if (deezer.length > 0) return deezer.map(fromDeezer)
    return spotifyLookup(search)
}

function remember(key: string, tracks: TrackSuggestion[]): void {
    cache.delete(key)
    if (cache.size >= CACHE_MAX) {
        const oldest = cache.keys().next().value
        if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(key, { tracks, expiresAt: Date.now() + CACHE_TTL_MS })
}

/**
 * Songs matching what was typed in the dashboard search, for the list under
 * the field. A pasted link or a query shorter than two letters gets none, and
 * so does a failed or slow lookup: the typed text still plays as before.
 */
export async function suggestTracks(typed: string): Promise<TrackSuggestion[]> {
    const search = typed.trim()
    if (search.length < MIN_TYPED || /^https?:\/\//i.test(search)) return []

    const key = search.toLowerCase().replace(/\s+/g, ' ')
    const cached = cache.get(key)
    if (cached && cached.expiresAt > Date.now()) return cached.tracks

    let tracks: TrackSuggestion[]
    try {
        tracks = await lookup(search)
    } catch {
        return []
    }

    const seen = new Set<string>()
    tracks = tracks.filter((track) => {
        if (seen.has(track.url)) return false
        seen.add(track.url)
        return true
    })
    // An empty answer may be a timeout, so it is asked again next time.
    if (tracks.length > 0) remember(key, tracks)
    return tracks
}
