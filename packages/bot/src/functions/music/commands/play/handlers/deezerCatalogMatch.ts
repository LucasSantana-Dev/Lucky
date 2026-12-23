import type { Track } from 'discord-player'
import { escapeMarkdown } from 'discord.js'
// Subpaths, not '@lucky/shared/utils': specs that mock that barrel still get
// the real client, which DEEZER_DISABLED (tests/setup.ts) keeps offline.
import {
    searchDeezerCatalogTracks,
    type DeezerCatalogTrack,
} from '@lucky/shared/utils/deezer/deezerCatalog'
import { debugLog } from '@lucky/shared/utils/general/log'
import {
    cleanTitle,
    hasVersionMarker,
} from '../../../../../utils/music/searchQueryCleaner'
import { fieldTypoCost, typoCost, wordsOf } from './queryMatch'

// Deezer is the catalog of record (Luk, 2026-12-06): a plain /play text is
// named on Deezer first, so the song is found by its real title and artist
// and its card carries the album cover, without spending Spotify's
// development-mode quota. The audio still comes from YouTube/SoundCloud.
export const DEEZER_MATCH_TIMEOUT_MS = 1_200
const DEEZER_CANDIDATES = 5

export type DeezerMatch = DeezerCatalogTrack

function artistsOf(artist: string): string[] {
    return [artist, ...artist.split(/\s*[,;&]\s*|\s+(?:feat\.?|ft\.?)\s+/i)]
        .map((a) => a.trim())
        .filter(Boolean)
}

function wordCovered(queryWord: string, words: string[]): boolean {
    return words.some(
        (word) => word === queryWord || typoCost(word, queryWord) !== null,
    )
}

/**
 * True when the hit is what was typed: its whole title is in the query and
 * every typed word belongs to the title or the artist. "vampira" and
 * "vampira matue" take "Vampira, Matuê"; "musica triste pra chorar" takes
 * no "Música Triste", so a mood or a description keeps the old search.
 */
export function matchesQuery(hit: DeezerMatch, query: string): boolean {
    const queryWords = wordsOf(query)
    if (queryWords.length === 0) return false
    const title = cleanTitle(hit.title) || hit.title
    if (fieldTypoCost(title, queryWords) === null) return false
    const known = [
        ...wordsOf(hit.title),
        ...artistsOf(hit.artist).flatMap((a) => wordsOf(a)),
    ]
    return queryWords.every((word) => wordCovered(word, known))
}

/**
 * Deezer's first hit that is what was typed, or null (no hit, a vague query,
 * Deezer slow, failing or turned off with DEEZER_DISABLED). Never throws.
 */
export async function findDeezerMatch(
    query: string,
    timeoutMs = DEEZER_MATCH_TIMEOUT_MS,
): Promise<DeezerMatch | null> {
    return findMatch(query, timeoutMs, false)
}

/**
 * The same lookup for autoplay, which can wait and can do without it: it
 * keeps to its share of Deezer's quota, so a refill in many servers at once
 * does not shut Deezer for the people using /play. Null when no call is free
 * soon enough.
 */
export async function findDeezerMatchInBackground(
    query: string,
): Promise<DeezerMatch | null> {
    return findMatch(query, DEEZER_MATCH_TIMEOUT_MS, true)
}

async function findMatch(
    query: string,
    timeoutMs: number,
    background: boolean,
): Promise<DeezerMatch | null> {
    const text = query.trim()
    if (!text || /^https?:\/\//i.test(text)) return null
    const key = text.toLowerCase()
    const known = knownMatch(key)
    if (known !== undefined) return known
    if (background) {
        const waitMs = claimBackgroundCall()
        if (waitMs === null) return null
        if (waitMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, waitMs))
            // Someone else may have asked for this song during the wait.
            const answered = knownMatch(key)
            if (answered !== undefined) return answered
        }
    } else {
        recordCall(Date.now())
    }
    const asked = askDeezer(text, key, timeoutMs).finally(() => {
        pendingMatches.delete(key)
    })
    pendingMatches.set(key, asked)
    return asked
}

const pendingMatches = new Map<string, Promise<DeezerMatch | null>>()

/**
 * The cached answer, or the one on its way: /play asks while Discord still
 * acknowledges the command, then again when it searches.
 */
function knownMatch(
    key: string,
): DeezerMatch | null | Promise<DeezerMatch | null> | undefined {
    const cached = recallMatch(key)
    return cached !== undefined ? cached : pendingMatches.get(key)
}

// Deezer takes about 50 calls per 5 s and answers one more with a quota error
// that pauses every call for 30 s. After a deploy (23/12, twice) seven servers
// refilled autoplay at the same time and went over it. Autoplay stops at 35,
// and the rest is left for /play, suggestions and artist radios.
const QUOTA_WINDOW_MS = 5_000
const BACKGROUND_CALLS_PER_WINDOW = 35
const BACKGROUND_MAX_WAIT_MS = 2_000
/** When the latest calls went out or will go out, oldest first. */
let callTimes: number[] = []

function recordCall(at: number): void {
    callTimes.push(at)
    callTimes.sort((a, b) => a - b)
    callTimes = callTimes.slice(-BACKGROUND_CALLS_PER_WINDOW)
}

/** Books a call: ms to wait before making it, or null when that is too long. */
function claimBackgroundCall(): number | null {
    const now = Date.now()
    const full = callTimes.length >= BACKGROUND_CALLS_PER_WINDOW
    const at = full ? Math.max(now, callTimes[0] + QUOTA_WINDOW_MS) : now
    if (at - now > BACKGROUND_MAX_WAIT_MS) return null
    recordCall(at)
    return at - now
}

async function askDeezer(
    text: string,
    key: string,
    timeoutMs: number,
): Promise<DeezerMatch | null> {
    const hits = await searchDeezerCatalogTracks(
        text,
        DEEZER_CANDIDATES,
        AbortSignal.timeout(timeoutMs),
    ).catch((): DeezerMatch[] => [])
    const match = hits.find((hit) => matchesQuery(hit, text)) ?? null
    // The catalog client turns errors, timeouts and its quota pause into an
    // empty list, so an empty list is not an answer: the next try asks again.
    if (hits.length > 0) rememberMatch(key, match)
    debugLog({
        message: 'Play: Deezer catalog match',
        data: {
            query: text,
            hits: hits.length,
            match: match ? `${match.artist} - ${match.title}` : null,
        },
    })
    return match
}

// Autoplay asks Deezer for the same songs over and over (a similar artist's
// top tracks come back every few refills), ~300 ms each (Sentry spans,
// 13/12). A catalog entry does not change within the hour, so answers
// with hits, "no match" among them included, are kept that long.
const MATCH_CACHE_TTL_MS = 60 * 60 * 1000
const MATCH_CACHE_MAX = 1_000
const matchCache = new Map<
    string,
    { match: DeezerMatch | null; expiresAt: number }
>()

function recallMatch(key: string): DeezerMatch | null | undefined {
    const entry = matchCache.get(key)
    if (!entry) return undefined
    if (entry.expiresAt <= Date.now()) {
        matchCache.delete(key)
        return undefined
    }
    return entry.match
}

function rememberMatch(key: string, match: DeezerMatch | null): void {
    matchCache.delete(key)
    if (matchCache.size >= MATCH_CACHE_MAX) {
        const oldest = matchCache.keys().next().value
        if (oldest !== undefined) matchCache.delete(oldest)
    }
    matchCache.set(key, { match, expiresAt: Date.now() + MATCH_CACHE_TTL_MS })
}

/** Test hook: forgets every cached Deezer answer. */
export function clearDeezerMatchCacheForTests(): void {
    matchCache.clear()
    callTimes = []
}

/** The text the stream sources are searched with: "Artist Title". */
export function deezerSearchText(match: DeezerMatch): string {
    return `${match.artist} ${match.title}`
}

/**
 * Shows the found track under Deezer's title, artist and cover when it is
 * the same song (its title has every word of Deezer's, no remix or live
 * marker Deezer's title lacks, and the artist is credited). Otherwise the track keeps its own metadata.
 * Returns whether it was dressed.
 */
export function dressWithDeezer(
    track: Track | undefined,
    match: DeezerMatch,
): boolean {
    if (!track || !isDeezerSong(track, match)) return false
    // Same escaping the Track constructor applies to extractor titles.
    track.title = escapeMarkdown(match.title)
    track.cleanTitle = match.title
    track.author = match.artist
    const cover = match.coverUrl ?? match.imageUrl
    if (cover) track.thumbnail = cover
    track.description = `${track.title} by ${track.author}`
    const existing =
        track.metadata && typeof track.metadata === 'object'
            ? (track.metadata as Record<string, unknown>)
            : {}
    track.setMetadata({ ...existing, catalog: 'deezer' })
    return true
}

/**
 * True when the found track is Deezer's song: its title has every word of
 * Deezer's, no remix or live marker Deezer's title lacks, and the artist is
 * credited. Reads the track only.
 */
export function isDeezerSong(
    track: Pick<Track, 'title' | 'author'>,
    match: DeezerMatch,
): boolean {
    if (!track.title) return false
    const foundWords = wordsOf(cleanTitle(track.title))
    const title = cleanTitle(match.title) || match.title
    if (fieldTypoCost(title, foundWords) === null) return false
    if (isOtherVersion(track.title) && !isOtherVersion(match.title)) {
        return false
    }
    if (hasExtraFeature(track.title, match)) return false
    // The artist must be credited too, on the channel ("Matuê - Topic") or
    // in the title ("Matuê - Vampira"): a short title like "Vampira" is
    // also another artist's song, a cover or a lyric upload.
    const creditWords = [...wordsOf(track.author ?? ''), ...foundWords]
    const credited = artistsOf(match.artist).some(
        (artist) => fieldTypoCost(artist, creditWords) !== null,
    )
    return credited
}

// A remaster is the same recording, so it never tells two uploads apart.
// "(Live, Remastered 2007)" is still a live take.
const REMASTER_RE = /\bremaster(?:ed)?\b(?:\s\d{4}\b)?\s*/gi

function isOtherVersion(title: string): boolean {
    return hasVersionMarker(title.replaceAll(REMASTER_RE, ''))
}

const FEATURE_RE = /\b(?:feat(?:uring)?|ft)\b\.?\s*([^()[\]]+)/gi

/**
 * True when the upload credits a featured artist Deezer's song does not
 * have: "Sade - Young Lion featuring Schwanbeck & Slim Thug" is a fan remix
 * of Deezer's "Young Lion" by Sade (15/12), with no remix marker to catch.
 */
function hasExtraFeature(title: string, match: DeezerMatch): boolean {
    const known = new Set([...wordsOf(match.title), ...wordsOf(match.artist)])
    for (const [, names] of title.matchAll(FEATURE_RE)) {
        const words = wordsOf(names)
        if (words.some((word) => !known.has(word))) return true
    }
    return false
}
