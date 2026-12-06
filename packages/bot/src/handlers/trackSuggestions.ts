import { getSpotifyClientToken, searchSpotifyTracks } from '@lucky/shared/utils'
import {
    isSpotifyBlocked,
    withLowSpotifyPriority,
} from '@lucky/shared/utils/spotify/spotifyGate'
import { searchDeezerTracks } from '../deezer/deezerApi'

// A match ready to offer: `value` is what /play receives when it is picked.
type TrackMatches = { name: string; artist: string; value: string }[]
export type TrackChoice = { name: string; value: string }

const CACHE_TTL_MS = 60_000
const CACHE_MAX = 200
// Discord drops an autocomplete answer after 3 seconds.
const LOOKUP_TIMEOUT_MS = 2500
const MIN_TYPED = 3
const MAX_CHOICES = 10
const CHOICE_NAME_LIMIT = 100
const ARTIST_SHOWN_MAX = 40
// Discord also caps a choice value at 100 characters.
const CHOICE_VALUE_LIMIT = 100
// Deezer answers first and gets this much of the window; Spotify, the
// reserve, only runs with at least MIN_SPOTIFY_MS left.
const DEEZER_TIMEOUT_MS = 1500
const MIN_SPOTIFY_MS = 500

const cache = new Map<string, { tracks: TrackMatches; expiresAt: number }>()

/** Test helper: forget cached suggestions. */
export function resetTrackSuggestions(): void {
    cache.clear()
}

async function spotifyMatches(
    search: string,
    deadline: AbortController,
): Promise<TrackMatches> {
    const matches = async (): Promise<TrackMatches> => {
        const accessToken = await getSpotifyClientToken()
        if (!accessToken || deadline.signal.aborted) return []
        const tracks = await searchSpotifyTracks(
            accessToken,
            search,
            MAX_CHOICES,
            deadline.signal,
        )
        return tracks.map((t) => ({
            name: t.name,
            artist: t.artist,
            value: t.url,
        }))
    }
    // Typing suggestions give way first when Spotify is busy (spotifyGate).
    return Promise.race([
        withLowSpotifyPriority(matches),
        new Promise<[]>((resolve) => {
            deadline.signal.addEventListener('abort', () => resolve([]), {
                once: true,
            })
        }),
    ])
}

/**
 * Deezer's matches, valued with "Artist - Title" text: /play searches that
 * text, so a pick works whether or not Spotify is blocked.
 */
async function deezerMatches(
    search: string,
    signal: AbortSignal,
): Promise<TrackMatches> {
    const tracks = await searchDeezerTracks(search, MAX_CHOICES, signal)
    return tracks.map((t) => ({
        name: t.title,
        artist: t.artist,
        value: `${t.artist} - ${t.title}`.slice(0, CHOICE_VALUE_LIMIT),
    }))
}

/**
 * Deezer is the catalog of record (Luk, 2026-12-06): no per-account quota and
 * better coverage of Brazilian artists. Spotify, the reserve, only answers
 * when Deezer has nothing and it is not 429-blocked.
 */
async function lookup(search: string): Promise<TrackMatches> {
    // Aborting at the deadline stops the requests, so a burst of keystrokes
    // on a slow network does not pile up requests nobody reads.
    const startedAt = Date.now()
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(), LOOKUP_TIMEOUT_MS)
    try {
        const deezer = await deezerMatches(
            search,
            AbortSignal.any([
                deadline.signal,
                AbortSignal.timeout(DEEZER_TIMEOUT_MS),
            ]),
        )
        if (deezer.length > 0) return deezer
        if (isSpotifyBlocked()) return []
        if (LOOKUP_TIMEOUT_MS - (Date.now() - startedAt) < MIN_SPOTIFY_MS) {
            return []
        }
        return await spotifyMatches(search, deadline)
    } finally {
        clearTimeout(timer)
    }
}

/** A choice label within Discord's limit that never loses the artist. */
function choiceName(name: string, artist: string): string {
    const full = `${name}, ${artist}`
    if (full.length <= CHOICE_NAME_LIMIT) return full
    const shownArtist = artist.slice(0, ARTIST_SHOWN_MAX)
    const room = CHOICE_NAME_LIMIT - shownArtist.length - 3
    return `${name.slice(0, room)}…, ${shownArtist}`
}

/**
 * Choices for the `/play` and `/search` query options: Deezer's matches for
 * what was typed, valued with "Artist - Title" text that /play searches, or
 * Spotify's (valued with the exact track URL) when Deezer has none. A pasted
 * link or fewer than three letters gets no choices, and so does a slow or
 * failed lookup, which leaves the typed text usable as is.
 */
export async function suggestTracks(typed: string): Promise<TrackChoice[]> {
    const search = typed.trim()
    if (search.length < MIN_TYPED || /^https?:\/\//i.test(search)) return []

    const key = search.toLowerCase().replace(/\s+/g, ' ')
    const cached = cache.get(key)
    let tracks: TrackMatches
    if (cached && cached.expiresAt > Date.now()) {
        tracks = cached.tracks
    } else {
        tracks = await lookup(search)
        // An empty answer may be a timeout or a failed lookup, so it is
        // asked again next time.
        if (tracks.length > 0) {
            cache.delete(key)
            if (cache.size >= CACHE_MAX) {
                const oldest = cache.keys().next().value
                if (oldest !== undefined) cache.delete(oldest)
            }
            cache.set(key, { tracks, expiresAt: Date.now() + CACHE_TTL_MS })
        }
    }

    const seen = new Set<string>()
    const choices: TrackChoice[] = []
    for (const track of tracks) {
        if (seen.has(track.value)) continue
        seen.add(track.value)
        choices.push({
            name: choiceName(track.name, track.artist),
            value: track.value,
        })
    }
    return choices
}
