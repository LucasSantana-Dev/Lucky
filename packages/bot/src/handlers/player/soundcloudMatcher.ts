import * as playdl from 'play-dl'
import type { Readable } from 'stream'
import { debugLog, infoLog, warnLog } from '@lucky/shared/utils'
import { withTimeout } from './withTimeout'
import { hasVersionMarker } from '../../utils/music/searchQueryCleaner'
import { streamViaYtDlp } from './ytdlpProcess'
import { isRaceLostError } from './bridgeRace'

type SoundCloudSearchResult = {
    name: string
    url: string
    permalink?: string
    durationInSec?: number
    user?: { name?: string }
    /** The upload's transcodings, as the search API lists them. */
    formats?: readonly { format?: { protocol?: string } }[]
}

export type SoundCloudMatchOptions = {
    /** Names the uploader account must carry (any one of them). */
    expectedArtists?: readonly string[]
    /** Uncleaned source title: a version word in it counts as requested. */
    sourceTitle?: string
    /**
     * Whether an upload from someone else's account may stand in (#3275).
     * Off while YouTube can still play the exact track: a fan upload named
     * "Queen - Bohemian Rhapsody" won the race against the official video and
     * played under the Spotify card (2026-12-05). Defaults to true.
     */
    allowReupload?: boolean
}

const TITLE_MATCH_THRESHOLD = 0.75
// Within this many seconds of the track, the upload is the same recording
// for the relaxed checks below (#3275). Covers and edits drift further.
const TIGHT_DURATION_SEC = 3

// Words that mark a different recording, not just a different release of the
// same one. Unlike the soft `hasVersionMarker` demotion (remaster, deluxe,
// explicit...), a result carrying one of these anywhere in its name is never
// played unless the request carries the same word: "( Perfect Slowed ) Tiktok
// Version" and "NØYCEY - FLASHING LIGHTS DUB" both slipped past the
// structured-position check and played instead of the original (2026-10-19).
const ALTERED_VERSION_TERMS: readonly string[] = [
    '8d',
    'acapella',
    'acoustic',
    'bass boosted',
    'bootleg',
    'chopped',
    'cover',
    'daycore',
    'demo',
    'dub',
    'flip',
    'instrumental',
    'karaoke',
    'leak',
    'live',
    'lofi',
    'lo fi',
    'mashup',
    'nightcore',
    'parody',
    'phonk',
    'rebuild',
    'remake',
    'remix',
    'reverb',
    'reversed',
    'rmx',
    'screwed',
    'slowed',
    'snippet',
    'sped up',
    'speed up',
    'tiktok',
    'tribute',
    'type beat',
    'typebeat',
    'unreleased',
    'vip',
]

// A re-upload's name is the artist and the title, plus packaging at most.
// More words than this mean something else: "BLACK SWAN IN A FLOCK OF WHITE
// GEESE PROD THOM YORKE" (a beat) and "Snipe Young - Beyonce Jay Z-Crazy In
// Love Total Remake NO SAMPLES" (a remake) both named the artist and ran the
// same length as the original (2026-12-04).
const MAX_REUPLOAD_EXTRA_WORDS = 2
const REUPLOAD_PACKAGING_WORDS = new Set([
    'audio',
    'clip',
    'feat',
    'featuring',
    'ft',
    'hd',
    'hq',
    'letra',
    'lyric',
    'lyrics',
    'music',
    'official',
    'oficial',
    'pt',
    'video',
    'visualizer',
])
const CLIENT_ID_TIMEOUT_MS = 10_000
const REFRESH_COOLDOWN_MS = 60_000
export const SOUNDCLOUD_SEARCH_TIMEOUT_MS = 8_000
export const SOUNDCLOUD_STREAM_TIMEOUT_MS = 10_000

/**
 * play-dl authenticates SoundCloud with an anonymous client id scraped from
 * soundcloud.com, and those ids rotate. #2139: the id was fetched once at boot
 * and never refreshed, so once it expired every SoundCloud fallback stage
 * failed for the rest of the process lifetime while the bot still reported
 * healthy and logged nothing above debug level.
 *
 * Single-flight, because a queue that fails several tracks at once would
 * otherwise scrape a new id per failure.
 */
let refreshInFlight: Promise<void> | null = null
let lastRefreshAt = 0

export async function refreshSoundCloudClientId(): Promise<void> {
    refreshInFlight ??= (async () => {
        try {
            const clientId = await withTimeout(
                playdl.getFreeClientID(),
                CLIENT_ID_TIMEOUT_MS,
                'play-dl getFreeClientID',
            )
            await playdl.setToken({ soundcloud: { client_id: clientId } })
            infoLog({ message: 'play-dl: SoundCloud client ID initialized' })
        } finally {
            // Stamp the ATTEMPT, not the success. A refresh that fails (a 10s
            // getFreeClientID timeout, soundcloud.com unreachable) has to
            // throttle the next one too, or every following track pays that
            // same 10s scrape, which is the stall the cooldown exists to stop.
            lastRefreshAt = Date.now()
            refreshInFlight = null
        }
    })()
    return refreshInFlight
}

/**
 * A DRM-protected SoundCloud upload never streams: yt-dlp refuses it ("This
 * video is DRM protected") and play-dl then crashes on the missing transcoding
 * ("reading 'url'") after a client ID refresh. On 2026-10-20 one such upload
 * was picked by all three bridge stages of every autoplay attempt, ~6s each.
 * Known DRM urls are left out of the candidates for the rest of the process.
 */
const MAX_DRM_TRACKS = 500
const drmTrackUrls = new Set<string>()

export class SoundCloudDrmError extends Error {
    constructor(
        message: string,
        readonly reason: 'all-protected' | 'upload-excluded',
    ) {
        super(message)
        this.name = 'SoundCloudDrmError'
    }
}

export type RejectedCandidate = {
    name: string
    uploader?: string
    titleScore: number
    durationDeltaSec: number | null
    artistMatch?: boolean
    /** A re-upload accepted on artist name and length (#3275). */
    reupload?: true
    alteredVersion?: true
}

/**
 * A search that worked but found nothing playable: an expected miss of one
 * fallback stage, not a fault. Carries why each candidate was rejected so the
 * bridge can report it once if the whole play fails (#3275).
 */
export class SoundCloudNoMatchError extends Error {
    constructor(
        message: string,
        readonly rejected: readonly RejectedCandidate[] = [],
    ) {
        super(message)
        this.name = 'SoundCloudNoMatchError'
    }
}

function isDrmProtectedError(error: unknown): boolean {
    return error instanceof Error && /DRM protected/i.test(error.message)
}

/**
 * A DRM upload lists only `cbc-encrypted-hls` / `ctr-encrypted-hls`
 * transcodings, and the search results already carry them (#3281). Results
 * without a format list are kept: yt-dlp still catches those.
 */
function hasOnlyEncryptedFormats(result: SoundCloudSearchResult): boolean {
    const formats = result.formats ?? []
    return (
        formats.length > 0 &&
        formats.every((f) => f.format?.protocol?.includes('encrypted'))
    )
}

function isPlayableCandidate(result: SoundCloudSearchResult): boolean {
    return !drmTrackUrls.has(result.url) && !hasOnlyEncryptedFormats(result)
}

function rememberDrmTrack(url: string): void {
    drmTrackUrls.add(url)
    if (drmTrackUrls.size > MAX_DRM_TRACKS) {
        const oldest = drmTrackUrls.values().next().value
        if (oldest !== undefined) drmTrackUrls.delete(oldest)
    }
}

// Test-only: the cooldown above is module-level state, so tests that assert on
// the refresh path must reset it between cases instead of relying on run order.
export function __resetSoundCloudRefreshStateForTests(): void {
    refreshInFlight = null
    lastRefreshAt = 0
    drmTrackUrls.clear()
}

function isTimeoutError(error: unknown): boolean {
    return (
        error instanceof Error && /timed out after \d+ms$/.test(error.message)
    )
}

/**
 * Runs a play-dl network call; on failure refreshes the client id once and
 * retries. Only the play-dl calls are wrapped: the "no results" and "no
 * validated match" rejections below are raised after a *successful* search, so
 * a genuine miss never triggers a scrape.
 */
async function withClientIdRetry<T>(
    op: () => Promise<T>,
    label: string,
): Promise<T> {
    try {
        return await op()
    } catch (error) {
        // Not every rejection is an expired token: a deleted track, a socket
        // blip or a rate limit lands here too, and scraping a fresh id for each
        // of those would make a queue of bad tracks pay a 10s stall per track.
        // Classifying the error by message would be the obvious scope, but that
        // couples recovery to play-dl's wording and silently stops working when
        // it changes. A cooldown bounds the waste without reading the error:
        // a genuinely stale token is fixed by the first refresh, and everything
        // failing after it rethrows untouched.
        if (Date.now() - lastRefreshAt < REFRESH_COOLDOWN_MS) throw error

        // A timeout is a slow network, not a stale token (a stale token is
        // rejected fast). Refreshing and retrying would stack another 10s
        // scrape and a second timed attempt on top of the budget the caller
        // already spent, so surface it as is. withTimeout is local, so its
        // message format is ours to rely on.
        if (isTimeoutError(error)) throw error

        warnLog({
            message: `SoundCloud: ${label} failed, refreshing client ID and retrying once`,
            error,
        })
        try {
            await refreshSoundCloudClientId()
        } catch {
            // Surface why the call actually failed, not why the recovery did.
            throw error
        }
        return op()
    }
}

/**
 * `expectedArtists` makes the uploader account the proof of origin. Without
 * it, "Flashing Lights" matched "NØYCEY - FLASHING LIGHTS DUB" for a Kanye
 * West track: right title, right duration, someone else's remix. Naming the
 * artist in the title is not enough either: "03 Simple man - Lynyrd Skynyrd"
 * by a fan account played instead of the original, because the official
 * Lynyrd Skynyrd uploads are 30s previews (2026-10-19). A miss here means the
 * track does not play, which the owner prefers to a cover.
 */
export async function streamViaSoundCloud(
    query: string,
    trackDuration?: string,
    options: SoundCloudMatchOptions = {},
): Promise<Readable> {
    return (await resolveViaSoundCloud(query, trackDuration, options)).stream
}

/**
 * What a validated SoundCloud match resolved to: the upload's permalink (an
 * identifier that stays valid, unlike a stream URL) and its duration, so a
 * caller can cache it and replay it with streamSoundCloudTrack.
 */
export type SoundCloudMatch = {
    id: string
    durationSec?: number
    /** Someone else's upload standing in for the artist's (#3275). */
    reupload?: true
}

/** streamViaSoundCloud that also returns which upload it matched. */
export async function resolveViaSoundCloud(
    query: string,
    trackDuration?: string,
    options: SoundCloudMatchOptions = {},
): Promise<{ stream: Readable; match: SoundCloudMatch }> {
    if (!query.trim()) {
        throw new Error('SoundCloud: empty query')
    }

    const results = await withClientIdRetry(
        () =>
            withTimeout(
                playdl.search(query, {
                    source: { soundcloud: 'tracks' },
                    limit: 5,
                }),
                SOUNDCLOUD_SEARCH_TIMEOUT_MS,
                'play-dl search',
            ),
        'search',
    )

    if (!results.length) {
        throw new SoundCloudNoMatchError(
            `SoundCloud: no results for "${query}"`,
        )
    }

    const playable = results.filter(isPlayableCandidate)
    if (!playable.length) {
        throw new SoundCloudDrmError(
            `SoundCloud: only DRM-protected results for "${query}"`,
            'all-protected',
        )
    }

    const picked = pickSoundCloudCandidate(
        query,
        trackDuration,
        playable,
        options,
    )
    const match = picked?.result
    if (!picked || !match) {
        const rejected = describeRejectedCandidates(
            query,
            trackDuration,
            results,
            options,
        )
        debugLog({
            message: 'SoundCloud: no validated match',
            data: {
                query,
                trackDuration,
                expectedArtists: options.expectedArtists,
                rejected,
            },
        })
        throw new SoundCloudNoMatchError(
            `SoundCloud: no validated match for "${query}" (title/duration mismatch)`,
            rejected,
        )
    }
    infoLog({
        message: 'SoundCloud: matched',
        data: {
            query,
            track: match.name,
            uploader: match.user?.name,
            reupload: !picked.byArtist,
        },
    })

    const stream = await streamMatch(match)
    return {
        stream,
        match: {
            id: match.permalink ?? match.url,
            ...(typeof match.durationInSec === 'number'
                ? { durationSec: match.durationInSec }
                : {}),
            ...(picked.byArtist ? {} : { reupload: true as const }),
        },
    }
}

/**
 * Streams a SoundCloud upload resolved earlier (a cached permalink), with no
 * search or validation: the match was validated when it was cached.
 */
export async function streamSoundCloudTrack(id: string): Promise<Readable> {
    return streamMatch({ name: id, url: id, permalink: id })
}

async function streamMatch(
    match: Pick<SoundCloudSearchResult, 'name' | 'url' | 'permalink'>,
): Promise<Readable> {
    // SoundCloud now lists an adaptive `abr_sq` HLS transcoding last, and
    // play-dl 1.9.7 always streams the last HLS format, whose URL answers
    // 404. The AAC formats before it are fMP4 segments, and play-dl drops
    // their init segment (EXT-X-MAP), so ffmpeg cannot decode those either.
    // yt-dlp handles both. play-dl stays as the fallback for mp3 tracks.
    if (match.permalink) {
        try {
            return await streamViaYtDlp(match.permalink)
        } catch (err) {
            // The race was won by another source: play-dl would only redo
            // the work that was just stopped.
            if (isRaceLostError(err)) throw err
            // play-dl cannot stream it either, and its failure would also
            // spend a client ID refresh. Skip straight to the next stage.
            if (isDrmProtectedError(err)) {
                rememberDrmTrack(match.url)
                warnLog({
                    message: 'SoundCloud: DRM-protected upload, skipping',
                    data: { track: match.name, url: match.url },
                })
                throw new SoundCloudDrmError(
                    `SoundCloud: "${match.name}" is DRM protected`,
                    'upload-excluded',
                )
            }
            warnLog({
                message: 'SoundCloud: yt-dlp stream failed, trying play-dl',
                data: { track: match.name, error: (err as Error).message },
            })
        }
    }

    let scStream: Awaited<ReturnType<typeof playdl.stream>>
    try {
        scStream = await withClientIdRetry(
            () =>
                withTimeout(
                    playdl.stream(match.url),
                    SOUNDCLOUD_STREAM_TIMEOUT_MS,
                    'play-dl stream',
                ),
            'stream',
        )
    } catch (err) {
        throw new Error(
            `SoundCloud: stream creation failed for "${match.name}" — ${(err as Error).message}`,
            { cause: err },
        )
    }
    return scStream.stream
}

export function findMatchingSoundCloudResult(
    query: string,
    trackDuration: string | undefined,
    results: readonly SoundCloudSearchResult[],
    options: SoundCloudMatchOptions = {},
): SoundCloudSearchResult | undefined {
    return pickSoundCloudCandidate(query, trackDuration, results, options)
        ?.result
}

function pickSoundCloudCandidate(
    query: string,
    trackDuration: string | undefined,
    results: readonly SoundCloudSearchResult[],
    options: SoundCloudMatchOptions = {},
): ScoredCandidate | undefined {
    const context = buildMatchContext(query, trackDuration, options)

    // Gate on the query with trailing parenthetical suffixes stripped so
    // version/comment suffixes ("(Comentário)", "(En Vivo)") do not inflate the
    // token count (#2866). Ranking below still looks at the full query tokens.
    if (context.tokens.length === 0) return undefined
    const { trackSec } = context

    const candidates = results
        .map((result) => scoreCandidate(result, context))
        .filter((c): c is ScoredCandidate => c !== null)

    if (candidates.length === 0) return undefined

    // A re-upload only stands in when no upload by the artist passed.
    const byArtist = candidates.filter((candidate) => candidate.byArtist)
    let pool = byArtist.length > 0 ? byArtist : candidates

    // The 75%-token threshold lets remixes/speedups/extended edits pass
    // title matching too (see comment below), so before ranking by title/
    // duration, prefer candidates with no unofficial-version marker in their
    // name — unless the query itself asked for one (#2133). Falls back to
    // the full candidate set when every candidate carries a marker, so a
    // genuine remix-only result still resolves instead of being dropped.
    if (!hasVersionMarker(query)) {
        const clean = pool.filter(
            (candidate) => !hasVersionMarker(candidate.result.name),
        )
        if (clean.length > 0) pool = clean
    }

    if (trackSec === null) {
        return pool.reduce(
            (best, candidate) =>
                candidate.fullScore > best.fullScore ? candidate : best,
            pool[0],
        )
    }

    // Prefer the closer title match first — an exact title match with no
    // duration data is a more trustworthy signal than a near-miss duration
    // match on a looser title. Only at equal title confidence does duration
    // closeness break the tie, as the cheapest remaining signal that a
    // candidate is the original recording rather than an altered one;
    // missing duration data is treated as neutral there, not disqualifying.
    return pool.reduce((best, candidate) => {
        if (candidate.fullScore !== best.fullScore) {
            return candidate.fullScore > best.fullScore ? candidate : best
        }
        if (candidate.titleScore !== best.titleScore) {
            return candidate.titleScore > best.titleScore ? candidate : best
        }
        if (!candidate.result.durationInSec) return best
        if (!best.result.durationInSec) return candidate
        const bestDiff = Math.abs(best.result.durationInSec - trackSec)
        const candidateDiff = Math.abs(
            candidate.result.durationInSec - trackSec,
        )
        return candidateDiff < bestDiff ? candidate : best
    }, pool[0])
}

type MatchContext = {
    tokens: string[]
    fullTokens: string[]
    hasStripped: boolean
    trackSec: number | null
    artistKeys: string[]
    artistNames: string[][]
    requested: string
    allowReupload: boolean
}

type ScoredCandidate = {
    result: SoundCloudSearchResult
    titleScore: number
    fullScore: number
    byArtist: boolean
}

function buildMatchContext(
    query: string,
    trackDuration: string | undefined,
    {
        expectedArtists,
        sourceTitle,
        allowReupload = true,
    }: SoundCloudMatchOptions,
): MatchContext {
    return {
        ...getQueryTokens(query, expectedArtists),
        trackSec: parseDurationString(trackDuration),
        artistKeys: toArtistKeys(expectedArtists),
        artistNames: toArtistNames(expectedArtists),
        requested: toRequestedText(query, sourceTitle),
        allowReupload,
    }
}

type CandidateAssessment = {
    resultNorm: string
    delta: number | null
    byArtist: boolean
    reupload: boolean
    titleScore: number
    altered: boolean
}

// Every check the matcher applies, computed once, so the rejected list in the
// logs reports exactly what scoreCandidate decided on.
function assessCandidate(
    result: SoundCloudSearchResult,
    context: MatchContext,
): CandidateAssessment {
    const resultNorm = normalizeForMatch(result.name)
    const delta = durationDelta(result, context.trackSec)
    const tight = delta !== null && delta <= TIGHT_DURATION_SEC
    const byArtist =
        context.artistKeys.length === 0 ||
        uploadedByArtist(context.artistKeys, result)
    // The artist account already proves the artist: with the same length,
    // "MD Chefe - Tiffany" matches its upload titled just "Tiffany".
    const artistFreeScore =
        byArtist && tight
            ? tokenScore(withoutArtistWords(context), resultNorm)
            : 0
    const titleScore = Math.max(
        tokenScore(context.tokens, resultNorm),
        artistFreeScore,
    )
    const altered = isUnrequestedAlteredVersion(resultNorm, context.requested)
    // #3275: when the artist's own upload is DRM or missing, a re-upload
    // that names the artist in its title, has the same length and carries
    // nothing but artist, title and packaging is the same recording. Off the
    // tight length, the account stays the only proof. `reupload` says the
    // upload would play if re-uploads were allowed; the caller decides.
    const reupload =
        !byArtist &&
        tight &&
        !altered &&
        titleScore >= TITLE_MATCH_THRESHOLD &&
        namesArtist(resultNorm, context.artistNames) &&
        extraWords(resultNorm, context) <= MAX_REUPLOAD_EXTRA_WORDS
    return { resultNorm, delta, byArtist, reupload, titleScore, altered }
}

function scoreCandidate(
    result: SoundCloudSearchResult,
    context: MatchContext,
): ScoredCandidate | null {
    const assessment = assessCandidate(result, context)
    const { resultNorm, delta, byArtist, titleScore } = assessment
    if (!resultNorm || assessment.altered) return null
    if (delta !== null && delta > 30) return null
    if (!byArtist && !(assessment.reupload && context.allowReupload)) {
        return null
    }
    if (titleScore < TITLE_MATCH_THRESHOLD) return null

    // Only meaningful when a suffix was stripped: how much of the full
    // query (suffix included) the result carries. Lets "Song (Remix)"
    // prefer the remix and "The Man (Who Sold the World)" prefer the
    // full title over a bare "The Man".
    const fullScore = context.hasStripped
        ? tokenScore(context.fullTokens, resultNorm)
        : 0

    return { result, titleScore, fullScore, byArtist }
}

function durationDelta(
    result: SoundCloudSearchResult,
    trackSec: number | null,
): number | null {
    if (trackSec === null || !result.durationInSec) return null
    return Math.abs(result.durationInSec - trackSec)
}

function tokenScore(tokens: readonly string[], resultNorm: string): number {
    if (tokens.length === 0) return 0
    return (
        tokens.filter((token) => resultNorm.includes(token)).length /
        tokens.length
    )
}

// Words of the upload's name that are not the title, an expected artist or
// packaging ("Official Video", "feat.").
function extraWords(resultNorm: string, context: MatchContext): number {
    const known = new Set([
        ...context.fullTokens,
        ...context.artistNames.flat(),
    ])
    return resultNorm
        .split(' ')
        .filter(
            (word) =>
                word && !known.has(word) && !REUPLOAD_PACKAGING_WORDS.has(word),
        ).length
}

function withoutArtistWords(context: MatchContext): string[] {
    const artistWords = new Set(context.artistNames.flat())
    return context.tokens.filter((token) => !artistWords.has(token))
}

// Each expected artist as words: its lead name and its full name.
function toArtistNames(expectedArtists: readonly string[] = []): string[][] {
    return expectedArtists
        .flatMap((artist) => [
            toTokens(primaryArtist(artist)),
            toTokens(artist),
        ])
        .filter((words) => words.length > 0)
}

// Whole words, so "hot" does not match inside "photo".
function namesArtist(resultNorm: string, artistNames: string[][]): boolean {
    const words = new Set(resultNorm.split(' '))
    return artistNames.some((name) => name.every((word) => words.has(word)))
}

function describeRejectedCandidates(
    query: string,
    trackDuration: string | undefined,
    results: readonly SoundCloudSearchResult[],
    options: SoundCloudMatchOptions = {},
): RejectedCandidate[] {
    const context = buildMatchContext(query, trackDuration, options)
    return results.slice(0, 5).map((result) => {
        const assessment = assessCandidate(result, context)
        return {
            name: result.name,
            uploader: result.user?.name,
            titleScore: Number(assessment.titleScore.toFixed(2)),
            durationDeltaSec: assessment.delta,
            ...(context.artistKeys.length > 0 && {
                artistMatch: assessment.byArtist,
            }),
            ...(assessment.reupload && { reupload: true as const }),
            ...(assessment.altered && { alteredVersion: true as const }),
        }
    })
}

// Keys are names with spaces dropped, so the account "kanyewest" and the
// author "LynyrdSkynyrd" (from "LynyrdSkynyrdVEVO") compare equal to "Kanye
// West" and "Lynyrd Skynyrd". Each artist gives its lead name ("Kanye West,
// JAY-Z" is uploaded by Kanye) and its full name, because a comma can also be
// part of one name ("Earth, Wind & Fire", "Tyler, The Creator").
function toArtistKeys(expectedArtists: readonly string[] = []): string[] {
    const keys = expectedArtists.flatMap((artist) => [
        toTokens(primaryArtist(artist)).join(''),
        toTokens(artist).join(''),
    ])
    return [...new Set(keys.filter(Boolean))]
}

function toRequestedText(query: string, sourceTitle?: string): string {
    const requested = normalizeForMatch(`${query} ${sourceTitle ?? ''}`)
    return ` ${requested} `
}

function isUnrequestedAlteredVersion(
    resultNorm: string,
    requested: string,
): boolean {
    const name = ` ${resultNorm} `
    if (
        ALTERED_VERSION_TERMS.some(
            (term) =>
                name.includes(` ${term} `) && !requested.includes(` ${term} `),
        )
    )
        return true
    // "8D" has siblings: "The Weeknd Starboy 16D AUDIO" seeded a new server's
    // station and it left 23 minutes later (2026-12-15).
    const spatial = name.match(SPATIAL_AUDIO)
    return spatial !== null && !requested.includes(` ${spatial[1]} `)
}

// 8D, 9D, 10D, 12D, 16D, 32D "audio" uploads.
const SPATIAL_AUDIO = / ([89]d|[1-3]\dd) /

/**
 * True when a title names an altered recording (cover, 8D, slowed, nightcore,
 * remix...) that `requested` does not ask for. Same word list the SoundCloud
 * matcher uses to keep these from replacing the original.
 */
export function isAlteredVersionName(title: string, requested = ''): boolean {
    return isUnrequestedAlteredVersion(
        normalizeForMatch(title),
        ` ${normalizeForMatch(requested)} `,
    )
}

// "Kanye West, JAY-Z" / "Kanye West feat. Rihanna": uploads name the lead.
// Only a credit separator ends the lead name: "&" stays (a duo like "Simon &
// Garfunkel" is one name) and feat/ft need a space before them, so names
// that start with them ("FT Island", "Feathers") are kept whole.
function primaryArtist(artist: string): string {
    return artist.split(/[,;]|\s(?:feat|ft)\b\.?/i)[0]
}

// The account name must be the artist's, give or take spacing and an
// "Official"/"VEVO" suffix: "Lynyrd Skynyrd", "lynyrdskynyrd" and "Lynyrd
// Skynyrd Official" pass, "kanyewestfan" and "Kanye West Fan" do not. The
// title is ignored: anyone can put the artist in it.
const ACCOUNT_SUFFIX = /(?:official|vevo)$/

function uploadedByArtist(
    artistKeys: readonly string[],
    result: SoundCloudSearchResult,
): boolean {
    const account = toTokens(result.user?.name ?? '').join('')
    if (!account) return false
    const bare = account.replace(ACCOUNT_SUFFIX, '')
    return artistKeys.some((key) => account === key || bare === key)
}

function normalizeForMatch(value: string): string {
    return value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, '')
        .replace(/ {2,}/g, ' ') // NOSONAR: S5852 — bounded input, no catastrophic backtracking risk
        .trim()
}

function toTokens(value: string): string[] {
    return normalizeForMatch(value).split(/ +/).filter(Boolean)
}

function getQueryTokens(
    query: string,
    expectedArtists: readonly string[] = [],
): {
    tokens: string[]
    fullTokens: string[]
    hasStripped: boolean
} {
    const fullTokens = dropArtistSuffix(toTokens(query), expectedArtists)
    const stripped = dropArtistSuffix(
        toTokens(stripTrailingParentheticals(query)),
        expectedArtists,
    )
    // A query that is only a bracketed group ("(Intro)") strips to nothing:
    // fall back to the unstripped query instead of rejecting it.
    if (stripped.length === 0) {
        return { tokens: fullTokens, fullTokens, hasStripped: false }
    }
    return {
        tokens: stripped,
        fullTokens,
        hasStripped: stripped.length !== fullTokens.length,
    }
}

// The soundcloud-full query is "title author" (cleanSearchQuery). With an
// expected artist, every candidate left has passed the uploader check, so the
// account already proves the author part: scoring the title against it too
// rejected "Fique Rico ou Moralismo 2" by Froid for the query "Fique Rico ou
// Moralismo 2 Froid, Major RD" (5 of 8 tokens, 2026-10-20). Only a trailing
// run of an expected artist's full name is dropped, never artist words inside
// the title, and a query that is only the artist is kept whole.
function dropArtistSuffix(
    tokens: string[],
    expectedArtists: readonly string[],
): string[] {
    for (const artist of expectedArtists) {
        const artistTokens = toTokens(artist)
        const start = tokens.length - artistTokens.length
        if (
            artistTokens.length > 0 &&
            start > 0 &&
            artistTokens.every((token, i) => tokens[start + i] === token)
        ) {
            return tokens.slice(0, start)
        }
    }
    return tokens
}

// Strips trailing parenthetical/bracketed suffix groups from the query
// ("(Comentário)", "(En Vivo)", '(12" Version)') so they do not inflate the
// token count and push title scores below the match threshold (#2866).
// Only trailing groups are removed: a group in the middle of the title stays.
// Linear stack-based scan (no regex, so no backtracking), nested groups
// ("Song (Live (Acoustic) Version)") are one top-level group, and unmatched
// openers/closers are treated as plain text. Applied to the query only.
function stripTrailingParentheticals(value: string): string {
    const groups: { start: number; end: number }[] = []
    const open: number[] = []
    for (let i = 0; i < value.length; i++) {
        const ch = value[i]
        if (ch === '(' || ch === '[') {
            open.push(i)
        } else if ((ch === ')' || ch === ']') && open.length > 0) {
            const start = open.pop() as number
            if (open.length === 0) groups.push({ start, end: i })
        }
    }

    let end = value.length
    for (let g = groups.length - 1; g >= 0; g--) {
        if (value.slice(groups[g].end + 1, end).trim() !== '') break
        end = groups[g].start
    }
    return value.slice(0, end).trim()
}

export function parseDurationString(duration?: string): number | null {
    if (!duration) return null
    const parts = duration.split(':').map(Number)
    if (parts.some(Number.isNaN)) return null
    if (parts.length < 2 || parts.length > 3) return null
    // 0:00 is how a Track says that its length is unknown.
    return parts.reduce((sum, part) => sum * 60 + part, 0) || null
}
