/**
 * Turns a playing discord-player Track into the artist/title/album that
 * Last.fm already has in its catalog, so a scrobble links to the real artist,
 * album and track pages (with cover) instead of creating loose text entries.
 *
 * Before 2026-12-03 the scrobbler looked up track.getInfo with the raw
 * upload title and the uploading channel as artist. A YouTube upload such as
 * "Milo J, Silvio Rodríguez - Luciérnagas (Official Video)" never matched, so
 * the scrobble went out as that whole string under the channel name, without
 * album. Order of attempts here:
 *   1. candidates from the title ("Artist - Song" split) and the author,
 *      cleaned of upload noise (VEVO, - Topic, "(Official Video)", feat.);
 *   2. track.getInfo (autocorrect) for each candidate;
 *   3. track.search as a last resort, accepted only when the hit's artist
 *      and title both appear in what we played;
 *   4. album from the catalog answer, else from the source (Spotify album,
 *      or the album the track was queued from).
 */

import type { Track } from 'discord-player'
import { LRUCache } from 'lru-cache'
import {
    cleanAuthor,
    cleanTitle,
    splitArtistAndSong,
} from '../utils/music/searchQueryCleaner'
import { normalizeText } from '../utils/music/trackNormalization'
import {
    trackAlbumName,
    trackAlbumPosition,
    trackSource,
} from '../utils/music/trackFields'
import {
    getTrackMetadata,
    normalizeLastFmArtist,
    normalizeLastFmTitle,
    parseArtists,
    searchTrack,
    type LastFmTrackMetadata,
} from './lastFmApi'

export type ResolvedLastFmTrack = {
    artist: string
    title: string
    album: string
    albumArtist: string
    mbid: string
    /** True when Last.fm's catalog confirmed the artist and title. */
    matched: boolean
}

type Candidate = { artist: string; title: string }

type TrackLike = Pick<Track, 'author' | 'title' | 'url' | 'playlist'> &
    Partial<Pick<Track, 'raw' | 'source'>>

// Only explicit credits split an artist: "A feat. B", "A ft. B", "A, B" and
// "A / B". "&", "x" and "with" stay, since they are part of real names
// ("Simon & Garfunkel"), and a leading "FT" is a name ("FT Island").
const FEATURE_CREDIT = /\s(?:feat\.?|ft\.|featuring)\s/i

function primary(artist: string): string {
    const first = normalizeLastFmArtist(cleanAuthor(artist))
    const credit = first.search(FEATURE_CREDIT)
    return (credit > 0 ? first.slice(0, credit) : first).trim()
}

function bareTitle(title: string): string {
    return normalizeLastFmTitle(cleanTitle(title)).trim()
}

/**
 * Catalog-shaped tracks (Spotify, or anything with an album in its raw
 * payload) already carry the real artist and title, so the author goes
 * first. Uploads (YouTube, SoundCloud) carry the artist in the title.
 */
function hasCatalogMetadata(track: TrackLike): boolean {
    if (trackSource(track as Track) === 'spotify') return true
    return Boolean(trackAlbumName(track as Track))
}

export function buildCandidates(track: TrackLike): Candidate[] {
    const author = track.author ?? ''
    const title = track.title ?? ''
    const fromAuthor: Candidate = {
        artist: primary(author),
        title: bareTitle(title),
    }
    const split = splitArtistAndSong(title, author)
    const fromTitle: Candidate | null = split
        ? { artist: primary(split.artist), title: bareTitle(split.song) }
        : null
    // A catalog title with a real hyphen ("Song - Part 2") is no upload:
    // its split only counts when the split artist is the credited one.
    const ordered = hasCatalogMetadata(track)
        ? [
              fromAuthor,
              fromTitle && sameWords(fromTitle.artist, fromAuthor.artist)
                  ? fromTitle
                  : null,
          ]
        : [fromTitle, fromAuthor]
    const seen = new Set<string>()
    const out: Candidate[] = []
    for (const candidate of ordered) {
        if (!candidate?.artist || !candidate.title) continue
        const key = `${normalizeText(candidate.artist)}::${normalizeText(candidate.title)}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push(candidate)
    }
    return out
}

/**
 * A search hit is only trusted when both its artist and its title show up
 * in what was played: track.search happily returns a cover or a namesake.
 */
function words(value: string): string {
    return ` ${value
        .normalize('NFKC')
        .toLowerCase()
        .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
        .trim()} `
}

function sameWords(a: string, b: string): boolean {
    return words(a) === words(b)
}

/**
 * A search hit is only trusted when both its artist and its title show up
 * in what was played as whole words: track.search happily returns a cover
 * or a namesake, and "Ángel" must not match "Luis Ángel".
 */
export function searchHitMatches(
    hit: { artist: string; title: string },
    track: TrackLike,
): boolean {
    const haystack = words(`${track.author ?? ''} ${track.title ?? ''}`)
    const artist = words(hit.artist)
    const title = words(bareTitle(hit.title))
    if (artist.trim().length < 2 || title.trim().length < 2) return false
    if (!haystack.includes(artist) || !haystack.includes(title)) return false
    // The artist must not be the tail of a longer credited name.
    const credited = words(primary(track.author ?? ''))
    const split = splitArtistAndSong(track.title ?? '', track.author)
    const fromTitle = split ? words(primary(split.artist)) : ''
    return [credited, fromTitle]
        .filter((name) => name.trim())
        .every((name) => name === artist || !name.includes(artist))
}

async function lookupCatalog(
    track: TrackLike,
    candidates: Candidate[],
): Promise<LastFmTrackMetadata | null> {
    for (const candidate of candidates) {
        const meta = await getTrackMetadata(candidate.artist, candidate.title, {
            exactArtist: true,
        })
        if (meta) return meta
        // "Drake & Rihanna" is not a catalog artist, "Drake" is. Tried only
        // after the full name, so "Simon & Garfunkel" still wins first.
        const lead = parseArtists(candidate.artist).primary
        if (lead && lead !== candidate.artist) {
            const leadMeta = await getTrackMetadata(lead, candidate.title, {
                exactArtist: true,
            })
            if (leadMeta) return leadMeta
        }
    }
    const best = candidates[0]
    if (!best) return null
    const hits = await searchTrack(`${best.artist} ${best.title}`)
    const hit = hits.find((h) => searchHitMatches(h, track))
    if (!hit) return null
    return (
        (await getTrackMetadata(hit.artist, hit.title)) ?? {
            artist: hit.artist,
            title: hit.title,
            album: '',
            albumArtist: '',
            mbid: '',
            duration: 0,
        }
    )
}

function sourceAlbum(track: TrackLike): string {
    const fromRaw = trackAlbumName(track as Track)
    if (fromRaw) return fromRaw
    return trackAlbumPosition(track)?.album ?? ''
}

// Now playing and the scrobble resolve the same track minutes apart; keep
// the answer so the second call costs no request.
const RESOLVED_CACHE = new LRUCache<string, ResolvedLastFmTrack>({
    max: 2000,
    ttl: 6 * 60 * 60 * 1000,
})

const IN_FLIGHT = new Map<string, Promise<ResolvedLastFmTrack | null>>()

/** Test hook: drop cached resolutions. */
export function __resetResolvedTrackCacheForTests(): void {
    RESOLVED_CACHE.clear()
    IN_FLIGHT.clear()
}

/**
 * Only catalog matches are cached: a miss can be a timeout or a read pause,
 * and the scrobble should try again once Last.fm answers.
 */
export async function resolveLastFmTrack(
    track: TrackLike,
): Promise<ResolvedLastFmTrack | null> {
    const cacheKey = `${track.url ?? ''}::${track.author ?? ''}::${track.title ?? ''}`
    const cached = RESOLVED_CACHE.get(cacheKey)
    if (cached) return cached
    const inFlight = IN_FLIGHT.get(cacheKey)
    if (inFlight) return inFlight
    const promise = resolveUncached(track)
    IN_FLIGHT.set(cacheKey, promise)
    try {
        const resolved = await promise
        if (resolved?.matched) RESOLVED_CACHE.set(cacheKey, resolved)
        return resolved
    } finally {
        IN_FLIGHT.delete(cacheKey)
    }
}

function pick(preferred: string | undefined, fallback: string): string {
    return preferred?.trim() || fallback
}

async function resolveUncached(
    track: TrackLike,
): Promise<ResolvedLastFmTrack | null> {
    const candidates = buildCandidates(track)
    const fallback = candidates[0]
    if (!fallback) return null
    const meta = await lookupCatalog(track, candidates)
    const artist = pick(meta?.artist, fallback.artist)
    const album = pick(meta?.album, sourceAlbum(track))
    return {
        artist,
        title: pick(meta?.title, fallback.title),
        album,
        albumArtist: pick(meta?.albumArtist, album ? artist : ''),
        mbid: meta?.mbid ?? '',
        matched: meta !== null,
    }
}
