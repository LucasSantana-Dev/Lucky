import { LRUCache } from 'lru-cache'
import { warnLog } from '@lucky/shared/utils'

/**
 * "Song DNA" from Genius: what the playing song takes from another one
 * (a sample, an interpolation, a cover or a remix). Only that direction is
 * kept: "sampled in" and "covered by" on Genius are mostly amateur uploads.
 *
 * Measured 2026-12-01 on the 250 most played tracks of a week: 14% have one
 * of these links on Genius (MusicBrainz had 1%). Genius asks for a commercial
 * license, so the panel line stays behind the SONG_DNA toggle, off by default.
 */

export type SongDnaKind = 'samples' | 'interpolates' | 'cover_of' | 'remix_of'

export type SongDnaLink = {
    kind: SongDnaKind
    title: string
    artist: string
    url: string
}

const KIND_PRIORITY: SongDnaKind[] = [
    'samples',
    'interpolates',
    'cover_of',
    'remix_of',
]

const API_BASE = 'https://api.genius.com'
const REQUEST_TIMEOUT_MS = 5_000
// After an auth failure or rate limit, stop calling Genius for a while.
const AUTH_PAUSE_MS = 60 * 60_000
const RATE_PAUSE_MS = 2 * 60_000

type CacheEntry = { link: SongDnaLink | null }

// The value is wrapped so "no link" (null) is cached too.
const cache = new LRUCache<string, CacheEntry>({
    max: 2_000,
    ttl: 24 * 60 * 60_000,
})
// Every panel waiting on the same lookup gets its redraw.
const inFlight = new Map<string, Set<(link: SongDnaLink) => void>>()
let pausedUntil = 0

type GeniusArtist = { name?: string }
type GeniusSong = {
    id?: number
    title?: string
    url?: string
    primary_artist?: GeniusArtist
}
type GeniusRelationship = {
    relationship_type?: string
    type?: string
    songs?: GeniusSong[]
}

const NOISE_WORDS = [
    'official',
    'video',
    'audio',
    'lyric',
    'visualizer',
    'clipe',
    'hd',
    '4k',
    'remaster',
    'explicit',
    'ao vivo',
    'live',
]
// Words that separate one credit from the next in "A, B & C feat. D".
const CREDIT_SEPARATORS = new Set([
    'x',
    'feat',
    'feat.',
    'ft',
    'ft.',
    'with',
    'and',
    '&',
    '+',
])

function squash(text: string): string {
    return text
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\p{M}]/gu, '')
}

/**
 * Drops "(Official Video)", "[Lyrics]" and the like in one pass; other
 * bracketed parts ("(Remix)", "(Single)") stay. No regex: titles are user
 * input and a backtracking pattern here would be a slow path.
 */
function dropNoiseGroups(text: string): string {
    let out = ''
    let i = 0
    while (i < text.length) {
        const ch = text[i]
        if (ch === '(' || ch === '[') {
            const close = text.indexOf(ch === '(' ? ')' : ']', i + 1)
            if (close > i) {
                const inner = text.slice(i + 1, close).toLowerCase()
                if (!NOISE_WORDS.some((w) => inner.includes(w))) {
                    out += text.slice(i, close + 1)
                }
                i = close + 1
                continue
            }
        }
        out += ch
        i++
    }
    return out.replace(/\s+/g, ' ').trim()
}

// Lowercases ASCII only, so indexes still line up with the original string.
function asciiLower(text: string): string {
    return text.replace(/[A-Z]/g, (c) => c.toLowerCase())
}

const FEAT_GROUPS = [' (feat.', ' (feat ', ' (ft.', ' (ft ', ' (featuring ']
const FEAT_TRAILING = [' feat.', ' feat ', ' ft.', ' ft ', ' featuring ']

/** Drops "(feat. X)" groups and a trailing "feat. X", keeping "(Remix)" and the like. */
function cutFeaturing(title: string): string {
    let out = title
    for (;;) {
        const lower = asciiLower(out)
        const open = Math.min(
            ...FEAT_GROUPS.map((m) => {
                const at = lower.indexOf(m)
                return at < 0 ? Infinity : at
            }),
        )
        if (open === Infinity) break
        const close = out.indexOf(')', open)
        out =
            close < 0
                ? out.slice(0, open)
                : out.slice(0, open) + out.slice(close + 1)
    }
    const lower = asciiLower(out)
    const trailing = Math.min(
        ...FEAT_TRAILING.map((m) => {
            const at = lower.indexOf(m)
            return at < 0 ? out.length : at
        }),
    )
    return out.slice(0, trailing).trim()
}

function stripSuffix(text: string, suffix: string): string {
    return text.toLowerCase().endsWith(suffix.toLowerCase())
        ? text.slice(0, text.length - suffix.length).trim()
        : text
}

/** "A, B & C feat. D" to its single credits, so "Artist" never matches "Artist B". */
function credits(artist: string): string[] {
    const out: string[] = []
    let current: string[] = []
    const flush = () => {
        const credit = squash(current.join(''))
        if (credit) out.push(credit)
        current = []
    }
    for (const part of artist.split(',')) {
        for (const word of part.split(' ')) {
            if (CREDIT_SEPARATORS.has(word.toLowerCase())) flush()
            else current.push(word)
        }
        flush()
    }
    return out
}

/** discord-player escapes Markdown in titles; Genius needs the plain text. */
export function unescapeMarkdown(text: string): string {
    return text.replace(/\\([\\*_~`|>#[\]()-])/g, '$1')
}

/** YouTube titles to a "title" and "artist" Genius can search for. */
export function cleanTrackQuery(
    rawTitle: string,
    rawAuthor: string,
): { title: string; artist: string } {
    let title = dropNoiseGroups(rawTitle)
    let artist = rawAuthor.trim()
    for (const suffix of ['- Topic', '-Topic', 'VEVO', 'Official']) {
        artist = stripSuffix(artist, suffix)
    }
    const dash = title.indexOf(' - ')
    if (dash > 0) {
        const left = title.slice(0, dash)
        const right = title.slice(dash + 3)
        const a = squash(artist)
        const l = squash(left)
        if (!a || a.includes(l) || l.includes(a)) {
            artist = left.trim()
            title = right.trim()
        }
    }
    return { title: cutFeaturing(title), artist }
}

function sameSong(hit: GeniusSong, title: string, artist: string): boolean {
    const wantTitle = squash(title)
    const gotTitle = squash(cutFeaturing(dropNoiseGroups(hit.title ?? '')))
    if (!wantTitle || gotTitle !== wantTitle) return false
    // Without an artist the exact title is all there is to go on.
    if (!artist) return true
    const got = credits(hit.primary_artist?.name ?? '')
    const want = credits(artist)
    return got.some((g) => want.includes(g))
}

/** The first link worth showing, in {@link KIND_PRIORITY} order. */
export function pickSongDnaLink(
    relationships: GeniusRelationship[] | undefined,
): SongDnaLink | null {
    for (const kind of KIND_PRIORITY) {
        const rel = relationships?.find(
            (r) => (r.relationship_type ?? r.type) === kind,
        )
        const song = rel?.songs?.find((s) => s.title && s.url)
        if (song?.title && song.url) {
            return {
                kind,
                title: song.title,
                artist: song.primary_artist?.name ?? '',
                url: song.url,
            }
        }
    }
    return null
}

class GeniusUnavailable extends Error {}

async function geniusGet<T>(
    token: string,
    path: string,
    params: Record<string, string>,
): Promise<T | null> {
    const url = `${API_BASE}${path}?${new URLSearchParams(params).toString()}`
    const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (res.status === 401 || res.status === 403) {
        pausedUntil = Date.now() + AUTH_PAUSE_MS
        warnLog({
            message: 'songDna: Genius refused the token, pausing for 1 h',
            data: { status: res.status },
        })
        throw new GeniusUnavailable()
    }
    if (res.status === 429) {
        pausedUntil = Date.now() + RATE_PAUSE_MS
        throw new GeniusUnavailable()
    }
    if (res.status === 404) return null
    // Outages are not "no match": throw so nothing gets cached.
    if (!res.ok) throw new Error(`Genius responded ${res.status}`)
    const body = (await res.json()) as { response?: T }
    return body.response ?? null
}

async function lookup(
    token: string,
    rawTitle: string,
    rawAuthor: string,
): Promise<SongDnaLink | null> {
    const { title, artist } = cleanTrackQuery(rawTitle, rawAuthor)
    if (!title) return null
    const search = await geniusGet<{ hits?: { result?: GeniusSong }[] }>(
        token,
        '/search',
        { q: `${title} ${artist}`.trim() },
    )
    const hit = search?.hits
        ?.slice(0, 5)
        .map((h) => h.result)
        .find((r): r is GeniusSong => !!r?.id && sameSong(r, title, artist))
    if (!hit?.id) return null
    const song = await geniusGet<{
        song?: { song_relationships?: GeniusRelationship[] }
    }>(token, `/songs/${hit.id}`, { text_format: 'plain' })
    return pickSongDnaLink(song?.song?.song_relationships)
}

function cacheKey(title: string, author: string): string {
    return `${title}\u0000${author}`.toLowerCase()
}

export type SongDnaCacheRead =
    { state: 'ready'; link: SongDnaLink | null } | { state: 'pending' }

/**
 * Reads the cache without waiting on Genius. On a miss it starts the lookup
 * and calls `onReady` once, only when a link was found, so the caller can
 * redraw. Without GENIUS_ACCESS_TOKEN it always answers "no link".
 */
export function readSongDna(
    title: string,
    author: string,
    onReady?: (link: SongDnaLink) => void,
): SongDnaCacheRead {
    const token = process.env.GENIUS_ACCESS_TOKEN?.trim()
    if (!token) return { state: 'ready', link: null }
    const key = cacheKey(title, author)
    const cached = cache.get(key)
    if (cached) return { state: 'ready', link: cached.link }
    if (Date.now() < pausedUntil) return { state: 'ready', link: null }
    const waiting = inFlight.get(key)
    if (waiting) {
        if (onReady) waiting.add(onReady)
        return { state: 'pending' }
    }
    const callbacks = new Set<(link: SongDnaLink) => void>()
    if (onReady) callbacks.add(onReady)
    inFlight.set(key, callbacks)
    void lookup(token, unescapeMarkdown(title), unescapeMarkdown(author))
        .then((link) => {
            cache.set(key, { link })
            if (link) for (const cb of callbacks) cb(link)
        })
        .catch((error: unknown) => {
            if (!(error instanceof GeniusUnavailable)) {
                warnLog({ message: 'songDna: Genius lookup failed', error })
            }
        })
        .finally(() => inFlight.delete(key))
    return { state: 'pending' }
}

/** Test seam: forget cached lookups and any pause. */
export function resetSongDnaCache(): void {
    cache.clear()
    inFlight.clear()
    pausedUntil = 0
}
