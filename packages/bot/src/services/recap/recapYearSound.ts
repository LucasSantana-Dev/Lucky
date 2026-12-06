import {
    getSpotifyClientToken,
    searchSpotifyArtists,
    searchSpotifyTracks,
    type SpotifyArtist,
    type SpotifyTrackRef,
} from '@lucky/shared/utils'
import type { YearRecapPayload } from '@lucky/shared/services'
import { warnLog } from '@lucky/shared/utils'
import { getArtistTopTags } from '../../lastfm'
import { recapIdentity } from '@lucky/shared/services/render/recapIdentity'

/** Artists whose tags decide the server's genres. */
const GENRE_ARTISTS = 15
/** Artists shown with a photo on the sound card. */
export const PHOTO_ARTISTS = 5
const GENRES_SHOWN = 3
/** Top tracks looked up on Spotify for their album. */
const ALBUM_TRACKS = 25
const LOOKUP_CONCURRENCY = 4
/** The whole lookup stops starting requests after this. */
const LOOKUP_BUDGET_MS = 10_000
const GENRE_MAX_CHARS = 24

/** Last.fm tags that describe a listener, a place or a time, not a sound. */
const NOT_GENRES = new Set([
    'seen live',
    'favorite',
    'favorites',
    'favourite',
    'favourites',
    'love',
    'awesome',
    'beautiful',
    'spotify',
    'all',
    'male vocalists',
    'female vocalists',
    'male vocalist',
    'female vocalist',
    'singer-songwriter',
    'brazilian',
    'brazil',
    'brasil',
    'brasileiro',
    'american',
    'usa',
    'british',
    'uk',
    'english',
    'canadian',
    'australian',
    'japanese',
    'japan',
    'korean',
    'korea',
    'latin',
    'spanish',
    'mexican',
    'argentina',
    'colombian',
    'german',
    'french',
    'swedish',
    'portuguese',
    'italian',
    'cover',
    'covers',
    'soundtrack',
    'under 2000 listeners',
])
const DECADE_OR_YEAR = /^(?:\d{2}s|\d{4}s?)$/

export type YearGenre = { name: string; percent: number }
export type YearAlbum = {
    title: string
    artist: string
    plays: number
    coverUrl: string | null
}
export type YearSound = {
    genres: YearGenre[]
    album: YearAlbum | null
    /** Photo URL per entry of `recap.topArtists`, first PHOTO_ARTISTS only. */
    artistPhotos: Array<string | null>
    /** Spotify album art per entry of `recap.topTracks` (first 25). */
    trackCovers: Array<string | null>
}

export type SoundDeps = {
    token?: () => Promise<string | null>
    searchArtists?: (token: string, query: string) => Promise<SpotifyArtist[]>
    searchTracks?: (
        token: string,
        query: string,
        signal: AbortSignal,
    ) => Promise<SpotifyTrackRef[]>
    artistTags?: (artist: string) => Promise<string[]>
}

const EMPTY: YearSound = {
    genres: [],
    album: null,
    artistPhotos: [],
    trackCovers: [],
}

/** Runs `fn` over `items` with a few in flight; stops starting after `signal`. */
async function mapLimit<T, R>(
    items: T[],
    signal: AbortSignal,
    fn: (item: T) => Promise<R | null>,
): Promise<Array<R | null>> {
    const results: Array<R | null> = items.map(() => null)
    let next = 0
    const worker = async () => {
        while (next < items.length && !signal.aborted) {
            const index = next++
            results[index] = await fn(items[index]).catch(() => null)
        }
    }
    await Promise.all(
        Array.from(
            { length: Math.min(LOOKUP_CONCURRENCY, items.length) },
            worker,
        ),
    )
    return results
}

function artistKey(name: string): string {
    return recapIdentity.artist(name).key
}

/** "hip-hop" and "Hip Hop" are one genre. */
function normalizeGenre(tag: string): string {
    return tag.toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** The first tag that names a sound, or null. */
export function primaryGenre(tags: string[]): string | null {
    for (const raw of tags) {
        const tag = normalizeGenre(raw)
        if (!tag || tag.length > GENRE_MAX_CHARS) continue
        if (NOT_GENRES.has(tag) || DECADE_OR_YEAR.test(tag)) continue
        return tag
    }
    return null
}

/**
 * The server's top genres: each artist's plays go to its primary genre, and
 * a genre's share is over the plays of artists that have one.
 */
export function rankGenres(
    artists: Array<{ plays: number; genre: string | null }>,
): YearGenre[] {
    const byGenre = new Map<string, number>()
    let total = 0
    for (const { plays, genre } of artists) {
        if (!genre || plays <= 0) continue
        byGenre.set(genre, (byGenre.get(genre) ?? 0) + plays)
        total += plays
    }
    if (total === 0) return []
    return [...byGenre.entries()]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, GENRES_SHOWN)
        .map(([name, plays]) => ({
            name,
            percent: Math.round((plays / total) * 100),
        }))
}

/**
 * The album with the most plays among the year's top tracks. Singles and
 * compilations do not count, and one play is not an album of the year.
 */
export function rankAlbum(
    tracks: Array<{ plays: number; ref: SpotifyTrackRef | null }>,
): YearAlbum | null {
    const byAlbum = new Map<string, YearAlbum>()
    for (const { plays, ref } of tracks) {
        const album = ref?.album
        if (!album || album.type !== 'album') continue
        const key = `${album.name.toLowerCase()}::${artistKey(album.artist)}`
        const entry = byAlbum.get(key)
        if (entry) entry.plays += plays
        else
            byAlbum.set(key, {
                title: album.name,
                artist: album.artist,
                plays,
                coverUrl: album.imageUrl,
            })
    }
    const best = [...byAlbum.values()].sort(
        (a, b) => b.plays - a.plays || (a.title < b.title ? -1 : 1),
    )[0]
    return best && best.plays >= 2 ? best : null
}

/** The Spotify artist with the same name, or null: never a near miss. */
function matchArtist(
    name: string,
    found: SpotifyArtist[],
): SpotifyArtist | null {
    const key = artistKey(name)
    return found.find((a) => artistKey(a.name) === key) ?? null
}

/** The first result by the same artist, or null. */
function matchTrack(
    author: string,
    found: SpotifyTrackRef[],
): SpotifyTrackRef | null {
    const key = artistKey(author)
    return found.find((t) => artistKey(t.artist) === key) ?? null
}

async function lookupArtists(
    recap: YearRecapPayload,
    token: string | null,
    signal: AbortSignal,
    deps: Required<SoundDeps>,
): Promise<{ photos: Array<string | null>; genres: YearGenre[] }> {
    const top = recap.topArtists.slice(0, GENRE_ARTISTS)
    const spotify = token
        ? await mapLimit(top.slice(0, PHOTO_ARTISTS), signal, async (a) =>
              matchArtist(a.name, await deps.searchArtists(token, a.name)),
          )
        : []
    const tags = await mapLimit(top, signal, (a) => deps.artistTags(a.name))
    const genres = rankGenres(
        top.map((a, i) => ({
            plays: a.plays,
            genre:
                primaryGenre(tags[i] ?? []) ??
                primaryGenre(spotify[i]?.genres ?? []),
        })),
    )
    return { photos: spotify.map((a) => a?.imageUrl ?? null), genres }
}

async function lookupTracks(
    recap: YearRecapPayload,
    token: string,
    signal: AbortSignal,
    deps: Required<SoundDeps>,
): Promise<Array<SpotifyTrackRef | null>> {
    return mapLimit(
        recap.topTracks.slice(0, ALBUM_TRACKS),
        signal,
        async (t) => {
            const id = recapIdentity.track(t.title, t.author)
            const found = await deps.searchTracks(
                token,
                `${id.title} ${id.author}`,
                signal,
            )
            return matchTrack(id.author, found)
        },
    )
}

/**
 * Genres, album of the year and photos for the yearly sound card, from
 * Last.fm tags and Spotify search. Every part is optional: a service that
 * does not answer leaves its part empty. Never throws.
 */
export async function lookupYearSound(
    recap: YearRecapPayload,
    overrides: SoundDeps = {},
): Promise<YearSound> {
    const deps: Required<SoundDeps> = {
        token: overrides.token ?? getSpotifyClientToken,
        searchArtists:
            overrides.searchArtists ??
            ((token, query) => searchSpotifyArtists(token, query, 5)),
        searchTracks:
            overrides.searchTracks ??
            ((token, query, signal) =>
                searchSpotifyTracks(token, query, 5, signal)),
        artistTags: overrides.artistTags ?? ((a) => getArtistTopTags(a)),
    }
    try {
        const signal = AbortSignal.timeout(LOOKUP_BUDGET_MS)
        const token = await deps.token().catch(() => null)
        const [artists, tracks] = await Promise.all([
            lookupArtists(recap, token, signal, deps),
            token ? lookupTracks(recap, token, signal, deps) : [],
        ])
        return {
            genres: artists.genres,
            album: rankAlbum(
                tracks.map((ref, i) => ({
                    plays: recap.topTracks[i].plays,
                    ref,
                })),
            ),
            artistPhotos: artists.photos,
            trackCovers: tracks.map((ref) => ref?.album?.imageUrl ?? null),
        }
    } catch (error) {
        warnLog({
            message: 'recap year: sound lookup failed',
            data: {
                guildId: recap.guildId,
                error: error instanceof Error ? error.message : String(error),
            },
        })
        return EMPTY
    }
}
