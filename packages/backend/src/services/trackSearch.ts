import {
    getSpotifyClientToken,
    searchSpotifyTracks,
    type SpotifyTrackRef,
} from '@lucky/shared/utils'

/** One song the dashboard search box offers while the person types. */
export interface TrackSuggestion {
    title: string
    artist: string
    /** Spotify track URL, sent as the play query so the pick plays exactly. */
    url: string
    durationMs: number | null
    imageUrl: string | null
    album: string | null
}

const CACHE_TTL_MS = 60_000
const CACHE_MAX = 300
const LOOKUP_TIMEOUT_MS = 4000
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

function toSuggestion(track: SpotifyTrackRef): TrackSuggestion {
    return {
        title: track.name,
        artist: track.artist,
        url: track.url,
        durationMs: track.durationMs ?? null,
        imageUrl: track.album?.imageUrl ?? null,
        album: track.album?.name ?? null,
    }
}

async function lookup(search: string): Promise<SpotifyTrackRef[]> {
    const accessToken = await getSpotifyClientToken()
    if (!accessToken) return []
    return searchSpotifyTracks(
        accessToken,
        search,
        MAX_SUGGESTIONS,
        AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    )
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
        tracks = (await lookup(search)).map(toSuggestion)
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
