import { QueryType } from 'discord-player'
import type {
    Player,
    PlayerNodeInitializerOptions,
    PlayerNodeInitializationResult,
    SearchResult,
} from 'discord-player'
import type { VoiceBasedChannel } from 'discord.js'
import { infoLog, warnLog } from '@lucky/shared/utils'
import { addBreadcrumb } from '@lucky/shared/utils/monitoring'
import {
    cleanSearchQuery,
    cleanTitle,
    hasVersionMarker,
    queryRequestsVersion,
} from '../../../../../utils/music/searchQueryCleaner'
import {
    awaitSpotifyBlockHydration,
    isSpotifyBlocked,
    spotifyBlockRemainingSeconds,
} from '../../../../../handlers/player/spotifyApiFailureLog'
import { isHostedYoutubeEnabled } from '../../../../../config/featureFlags'
import { resolveGuildQueue } from '../../../../../services/musicManagement/queueResolver'
import {
    timePlayAttempt,
    noteSearchComplete,
} from '../../../../../handlers/player/playStageTiming'
import { holdLoadingTrack } from './holdLoadingTrack'
import { parseYoutubeLink, type YoutubeLink } from '../queryDetector'
import {
    ensureTrackMetadata,
    fetchYoutubeOEmbed,
} from './trackMetadataHydration'
import {
    YoutubePlaylistUnavailableError,
    YoutubeVideoUnavailableError,
} from './youtubeLinkErrors'
import {
    AsmrBlockedError,
    assertNotAsmr,
    assertQueryNotAsmr,
    isAsmrTrack,
} from '../../../../../utils/music/asmrFilter'

import { sharesKeyWord, trackTypoCost, wordsOf } from './queryMatch'
import {
    deezerSearchText,
    dressWithDeezer,
    findDeezerMatch,
    isDeezerSong,
    type DeezerMatch,
} from './deezerCatalogMatch'

export { YoutubePlaylistUnavailableError, YoutubeVideoUnavailableError }

const SPOTIFY_EXTRACTOR_ID = 'com.discord-player.itsmaat.spotifyextractor'
const ATTACHMENT_EXTRACTOR_ID = 'com.discord-player.attachmentextractor'

// Extractors whose validate() ignores queryType and will therefore claim a
// plain text search they cannot serve. Blocked on the text-search fallback
// arms so the query reaches the provider the arm is actually named after.
//
// SpotifyExtractor was the first offender. AttachmentExtractor is the second:
// with the YouTube extractor degraded it captured both the YOUTUBE_SEARCH and
// SOUNDCLOUD_SEARCH arms, so every arm failed as
// "NoResultError (Extractor: com.discord-player.attachmentextractor)" and the
// SoundCloud fallback never actually ran (#1930).
export const TEXT_SEARCH_BLOCKED_EXTRACTORS = [
    SPOTIFY_EXTRACTOR_ID,
    ATTACHMENT_EXTRACTOR_ID,
]

// discord-player-youtubei's validate() also returns true for any string, and
// it registers before SoundCloud, so it claimed the SOUNDCLOUD_SEARCH arm too:
// the "SoundCloud fallback" re-ran YouTube and failed as
// "No results found (Extractor: ...discord-player-youtubei)". Use this list on
// every SOUNDCLOUD_SEARCH text query (#3022); YouTube arms still need youtubei.
const YOUTUBE_EXTRACTOR_ID =
    'com.retrouser955.discord-player.discord-player-youtubei'

export const SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS = [
    ...TEXT_SEARCH_BLOCKED_EXTRACTORS,
    YOUTUBE_EXTRACTOR_ID,
]

/**
 * Search options for a query that may be plain text or a URL, on an engine
 * that is not Spotify's. Plain text gets TEXT_SEARCH_BLOCKED_EXTRACTORS,
 * otherwise SpotifyExtractor claims it and a Spotify outage returns nothing.
 * A URL is left alone: a Spotify link must still reach the Spotify
 * extractor, and its validate() already rejects every other URL.
 */
export function textSearchBlockOptions(query: string): {
    blockExtractors?: string[]
} {
    return /^https?:\/\//i.test(query.trim())
        ? {}
        : { blockExtractors: TEXT_SEARCH_BLOCKED_EXTRACTORS }
}

/**
 * Some extractors (Spotify's raw search API in particular) return their own
 * top hit as tracks[0] with no relevance re-ranking, so a short/ambiguous
 * query like "Prince" can surface a same-genre act (e.g. Prince Royce)
 * ahead of the artist the query actually names. This promotes a candidate
 * whose title or author exactly matches the query or, failing that, whose
 * title and author together make up the query ("song artist" in either
 * order), leaving descriptive queries untouched.
 *
 * It also demotes a top candidate carrying an unrequested version marker
 * (remix, sped up, 8D audio, etc. — see noiseTerms.json) when an earlier or
 * later candidate in the same result set has none, so a query with no such
 * marker doesn't default to an edit/remix/repost just because it search-
 * ranked first (#2133). A query that names the version itself (e.g. "Song
 * Remix") is left alone — nothing here overrides an explicit request.
 */
export function preferExactMatch(
    query: string,
): (result: SearchResult) => Promise<SearchResult> {
    const normalizedQuery = query.trim().toLowerCase()

    return async (result) => {
        // Stamps the original query onto every candidate track's metadata so
        // downstream logs can pair requested-vs-resolved title instead of
        // just scanning resolved titles for remix/edit keywords. Skipped for
        // URL queries (direct link or playlist link) — a URL resolves to an
        // exact known target, not a text-search that can drift to a remix,
        // so a "requestedQuery" full of a raw URL (repeated on every
        // playlist track) would be noise with no requested-vs-delivered
        // signal (#2134 review).
        const isUrlQuery = /^https?:\/\//i.test(query.trim())
        if (!isUrlQuery) {
            for (const track of result.tracks) {
                const existingMetadata =
                    track.metadata && typeof track.metadata === 'object'
                        ? (track.metadata as Record<string, unknown>)
                        : {}
                track.setMetadata({
                    ...existingMetadata,
                    requestedQuery: query,
                })
            }
        }

        if (result.hasPlaylist() || result.tracks.length <= 1) return result

        let tracks = result.tracks
        let workingResult = result
        if (!queryRequestsVersion(normalizedQuery)) {
            const topTitle = tracks[0]?.title ?? ''
            const topHasMarker = hasVersionMarker(topTitle)
            // Only the same song without the marker: when every hit is a
            // live take, the first clean one can be an unrelated song.
            const topSong = wordsOf(cleanTitle(topTitle)).join(' ')
            const cleanIndex = tracks.findIndex((track) => {
                const title = track.title ?? ''
                return (
                    !hasVersionMarker(title) &&
                    topSong.length > 0 &&
                    wordsOf(title).join(' ') === topSong
                )
            })
            if (topHasMarker && cleanIndex > 0) {
                const demoted = [...tracks]
                const [cleanTrack] = demoted.splice(cleanIndex, 1)
                demoted.unshift(cleanTrack)
                tracks = demoted
                workingResult = result.setTracks(demoted)
            }
        }

        let bestIndex = tracks.findIndex((track) => {
            const author = track.author?.trim().toLowerCase()
            const title = track.title?.trim().toLowerCase()
            return author === normalizedQuery || title === normalizedQuery
        })
        if (bestIndex === -1) {
            // "halo beyonce" / "beyonce halo": every word of the title and
            // of the author is in the query, in any order. A cover titled
            // "Halo (Beyoncé Cover)" carries an extra word and stays put.
            // Typos are forgiven too (see trackTypoCost): the candidate with
            // the fewest typing errors wins, so an exact spelling (cost 0)
            // always beats a near one, and ties keep the search order.
            const queryWords = wordsOf(normalizedQuery)
            let bestCost = Number.POSITIVE_INFINITY
            tracks.forEach((track, index) => {
                const cost = trackTypoCost(track, queryWords)
                if (cost !== null && cost < bestCost) {
                    bestCost = cost
                    bestIndex = index
                }
            })
        }
        if (bestIndex <= 0) return workingResult

        const reordered = [...tracks]
        const [bestTrack] = reordered.splice(bestIndex, 1)
        reordered.unshift(bestTrack)
        return result.setTracks(reordered)
    }
}

// #2145: discord-player-spotify's client-credentials search() (used for
// plain-text queries) wraps its whole HTTP round trip — including the
// client-credentials token fetch — in a bare try/catch that swallows any
// failure into a plain empty result, which surfaces here as NoResultError.
// A transient token/network hiccup and a genuine no-match are therefore
// indistinguishable from this side, but only the token/network case is
// worth retrying: the library's GraphQL search path already retries on its
// own, this one doesn't. One immediate retry is safe because search()
// throwing means no queue/voice connection was created yet.
//
// NoResultError is not part of discord-player's public exports (checked
// dist/index.js and dist/index.d.ts — not in either), so `instanceof` isn't
// available here. discord-player's DiscordPlayerError base class sets
// `this.name = this.constructor.name` on every instance, so `.name` is a
// stable, instance-level check rather than depending on constructor
// identity across module boundaries.
function isNoResultError(error: unknown): boolean {
    return error instanceof Error && error.name === 'NoResultError'
}

export type PlayResolutionArm =
    | 'primary'
    | 'youtube-fallback'
    | 'soundcloud-fallback'
    | 'youtube-title-fallback'
    | 'failed'

interface ResolutionTelemetry {
    resolvedVia: PlayResolutionArm
    latencyMs: number
    requestedProvider: string
    errorClass?: string
    /** Which arm served the text search behind 'youtube-title-fallback'. */
    titleFallbackVia?: PlayResolutionArm
    /** Set when the song was named by the Deezer catalog first. */
    catalog?: 'deezer'
}

type Resolution = {
    result: PlayerNodeInitializationResult<unknown>
    telemetry: ResolutionTelemetry
}

// The bridge's all-stages-failed error reaches here wrapped by discord-player
// in a NoResultError, but match the bare one too in case it is not wrapped.
function isLinkUnresolvedError(error: unknown): boolean {
    if (isNoResultError(error)) return true
    return (
        error instanceof Error &&
        (error.name === 'BridgeExhaustedError' ||
            error.message.includes('Bridge exhausted'))
    )
}

/**
 * "Song Artist" text for a YouTube video, read from oEmbed (which keeps
 * answering while innertube and yt-dlp are behind the bot check). Null when
 * oEmbed returns no title.
 */
export async function youtubeTitleQuery(
    videoId: string,
): Promise<string | null> {
    const data = await fetchYoutubeOEmbed(
        `https://www.youtube.com/watch?v=${videoId}`,
    )
    const title = typeof data?.title === 'string' ? data.title.trim() : ''
    const author = typeof data?.author_name === 'string' ? data.author_name : ''
    if (!title) return null
    return cleanSearchQuery(title, author) || title
}

/**
 * Wraps the exact-match reranker so the caller learns about a non-empty
 * result as soon as the search has produced it, before discord-player goes on
 * to connect to voice and create the stream (seconds on a cold start). The
 * callback is fire-and-forget: a throw in it must never fail the play.
 */
function rerankThenNotify(
    query: string,
    onSearchResolved?: (result: SearchResult) => void,
    deezer?: DeezerMatch,
): (result: SearchResult) => Promise<SearchResult> {
    const rerank = preferExactMatch(query)
    return async (result) => {
        // Before the notify: the early reply must not show a blank title,
        // and a track with no metadata must be rejected before play starts.
        assertQueryNotAsmr(query)
        const ranked = await ensureTrackMetadata(await rerank(result))
        // After the metadata: a bare link has no title until it is hydrated.
        assertNotAsmr(query, ranked)
        // Before the notify too: the early reply shows Deezer's name and cover.
        const final =
            deezer && !ranked.hasPlaylist()
                ? keepDeezerSong(ranked, deezer)
                : keepRelatedSong(ranked, query)
        if (onSearchResolved && final.tracks.length > 0) {
            try {
                onSearchResolved(final)
            } catch (error) {
                warnLog({
                    message: 'onSearchResolved callback failed',
                    data: { error: String(error) },
                })
            }
        }
        noteSearchComplete(final.playlist?.tracks[0] ?? final.tracks[0])
        return final
    }
}

/**
 * The search behind a Deezer match ran on "Artist Title", but its top hit
 * can still be another video: Deezer named "530" by ¥$ and YouTube's first
 * hit for it was a Turkish soap trailer ("Gelin 530.Bölüm Fragmanı"), which
 * then played and seeded the autoplay with metal (7/12). The first hit that
 * is Deezer's song is moved to the front and shown under Deezer's name; with
 * none, DeezerMismatchError sends the play to the next source and then to
 * the old search, as if Deezer had found nothing.
 */
function keepDeezerSong(
    result: SearchResult,
    deezer: DeezerMatch,
): SearchResult {
    // assertNotAsmr only saw the first hit: a later one is checked here,
    // before Deezer's clean name hides what the upload was called.
    const index = result.tracks.findIndex(
        (track) => !isAsmrTrack(track) && isDeezerSong(track, deezer),
    )
    if (index >= 0) dressWithDeezer(result.tracks[index], deezer)
    infoLog({
        message: 'Play: resolved through the Deezer catalog',
        data: {
            match: `${deezer.artist} - ${deezer.title}`,
            found: index >= 0 ? result.tracks[index]?.url : null,
            top: result.tracks[0]?.url,
            dressed: index >= 0,
            position: index,
        },
    })
    if (index < 0) throw new DeezerMismatchError(deezer)
    if (index === 0) return result
    const reordered = [...result.tracks]
    const [song] = reordered.splice(index, 1)
    reordered.unshift(song)
    return result.setTracks(reordered)
}

/**
 * Without a Deezer match nothing checked that the hit is about the query:
 * "o que separa os homens dos meninos part 2" (Sant) played "Dona do
 * Hospício - Ao vivo" by Thalles e Júnior from Spotify's search (18/12). The
 * first hit sharing a key word with the query goes to the front; with none,
 * UnrelatedSearchResultError sends the play to the next source, and when no
 * source has the song the person is told it was not found.
 */
function keepRelatedSong(result: SearchResult, query: string): SearchResult {
    if (result.hasPlaylist() || result.tracks.length === 0) return result
    if (/^https?:\/\//i.test(query.trim())) return result
    const index = result.tracks.findIndex((track) =>
        sharesKeyWord(track, query),
    )
    if (index === 0) return result
    if (index < 0) {
        warnLog({
            message:
                'Play: search result unrelated to the query, trying the next source',
            data: {
                query,
                top: `${result.tracks[0]?.author ?? ''} - ${result.tracks[0]?.title ?? ''}`,
                hits: result.tracks.length,
            },
        })
        throw new UnrelatedSearchResultError(query)
    }
    const reordered = [...result.tracks]
    const [song] = reordered.splice(index, 1)
    reordered.unshift(song)
    return result.setTracks(reordered)
}

/** No hit of a plain text search had a key word of the query. */
export class UnrelatedSearchResultError extends Error {
    constructor(query: string) {
        super(`No result was about "${query}"`)
        this.name = 'UnrelatedSearchResultError'
    }
}

/** No hit of the search behind a Deezer match was Deezer's song. */
export class DeezerMismatchError extends Error {
    constructor(match: DeezerMatch) {
        super(`No result was ${match.artist} - ${match.title}`)
        this.name = 'DeezerMismatchError'
    }
}

export type ResolveQueryParams = {
    player: Player
    voiceChannel: VoiceBasedChannel
    query: string
    requestedProvider: string
    searchEngine: QueryType
    playOptions: PlayerNodeInitializerOptions<unknown>
    onSearchResolved?: (result: SearchResult) => void
}

/**
 * Resolve a query via the discord-player with fallback chain.
 * Emits telemetry breadcrumbs for observability.
 *
 * `onSearchResolved` runs on every arm that finds results, right after the
 * search and before the voice connection and stream, so the caller can answer
 * the user without waiting for audio. Because a later arm can also resolve
 * (for example after a voice connect failure), it may fire more than once.
 */
export async function resolveQueryWithFallbacks(
    params: ResolveQueryParams,
): Promise<Resolution> {
    const { player, voiceChannel } = params
    // A request made while the next track loads must not let play() start
    // the track queued behind it (see holdLoadingTrack).
    const guildId = voiceChannel.guild?.id
    const release = holdLoadingTrack(
        guildId ? resolveGuildQueue({ player }, guildId).queue : null,
    )
    try {
        return await resolveQuery(params)
    } finally {
        release()
    }
}

async function resolveQuery({
    player,
    voiceChannel,
    query,
    requestedProvider,
    searchEngine,
    playOptions,
    onSearchResolved,
}: ResolveQueryParams): Promise<Resolution> {
    const chain = (
        chainQuery: string,
        engine: QueryType,
        youtubeArm: boolean,
        deezer?: DeezerMatch,
    ): Promise<Resolution> =>
        resolveWithChain({
            player,
            voiceChannel,
            query: chainQuery,
            requestedProvider,
            searchEngine: engine,
            playOptions: {
                ...playOptions,
                searchEngine: engine,
                // A YouTube primary arm must not be claimed by a catch-all
                // extractor (see TEXT_SEARCH_BLOCKED_EXTRACTORS).
                ...(engine === QueryType.YOUTUBE_SEARCH
                    ? textSearchBlockOptions(chainQuery)
                    : {}),
            },
            onSearchResolved,
            youtubeArm,
            deezer,
        })

    const youtubeLink =
        searchEngine === QueryType.AUTO ? parseYoutubeLink(query) : null
    if (!youtubeLink) {
        const viaDeezer = await resolveViaDeezer(
            query,
            requestedProvider,
            chain,
        )
        if (viaDeezer) return viaDeezer
        return chain(query, searchEngine, isHostedYoutubeEnabled())
    }

    const startTime = Date.now()
    let linkError: unknown
    // With HOSTED_YOUTUBE_ENABLED=false no YouTube extractor is registered,
    // so asking for the link could only fail (or let a catch-all extractor
    // claim it): go straight to the title fallback.
    if (isHostedYoutubeEnabled()) {
        try {
            return await chain(query, searchEngine, true)
        } catch (error) {
            if (!isLinkUnresolvedError(error)) throw error
            linkError = error
        }
    }

    // The link just failed on YouTube (or YouTube is off), so the title
    // search skips the YouTube arm: Spotify first, then SoundCloud.
    return resolveYoutubeLinkByTitle(
        youtubeLink,
        linkError,
        startTime,
        (text) => chain(text, QueryType.SPOTIFY_SEARCH, false),
    )
}

type ChainRunner = (
    chainQuery: string,
    engine: QueryType,
    youtubeArm: boolean,
    deezer?: DeezerMatch,
) => Promise<Resolution>

function asksDeezer(query: string, requestedProvider: string): boolean {
    // 'default' is the plain /play: resolveSearchEngine gives it
    // SPOTIFY_SEARCH, so the engine says nothing here. A provider the person
    // chose ('spotify', 'youtube', 'soundcloud') keeps its own engine.
    if (requestedProvider !== 'default' || !isHostedYoutubeEnabled()) {
        return false
    }
    return !/^https?:\/\//i.test(query.trim())
}

/**
 * Asks Deezer for the song before the command is acknowledged (~0.4 s at
 * Discord), so the search that follows finds the answer ready or on its way.
 */
export function startDeezerMatch(
    query: string,
    requestedProvider: string,
): void {
    if (!asksDeezer(query, requestedProvider)) return
    void findDeezerMatch(query).catch(() => undefined)
}

/**
 * Deezer is the catalog of record (Luk, 2026-12-06). A plain /play text with
 * no provider is named on Deezer first; when Deezer has the song, the stream
 * sources are searched with its exact "Artist Title" and the card shows
 * Deezer's title, artist and cover. Spotify is not asked, so its
 * development-mode quota is kept for links and the reserve. Null when the
 * query is not for this path, Deezer has no match, or the whole Deezer path
 * found nothing (the caller then runs the old Spotify-first chain).
 */
async function resolveViaDeezer(
    query: string,
    requestedProvider: string,
    chain: ChainRunner,
): Promise<Resolution | null> {
    if (!asksDeezer(query, requestedProvider)) return null
    const match = await findDeezerMatch(query)
    if (!match) return null
    try {
        // The fallback skips YouTube: the primary arm already searched it
        // with this same text, so a miss goes straight to SoundCloud.
        const resolution = await chain(
            deezerSearchText(match),
            QueryType.YOUTUBE_SEARCH,
            false,
            match,
        )
        resolution.telemetry.catalog = 'deezer'
        return resolution
    } catch (error) {
        if (error instanceof AsmrBlockedError) throw error
        if (
            !isLinkUnresolvedError(error) &&
            !(error instanceof DeezerMismatchError)
        ) {
            throw error
        }
        warnLog({
            message:
                'Play: Deezer match found nothing to stream, using the old search',
            data: {
                query,
                match: deezerSearchText(match),
                error: String(error),
            },
        })
        return null
    }
}

async function resolveYoutubeLinkByTitle(
    link: YoutubeLink,
    linkError: unknown,
    startTime: number,
    searchByText: (query: string) => Promise<Resolution>,
): Promise<Resolution> {
    if (link.kind === 'playlist') {
        throw new YoutubePlaylistUnavailableError({ cause: linkError })
    }

    const titleQuery = await youtubeTitleQuery(link.videoId)
    if (!titleQuery) {
        warnLog({
            message: 'YouTube link failed and oEmbed returned no title',
            data: { videoId: link.videoId, error: String(linkError) },
        })
        throw linkError ?? new YoutubeVideoUnavailableError()
    }

    warnLog({
        message: 'YouTube link failed, searching its title instead',
        data: {
            videoId: link.videoId,
            titleQuery,
            error:
                linkError === undefined
                    ? 'youtube disabled'
                    : String(linkError),
        },
    })
    try {
        const { result, telemetry } = await searchByText(titleQuery)
        return {
            result,
            telemetry: {
                ...telemetry,
                resolvedVia: 'youtube-title-fallback',
                titleFallbackVia: telemetry.resolvedVia,
                latencyMs: Date.now() - startTime,
            },
        }
    } catch (textError) {
        // When the title search also found nothing, report the link's own
        // failure; any other error (voice, stream) is the real problem.
        if (linkError !== undefined && isLinkUnresolvedError(textError)) {
            throw linkError
        }
        throw textError
    }
}

type ChainInput = {
    player: Player
    voiceChannel: VoiceBasedChannel
    query: string
    requestedProvider: string
    searchEngine: QueryType
    playOptions: PlayerNodeInitializerOptions<unknown>
    onSearchResolved: ((result: SearchResult) => void) | undefined
    /** False skips the YouTube text-search arm (YouTube off, or it just failed). */
    youtubeArm: boolean
    /** Deezer's name for the song: the found track is shown under it. */
    deezer?: DeezerMatch
}

type ChainContext = ChainInput & {
    startTime: number
    telemetry: ResolutionTelemetry
    resolvedPlayOptions: PlayerNodeInitializerOptions<unknown>
    spotifyBlocked: boolean
}

type PlayArm = {
    via: ResolutionTelemetry['resolvedVia']
    options?: Partial<PlayerNodeInitializerOptions<unknown>>
}

async function playViaArm(
    ctx: ChainContext,
    { via, options }: PlayArm,
): Promise<Resolution> {
    const result = await timePlayAttempt(() =>
        ctx.player.play(ctx.voiceChannel, ctx.query, {
            ...ctx.resolvedPlayOptions,
            ...options,
        }),
    )
    ctx.telemetry.latencyMs = Date.now() - ctx.startTime
    ctx.telemetry.resolvedVia = via
    return { result, telemetry: ctx.telemetry }
}

function failChain(ctx: ChainContext, error: unknown): never {
    ctx.telemetry.latencyMs = Date.now() - ctx.startTime
    ctx.telemetry.resolvedVia = 'failed'
    ctx.telemetry.errorClass = (error as Error).constructor.name
    throw error
}

/**
 * While a Spotify 429 block is active the primary search can only fail,
 * so the chain goes straight to the next arm without the retry or the warn
 * (#2971). The block persisted by a previous process is loaded first
 * (bounded wait), or the first /play after a restart would miss it.
 */
async function detectSpotifyBlock(
    query: string,
    searchEngine: QueryType,
): Promise<boolean> {
    if (searchEngine !== QueryType.SPOTIFY_SEARCH) return false
    await awaitSpotifyBlockHydration()
    if (!isSpotifyBlocked()) return false
    infoLog({
        message: 'Spotify blocked, skipping primary search',
        data: { query, remainingSeconds: spotifyBlockRemainingSeconds() },
    })
    return true
}

/**
 * Retry the primary provider once before conceding to YouTube. Scoped to
 * Spotify: the swallowed-failure behavior this works around (see
 * isNoResultError above) is specific to discord-player-spotify's
 * client-credentials search(). An explicit YouTube/SoundCloud NoResultError
 * is a real no-match from a provider with no such bug, so it falls straight
 * through to the next fallback instead of paying a retry.
 */
async function retryPrimaryOnce(
    ctx: ChainContext,
    primaryError: unknown,
): Promise<{ resolution?: Resolution; lastError: unknown }> {
    if (
        ctx.spotifyBlocked ||
        ctx.searchEngine !== QueryType.SPOTIFY_SEARCH ||
        !isNoResultError(primaryError)
    ) {
        return { lastError: primaryError }
    }
    try {
        return {
            resolution: await playViaArm(ctx, { via: 'primary' }),
            lastError: primaryError,
        }
    } catch (retryError) {
        if (retryError instanceof AsmrBlockedError) throw retryError
        return { lastError: retryError }
    }
}

function warnPrimaryFailed(
    ctx: ChainContext,
    lastPrimaryError: unknown,
    message: string,
): void {
    warnLog({
        message,
        data: {
            query: ctx.query,
            requestedProvider: ctx.requestedProvider,
            searchEngine: String(ctx.searchEngine),
            error: String(lastPrimaryError),
        },
    })
}

async function tryYoutubeArm(
    ctx: ChainContext,
    lastPrimaryError: unknown,
): Promise<Resolution | undefined> {
    if (!ctx.spotifyBlocked) {
        warnPrimaryFailed(
            ctx,
            lastPrimaryError,
            'Primary search failed, falling back to YouTube',
        )
    }
    try {
        // See TEXT_SEARCH_BLOCKED_EXTRACTORS for why these are excluded.
        return await playViaArm(ctx, {
            via: 'youtube-fallback',
            options: {
                searchEngine: QueryType.YOUTUBE_SEARCH,
                blockExtractors: TEXT_SEARCH_BLOCKED_EXTRACTORS,
            },
        })
    } catch (youtubeError) {
        if (youtubeError instanceof AsmrBlockedError) throw youtubeError
        warnLog({
            message: 'YouTube search failed, falling back to SoundCloud',
            data: { query: ctx.query, error: String(youtubeError) },
        })
        return undefined
    }
}

async function resolveFallbackArms(
    ctx: ChainContext,
    primaryError: unknown,
): Promise<Resolution> {
    const { resolution, lastError } = await retryPrimaryOnce(ctx, primaryError)
    if (resolution) return resolution

    // HOSTED_YOUTUBE_ENABLED (decisions/2026-09-27-music-first-
    // positioning.md point 3): with no YouTube extractor registered,
    // this arm would only pay for a guaranteed NoResultError, so skip
    // straight to the SoundCloud fallback instead of attempting it.
    if (ctx.youtubeArm) {
        const youtube = await tryYoutubeArm(ctx, lastError)
        if (youtube) return youtube
    } else if (!ctx.spotifyBlocked) {
        // The Deezer chain searched YouTube as its primary arm, so it skips
        // the YouTube arm without YouTube being disabled.
        warnPrimaryFailed(
            ctx,
            lastError,
            ctx.searchEngine === QueryType.YOUTUBE_SEARCH
                ? 'Primary YouTube search failed, falling back to SoundCloud'
                : 'Primary search failed, YouTube disabled, falling back to SoundCloud',
        )
    }

    try {
        // Same block reason as the YouTube arm.
        return await playViaArm(ctx, {
            via: 'soundcloud-fallback',
            options: {
                searchEngine: QueryType.SOUNDCLOUD_SEARCH,
                blockExtractors: SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS,
            },
        })
    } catch (soundcloudError) {
        // All fallbacks exhausted
        return failChain(ctx, soundcloudError)
    }
}

async function resolveWithChain(input: ChainInput): Promise<Resolution> {
    const { query, requestedProvider, searchEngine, playOptions } = input
    const ctx: ChainContext = {
        ...input,
        startTime: Date.now(),
        telemetry: { resolvedVia: 'primary', latencyMs: 0, requestedProvider },
        resolvedPlayOptions: {
            ...playOptions,
            afterSearch: rerankThenNotify(
                query,
                input.onSearchResolved,
                input.deezer,
            ),
        },
        spotifyBlocked: await detectSpotifyBlock(query, searchEngine),
    }

    try {
        if (ctx.spotifyBlocked) throw new Error('Spotify blocked')
        return await playViaArm(ctx, { via: 'primary' })
    } catch (primaryError) {
        // Another provider would only find the same ASMR.
        if (primaryError instanceof AsmrBlockedError) throw primaryError
        // No fallbacks available for AUTO
        if (searchEngine === QueryType.AUTO) return failChain(ctx, primaryError)
        return resolveFallbackArms(ctx, primaryError)
    }
}

/**
 * Emit telemetry breadcrumb for play resolution.
 * Non-throwing to prevent telemetry from breaking the play flow.
 */
export function emitPlayResolutionTelemetry(
    telemetry: ResolutionTelemetry,
): void {
    try {
        addBreadcrumb(
            `play_provider_resolution: ${telemetry.resolvedVia}`,
            'play',
            'info',
            {
                requestedProvider: telemetry.requestedProvider,
                resolvedVia: telemetry.resolvedVia,
                latencyMs: telemetry.latencyMs,
                ...(telemetry.errorClass
                    ? { errorClass: telemetry.errorClass }
                    : {}),
                ...(telemetry.titleFallbackVia
                    ? { titleFallbackVia: telemetry.titleFallbackVia }
                    : {}),
                ...(telemetry.catalog ? { catalog: telemetry.catalog } : {}),
            },
        )
        infoLog({
            message: 'Play: resolution timing',
            data: {
                requestedProvider: telemetry.requestedProvider,
                resolvedVia: telemetry.resolvedVia,
                ms: telemetry.latencyMs,
                ...(telemetry.errorClass
                    ? { errorClass: telemetry.errorClass }
                    : {}),
                ...(telemetry.titleFallbackVia
                    ? { titleFallbackVia: telemetry.titleFallbackVia }
                    : {}),
                ...(telemetry.catalog ? { catalog: telemetry.catalog } : {}),
            },
        })
    } catch {
        // Telemetry must never break the play flow
    }
}
