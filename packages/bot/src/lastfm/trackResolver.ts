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

function primary(artist: string): string {
    return parseArtists(cleanAuthor(artist)).primary.trim()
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
    const ordered = hasCatalogMetadata(track)
        ? [fromAuthor, fromTitle]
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
export function searchHitMatches(
    hit: { artist: string; title: string },
    track: TrackLike,
): boolean {
    const haystack = normalizeText(`${track.author ?? ''} ${track.title ?? ''}`)
    const artist = normalizeText(hit.artist)
    const title = normalizeText(bareTitle(hit.title))
    if (artist.length < 2 || title.length < 2) return false
    return haystack.includes(artist) && haystack.includes(title)
}

async function lookupCatalog(
    track: TrackLike,
    candidates: Candidate[],
): Promise<LastFmTrackMetadata | null> {
    for (const candidate of candidates) {
        const meta = await getTrackMetadata(candidate.artist, candidate.title)
        if (meta) return meta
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
// the answer (misses included) so the second call costs no request.
const RESOLVED_CACHE = new LRUCache<string, ResolvedLastFmTrack>({
    max: 2000,
    ttl: 6 * 60 * 60 * 1000,
})

/** Test hook: drop cached resolutions. */
export function __resetResolvedTrackCacheForTests(): void {
    RESOLVED_CACHE.clear()
}

export async function resolveLastFmTrack(
    track: TrackLike,
): Promise<ResolvedLastFmTrack | null> {
    const cacheKey = `${track.url ?? ''}::${track.author ?? ''}::${track.title ?? ''}`
    const cached = RESOLVED_CACHE.get(cacheKey)
    if (cached) return cached
    const resolved = await resolveUncached(track)
    if (resolved) RESOLVED_CACHE.set(cacheKey, resolved)
    return resolved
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
