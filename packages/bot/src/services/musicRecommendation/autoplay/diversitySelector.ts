import type { Track, GuildQueue } from 'discord-player'
import { LRUCache } from 'lru-cache'
import { debugLog } from '@lucky/shared/utils'
import {
    extractSongCore,
    cleanTitle,
    cleanAuthor,
    songIdentityKeys,
    songTitleHalves,
} from '../../../utils/music/searchQueryCleaner'
import { primaryArtistKey } from '../../../utils/music/trackNormalization'
import { isLevenshteinSimilarAtLeast } from '@lucky/shared/utils/similarity'
import { markAndRecordAutoplayTrack } from './queueMarkers'
import type { WhyPlayedContext } from './whyPlayed'
import { extractYouTubeVideoId, seedFirstTier } from './scoringUtils'
import { trackSource, trackAlbumName } from '../../../utils/music/trackFields'
import type { RecommendationBasis } from './recommendationBasis.js'
import { getAllHistoryTracks } from '../../../utils/music/historyTracks'

interface ScoredTrack {
    track: Track
    score: number
    basis: RecommendationBasis
}

const MAX_TRACKS_PER_ARTIST = 2
const MAX_TRACKS_PER_SOURCE = 3
const FUZZY_TITLE_THRESHOLD = 0.75

// Song-identity keys (see songIdentityKeys), so another upload or a cover of
// a song that already played is caught even when its title carries different
// noise ("(SOS Tour Recap)", "ft. T-Pain", "(Lyrics)"). Prefixed with "::" so
// the fuzzy title loop below, which skips "::" keys, matches them exactly.
/**
 * The song part of a title, without brackets or descriptors, when it can be
 * told apart: "Don't Stop Me Now (BBC)" gives "dontstopmenow". For "A - B"
 * with neither half the author it is either Spotify's "Song - Descriptor" or
 * a fan channel's "Artist - Song"; Spotify never puts the artist in the
 * title, so only a Spotify track's left half is used. Otherwise nothing:
 * keying on "Queen" from "Queen - Barracuda" would match unrelated songs.
 */
function songHalfOf(track: { title?: string; source?: unknown }): string[] {
    const halves = songTitleHalves(track.title ?? '')
    if (halves.length === 1) return halves
    if (halves.length === 2 && trackSource(track as Track) === 'spotify') {
        return [halves[0]]
    }
    return []
}

// #3152: "Chama os Mulekes" (Spotify) and "Chama os Muleke - ConeCrewDiretoria"
// (a YouTube re-upload) share no exact key, so each half of a title is also
// recorded as "half::<key>::<seconds>" and compared fuzzily, with duration as
// the tiebreak. Halves under 5 chars are too generic to compare.
const MIN_HALF_LENGTH = 5
const HALF_DURATION_TOLERANCE_MS = 5000
const HALF_DURATION_TOLERANCE_RATIO = 0.05

function durationKeyPart(track: { durationMS?: number }): string {
    const ms = track.durationMS
    return typeof ms === 'number' && ms > 0
        ? String(Math.round(ms / 1000))
        : '?'
}

function titleHalfKeys(track: {
    title?: string
    durationMS?: number
}): string[] {
    const duration = durationKeyPart(track)
    return songTitleHalves(track.title ?? '')
        .filter((half) => half.length >= MIN_HALF_LENGTH)
        .map((half) => `half::${half}::${duration}`)
}

// Two uploads of one song differ by an intro or trimmed silence, not by
// minutes: allow 5s or 5% of the longer one. An unknown duration on either
// side is not a match, so a missing value never hides a distinct song.
function durationsClose(historySeconds: string, candidateMs?: number): boolean {
    if (historySeconds === '?' || !candidateMs || candidateMs <= 0) return false
    const historyMs = Number(historySeconds) * 1000
    const tolerance = Math.max(
        HALF_DURATION_TOLERANCE_MS,
        Math.max(historyMs, candidateMs) * HALF_DURATION_TOLERANCE_RATIO,
    )
    return Math.abs(historyMs - candidateMs) <= tolerance
}

function matchesPlayedHalf(
    track: { title?: string; durationMS?: number },
    excludedKeys: Set<string>,
): boolean {
    const halves = songTitleHalves(track.title ?? '').filter(
        (half) => half.length >= MIN_HALF_LENGTH,
    )
    if (halves.length === 0) return false
    for (const played of fuzzyIndexOf(excludedKeys).halves) {
        // Duration first: one subtraction rules out most played songs
        // before any edit-distance work.
        if (!durationsClose(played.seconds, track.durationMS)) continue
        if (
            halves.some((half) =>
                isLevenshteinSimilarAtLeast(
                    half,
                    played.half,
                    FUZZY_TITLE_THRESHOLD,
                ),
            )
        ) {
            return true
        }
    }
    return false
}

/**
 * Pre-split view of an excluded-key set for the fuzzy checks, so a refill
 * does not re-split and re-filter every key for every candidate. Keyed by
 * the Set itself; selection only ever adds keys (never deletes), and a Set
 * iterates in insertion order, so new keys are indexed by skipping the ones
 * already seen.
 */
type FuzzyKeyIndex = {
    seen: number
    titles: string[]
    halves: { half: string; seconds: string }[]
}

const fuzzyKeyIndexes = new WeakMap<Set<string>, FuzzyKeyIndex>()

function fuzzyIndexOf(keys: Set<string>): FuzzyKeyIndex {
    let index = fuzzyKeyIndexes.get(keys)
    if (!index || index.seen > keys.size) {
        index = { seen: 0, titles: [], halves: [] }
        fuzzyKeyIndexes.set(keys, index)
    }
    if (index.seen === keys.size) return index
    let position = 0
    for (const key of keys) {
        if (position++ < index.seen) continue
        if (key.startsWith('half::')) {
            const [, half, seconds] = key.split('::')
            index.halves.push({ half: half ?? '', seconds: seconds ?? '' })
        } else if (!key.includes('::') && key.length >= 5) {
            index.titles.push(key)
        }
    }
    index.seen = keys.size
    return index
}

function songKeysOf(track: { title?: string; author?: string }): string[] {
    return songIdentityKeys(track.title ?? '', track.author).map(
        (key) => `song::${key}`,
    )
}

// #2667: autoplay used to write a track_history row when it queued a pick, so
// the next replenish would not pick it again, but that row counted as a play
// even when the track never played. The queue, the player's history and the
// rows written when a track actually plays already cover the exclusion; this
// covers a pick that was queued and then cleared or removed before it played.
const RECOMMENDED_TTL_MS = 2 * 60 * 60 * 1000

type RememberedPick = { title?: string; author?: string; at: number }

// Per guild, each pick keyed by URL with its own timestamp: the LRU bounds
// memory, the timestamp bounds how long one pick stays excluded. Title and
// author are kept so the same song from another URL is excluded too.
const recentlyRecommended = new LRUCache<string, Map<string, RememberedPick>>({
    max: 1000,
    ttl: RECOMMENDED_TTL_MS,
})

function rememberRecommended(guildId: string, track: Track): void {
    const picks = recentlyRecommended.get(guildId) ?? new Map()
    picks.set(track.url, {
        title: track.title,
        author: track.author,
        at: Date.now(),
    })
    recentlyRecommended.set(guildId, picks)
}

/** The guild's picks from the last 2 hours; older ones are dropped. */
function recentPicks(
    queue: GuildQueue,
): Array<{ url: string; title?: string; author?: string }> {
    const picks = queue.guild
        ? recentlyRecommended.get(queue.guild.id)
        : undefined
    if (!picks) return []
    const cutoff = Date.now() - RECOMMENDED_TTL_MS
    const live: Array<{ url: string; title?: string; author?: string }> = []
    for (const [url, pick] of picks) {
        if (pick.at < cutoff) picks.delete(url)
        else live.push({ url, title: pick.title, author: pick.author })
    }
    return live
}

export function __resetRecentlyRecommendedForTests(): void {
    recentlyRecommended.clear()
}

function randomJitter(max: number): number {
    return Math.random() * max // NOSONAR - non-cryptographic jitter for diversity selection
}

function normalizeText(value?: string): string {
    return (value ?? '')
        .toLowerCase()
        .replaceAll(/[^a-z0-9]+/g, '')
        .trim()
}

function normalizeTrackKey(title?: string, author?: string): string {
    const cleanedTitle = title ? cleanTitle(title) : ''
    const primaryAuthor = author
        ? stripFeaturing(cleanAuthor(author).split(',')[0] ?? '').trim()
        : ''
    return `${normalizeText(cleanedTitle)}::${normalizeText(primaryAuthor)}`
}

function normalizeTitleOnly(title?: string): string {
    return normalizeText(title ? cleanTitle(title) : '')
}

function stripFeaturing(author: string): string {
    const lower = author.toLowerCase()
    let cut = author.length
    for (const marker of [' feat ', ' feat.', ' ft ', ' ft.']) {
        const idx = lower.indexOf(marker)
        if (idx >= 0 && idx < cut) cut = idx
    }
    let result = author.slice(0, cut)
    let i = 0
    while (i < result.length) {
        const open = result.indexOf('(', i)
        if (open === -1) break
        const close = result.indexOf(')', open + 1)
        if (close === -1) break
        const inner = result.slice(open + 1, close).toLowerCase()
        if (
            inner.includes('feat') ||
            inner.startsWith('ft ') ||
            inner.startsWith('ft.')
        ) {
            result = (result.slice(0, open) + result.slice(close + 1)).trim()
            i = 0
        } else {
            i = close + 1
        }
    }
    return result.trim()
}

const VARIANT_KEYWORDS = [
    'remastered',
    'remaster',
    'remixed',
    'remix',
    'radio edit',
    'extended mix',
    'club mix',
    'vip mix',
    'edit',
    'version',
    'acoustic',
    'live',
    'cover',
]

function startsWithYear(s: string): boolean {
    return (
        s.length >= 5 &&
        s[4] === ' ' &&
        s[0] >= '0' &&
        s[0] <= '9' &&
        s[1] >= '0' &&
        s[1] <= '9' &&
        s[2] >= '0' &&
        s[2] <= '9' &&
        s[3] >= '0' &&
        s[3] <= '9'
    )
}

function stripVariantSuffix(title: string): string {
    const lower = title.toLowerCase()
    const trimmedLower = lower.trimEnd()

    for (const [openChar, closeChar] of [
        ['(', ')'],
        ['[', ']'],
    ] as [string, string][]) {
        if (trimmedLower[trimmedLower.length - 1] !== closeChar) continue
        const lastOpen = trimmedLower.lastIndexOf(openChar)
        if (lastOpen < 0) continue
        let inner = trimmedLower
            .slice(lastOpen + 1, trimmedLower.length - 1)
            .trim()
        if (startsWithYear(inner)) inner = inner.slice(5)
        if (
            VARIANT_KEYWORDS.some(
                (v) => inner === v || inner.startsWith(v + ' '),
            )
        ) {
            return title.slice(0, lastOpen).trimEnd()
        }
    }

    for (const sep of [' - ', ' – ']) {
        const idx = lower.lastIndexOf(sep)
        if (idx < 0) continue
        let rest = lower.slice(idx + sep.length).trimEnd()
        if (startsWithYear(rest)) rest = rest.slice(5)
        if (
            VARIANT_KEYWORDS.some((v) => rest === v || rest.startsWith(v + ' '))
        ) {
            return title.slice(0, idx).trimEnd()
        }
    }
    return title
}

export function buildExcludedUrls(
    queue: GuildQueue,
    currentTrack: Track,
    historyTracks: Track[],
    persistentHistory: { url: string }[] = [],
): Set<string> {
    const allHistoryTracks = getAllHistoryTracks(queue)
    const mostRecentHistoryUrl = allHistoryTracks[0]?.url
    const mostRecentPersistentUrl = persistentHistory[0]?.url
    const allUrls = [
        currentTrack.url,
        ...historyTracks.map((t) => t.url),
        ...queue.tracks.toArray().map((t) => t.url),
        ...persistentHistory.map((e) => e.url).filter(Boolean),
        ...(mostRecentHistoryUrl ? [mostRecentHistoryUrl] : []),
        ...(mostRecentPersistentUrl ? [mostRecentPersistentUrl] : []),
        ...recentPicks(queue).map((p) => p.url),
    ]
    const result = new Set<string>()
    for (const url of allUrls) {
        if (url) {
            result.add(url)
            const vid = extractYouTubeVideoId(url)
            if (vid) result.add(vid)
        }
    }
    return result
}

export function buildExcludedKeys(
    queue: GuildQueue,
    currentTrack: Track,
    historyTracks: Track[],
    persistentHistory: { title: string; author: string }[] = [],
): Set<string> {
    const allTracks: {
        title?: string
        author?: string
        durationMS?: number
    }[] = [
        currentTrack,
        ...historyTracks,
        ...queue.tracks.toArray(),
        ...persistentHistory,
        ...recentPicks(queue),
    ]
    const keys: string[] = []
    for (const t of allTracks) {
        keys.push(normalizeTrackKey(t.title, t.author))
        keys.push(normalizeTitleOnly(t.title))
        const variantStripped = stripVariantSuffix(t.title ?? '')
        if (variantStripped) keys.push(normalizeTitleOnly(variantStripped))
        const core = extractSongCore(t.title ?? '', t.author)
        if (core) keys.push(normalizeText(core))
        keys.push(...songKeysOf(t))
        keys.push(...titleHalfKeys(t))
    }
    return new Set(keys)
}

// These keys keep only a-z and 0-9, so a Japanese, Korean or Cyrillic title
// comes out empty ("" or "::artist"). Every such song then shares one key, and
// once one of them had played, every other one counted as a duplicate:
// autoplay found nothing new in a J-pop session and looped its history for
// hours (2026-11-28). Such a key identifies no song; the Unicode-aware
// song:: keys and the URL still catch a real repeat.
const NO_KEY = '\u0000'

function usableKey(key: string): string {
    return key === '' || key.startsWith('::') ? NO_KEY : key
}

export function isDuplicateCandidate(
    track: Track,
    excludedUrls: Set<string>,
    excludedKeys: Set<string>,
): boolean {
    if (track.url) {
        if (excludedUrls.has(track.url)) return true
        const vid = extractYouTubeVideoId(track.url)
        if (vid && excludedUrls.has(vid)) return true
    }
    if (
        excludedKeys.has(
            usableKey(normalizeTrackKey(track.title, track.author)),
        )
    )
        return true
    if (excludedKeys.has(usableKey(normalizeTitleOnly(track.title))))
        return true
    if (songKeysOf(track).some((key) => excludedKeys.has(key))) return true
    // The candidate's song half against songs already played: "Don't Stop Me
    // Now - ...Revisited" is the "Don't Stop Me Now" that just played.
    if (songHalfOf(track).some((half) => excludedKeys.has(`song::${half}`)))
        return true
    const core = extractSongCore(track.title ?? '', track.author)
    if (core !== null && excludedKeys.has(usableKey(normalizeText(core))))
        return true

    if (matchesPlayedHalf(track, excludedKeys)) return true

    const candidateTitle = normalizeTitleOnly(track.title)
    const candidateTitleStripped = normalizeTitleOnly(
        stripVariantSuffix(track.title ?? ''),
    )
    if (candidateTitleStripped && excludedKeys.has(candidateTitleStripped))
        return true
    if (candidateTitle.length >= 5) {
        for (const key of fuzzyIndexOf(excludedKeys).titles) {
            if (
                isLevenshteinSimilarAtLeast(
                    candidateTitle,
                    key,
                    FUZZY_TITLE_THRESHOLD,
                )
            ) {
                return true
            }
        }
    }
    return false
}

// Unicode-aware, unlike normalizeText: a Cyrillic or CJK name must not
// collapse to an empty key and silently skip cover detection.
function identityKey(value?: string): string {
    return (value ?? '')
        .normalize('NFKC')
        .toLowerCase()
        .replaceAll(/[^\p{L}\p{N}\p{M}]+/gu, '')
}

// "RamJamVEVO" and "Ram Jam - Topic" are Ram Jam's own channels.
// "Queen Official" and "Kid Abelha Oficial" too: an artist's own channel is
// that artist, or its originals read as covers of themselves.
function coverArtistKey(author?: string): string {
    return identityKey(primaryArtistKey(author ?? '')).replace(
        /(?:vevo|topic|official|oficial)$/,
        '',
    )
}

// "Lost Panda - Aerosmith - Dream On (Lyrics)", "Ram Jam | Black Betty".
function titleSegmentKeys(title?: string): Set<string> {
    return new Set(
        // Brackets dropped first: "Adele (Lyrics)" credits Adele.
        (title ?? '')
            .replaceAll(/\([^)]*\)|\[[^\]]*\]/g, ' ') // NOSONAR S5852 - each class stops at its closing bracket, linear
            .split(/\s+[-–—:/]\s+|\s*[|"“”]\s*/)
            .map((segment) => identityKey(segment))
            .filter(Boolean),
    )
}

function songKeys(track: Track): string[] {
    const title = track.title ?? ''
    const keys = [identityKey(cleanTitle(stripVariantSuffix(title)))]
    const core = extractSongCore(title, track.author)
    if (core) keys.push(identityKey(core))
    // "Uploader - Artist - Song": extractSongCore keeps "Artist - Song".
    const segments = cleanTitle(title).split(/\s+[-–—]\s+/)
    if (segments.length >= 3) keys.push(identityKey(segments.at(-1)))
    // Bracket and descriptor suffixes the variant list does not know: "(BBC)",
    // "- With Long-Lost Guitars".
    keys.push(...songHalfOf(track).map((half) => identityKey(half)))
    return [...new Set(keys.filter(Boolean))]
}

/**
 * Candidates that are another artist's version of a song whose original is
 * also in the batch. A listener who asks for related music does not want a
 * cover: on 2026-11-13 Shinedown's "Simple Man" outscored Lynyrd Skynyrd's
 * own, because recency decay had pushed the seed artist down.
 *
 * Per song, the original is the artist with the most versions in the batch;
 * an upload whose title names a batch artist ("Lost Panda - Aerosmith -
 * Dream On") counts for that artist too. A top tie goes to the seed artist,
 * or is left alone: nothing is dropped when the original is unclear.
 */
function findCoverCandidates(
    candidates: ScoredTrack[],
    seedArtistKey: string,
): Set<ScoredTrack> {
    const credits = creditedArtists(candidates)
    const seed = identityKey(seedArtistKey)
    const covers = new Set<ScoredTrack>()
    for (const members of groupBySong(candidates).values()) {
        const original = originalArtist(members, credits, seed)
        if (!original) continue
        for (const c of members) {
            if (!credits.get(c)?.has(original)) covers.add(c)
        }
    }
    return covers
}

// Each candidate's own artist, plus any batch artist that is a whole title
// segment: a bare substring would credit "Heart" for "Heart of Gold".
function creditedArtists(
    candidates: ScoredTrack[],
): Map<ScoredTrack, Set<string>> {
    const artistOf = new Map(
        candidates.map((c) => [c, coverArtistKey(c.track.author)]),
    )
    const batchArtists = [...new Set(artistOf.values())].filter(Boolean)
    return new Map(
        candidates.map((c) => {
            const segments = titleSegmentKeys(c.track.title)
            const own = artistOf.get(c)
            const credited = batchArtists.filter((a) => segments.has(a))
            return [c, new Set(own ? [own, ...credited] : credited)]
        }),
    )
}

function groupBySong(candidates: ScoredTrack[]): Map<string, ScoredTrack[]> {
    const groups = new Map<string, ScoredTrack[]>()
    for (const c of candidates) {
        for (const key of songKeys(c.track)) {
            groups.set(key, [...(groups.get(key) ?? []), c])
        }
    }
    return groups
}

// The artist with the most versions of the song; a tie goes to the seed
// artist, else null (unclear, so nothing is dropped).
function originalArtist(
    members: ScoredTrack[],
    credits: Map<ScoredTrack, Set<string>>,
    seed: string,
): string | null {
    const votes = new Map<string, number>()
    for (const artist of members.flatMap((c) => [...(credits.get(c) ?? [])])) {
        votes.set(artist, (votes.get(artist) ?? 0) + 1)
    }
    if (votes.size < 2) return null
    const top = Math.max(...votes.values())
    const leaders = [...votes].filter(([, n]) => n === top).map(([a]) => a)
    if (leaders.length === 1) return leaders[0]
    return leaders.includes(seed) ? seed : null
}

export function selectDiverseCandidates(
    candidates: Map<string, ScoredTrack>,
    missingTracks: number,
    maxPerArtist = MAX_TRACKS_PER_ARTIST,
    maxPerSource = MAX_TRACKS_PER_SOURCE,
    seedArtistKey = '',
    reserveAnchor = false,
    /** Picks left per artist under the recent share limit (artistShare.ts). */
    artistRoom?: ReadonlyMap<string, number>,
): ScoredTrack[] {
    const jitteredCandidates = Array.from(candidates.values()).map((c) => ({
        ...c,
        jitteredScore: c.score + randomJitter(0.02),
    })) as (ScoredTrack & { jitteredScore: number })[]

    const sortedCandidates = jitteredCandidates.sort(
        (a, b) =>
            seedFirstTier(a) - seedFirstTier(b) ||
            b.jitteredScore - a.jitteredScore,
    )
    // Keep one slot for the seed's own artist and related artists, so a
    // strong liked profile cannot fill the whole buffer (#2961).
    if (reserveAnchor) {
        const anchorIndex = sortedCandidates.findIndex(
            (c) => c.basis.source === 'seed-similar' && c.score > 0,
        )
        if (anchorIndex > 0) {
            const [anchor] = sortedCandidates.splice(anchorIndex, 1)
            sortedCandidates.unshift(anchor)
        }
    }
    const selected: ScoredTrack[] = []
    const artistCount = new Map<string, number>(
        seedArtistKey ? [[seedArtistKey, 1]] : [],
    )
    const picksByArtist = new Map<string, number>()
    const sourceCount = new Map<string, number>()
    const selectedTitleKeys = new Set<string>()
    const selectedAlbums = new Set<string>()
    const covers = findCoverCandidates(sortedCandidates, seedArtistKey)

    for (const candidate of sortedCandidates) {
        if (covers.has(candidate)) continue
        // Primary artist, so "Artist, Remixer" shares the cap with "Artist".
        const artistKey = primaryArtistKey(candidate.track.author)
        const sourceKey = (
            trackSource(candidate.track) ?? 'unknown'
        ).toLowerCase()
        const titleKey = normalizeTitleOnly(candidate.track.title)
        const albumName = trackAlbumName(candidate.track)?.toLowerCase() ?? ''
        const core = extractSongCore(
            candidate.track.title ?? '',
            candidate.track.author,
        )
        const coreKey = core ? normalizeText(core) : null

        if ((artistCount.get(artistKey) ?? 0) >= maxPerArtist) continue
        const room = artistRoom?.get(artistKey)
        if (room !== undefined && (picksByArtist.get(artistKey) ?? 0) >= room)
            continue
        if ((sourceCount.get(sourceKey) ?? 0) >= maxPerSource) continue
        if (albumName && selectedAlbums.has(albumName)) {
            const jitteredScore = candidate.jitteredScore - 0.12
            if (jitteredScore < 0) continue
        }
        if (selectedTitleKeys.has(titleKey || artistKey)) continue
        if (coreKey && selectedTitleKeys.has(coreKey)) continue
        const songKeys = songKeysOf(candidate.track)
        if (songKeys.some((key) => selectedTitleKeys.has(key))) continue

        selected.push(candidate)
        artistCount.set(artistKey, (artistCount.get(artistKey) ?? 0) + 1)
        picksByArtist.set(artistKey, (picksByArtist.get(artistKey) ?? 0) + 1)
        sourceCount.set(sourceKey, (sourceCount.get(sourceKey) ?? 0) + 1)
        selectedTitleKeys.add(titleKey || artistKey)
        if (coreKey) selectedTitleKeys.add(coreKey)
        for (const key of songKeys) selectedTitleKeys.add(key)
        if (albumName) selectedAlbums.add(albumName)
        if (selected.length >= missingTracks) {
            break
        }
    }

    return selected
}

/** What the "why it played" line can name: the seed song and the requester. */
function whyContextOf(
    queue: GuildQueue,
    requestedById?: string,
    seedTitle?: string,
): WhyPlayedContext {
    const member = requestedById
        ? queue.guild.members?.cache?.get(requestedById)
        : undefined
    return {
        seedTitle: seedTitle ?? queue.currentTrack?.title,
        requesterName: member?.displayName,
    }
}

export async function addSelectedTracks(
    queue: GuildQueue,
    selected: ScoredTrack[],
    excludedUrls: Set<string>,
    excludedKeys: Set<string>,
    requestedById?: string,
    mode?: 'similar' | 'discover' | 'popular',
    seedTitle?: string,
): Promise<void> {
    const telemetryWrites: Promise<void>[] = []
    const guildId = queue.guild.id
    const whyContext = whyContextOf(queue, requestedById, seedTitle)

    for (const candidate of selected) {
        telemetryWrites.push(
            markAndRecordAutoplayTrack(
                candidate.track,
                candidate.basis,
                guildId,
                requestedById,
                mode,
                whyContext,
            ),
        )
        queue.addTrack(candidate.track)
        excludedUrls.add(candidate.track.url)
        const vid = extractYouTubeVideoId(candidate.track.url)
        if (vid) excludedUrls.add(vid)
        excludedKeys.add(
            normalizeTrackKey(candidate.track.title, candidate.track.author),
        )
        excludedKeys.add(normalizeTitleOnly(candidate.track.title))
        const core = extractSongCore(
            candidate.track.title ?? '',
            candidate.track.author,
        )
        if (core) excludedKeys.add(normalizeText(core))
        for (const key of songKeysOf(candidate.track)) excludedKeys.add(key)
        rememberRecommended(guildId, candidate.track)
    }

    await Promise.all(telemetryWrites)
}

export function purgeDuplicatesOfCurrentTrack(
    queue: GuildQueue,
    currentTrack: Track,
): Track[] {
    const urls = new Set<string>()
    if (currentTrack.url) {
        urls.add(currentTrack.url)
        const vid = extractYouTubeVideoId(currentTrack.url)
        if (vid) urls.add(vid)
    }
    const keys = new Set<string>()
    keys.add(normalizeTrackKey(currentTrack.title, currentTrack.author))
    keys.add(normalizeTitleOnly(currentTrack.title))
    const core = extractSongCore(currentTrack.title ?? '', currentTrack.author)
    if (core) keys.add(normalizeText(core))
    for (const key of songKeysOf(currentTrack)) keys.add(key)

    const removed: Track[] = []
    for (const track of queue.tracks.toArray()) {
        if (isDuplicateCandidate(track, urls, keys)) {
            queue.node.remove(track)
            removed.push(track)
            debugLog({
                message: 'Autoplay: purged stale duplicate of now-playing',
                data: {
                    removed: track.title,
                    nowPlaying: currentTrack.title,
                },
            })
        }
    }
    return removed
}

export { ScoredTrack }
