import { streamViaYtDlpPrewarmed } from './nextTrackPrewarm'
import type { Readable } from 'node:stream'
import type { Track } from 'discord-player'
import { debugLog, infoLog, warnLog } from '@lucky/shared/utils'
import {
    cleanTitle,
    cleanAuthor,
    cleanSearchQuery,
    extractSongCore,
} from '../../utils/music/searchQueryCleaner'
import { providerHealthService } from '../../services/musicManagement/search/providerHealth'
import {
    resolveViaSoundCloud,
    streamSoundCloudTrack,
    type SoundCloudMatch,
} from './soundcloudMatcher'
import {
    addBreadcrumb,
    captureMessage,
    safeUrlOrigin,
    scrubUrls,
} from '../../utils/monitoring/sentry'
import { isHost } from '../../utils/general/urlHost'
import {
    extractionFailuresTotal,
    playRescuedTotal,
    playStageSeconds,
    spotifyCacheTotal,
} from '../../utils/monitoring/prometheus'
import { streamViaYtDlp } from './ytdlpProcess'
import { searchYouTubeCandidates } from './youtubeSearch'
import type { YouTubeSearchVia } from './youtubeSearch'
import {
    searchYoutubeiCandidates,
    streamViaYoutubei,
} from './youtubeiNativeStream'
import { isHostedYoutubeEnabled } from '../../config/featureFlags'
import { extractYouTubeVideoId } from '../../services/musicRecommendation/autoplay/scoringUtils'
import {
    pickYouTubeCandidate,
    missingVersionMarkers,
    youtubeWatchUrl,
    type RejectedYouTubeCandidate,
    type ScoredYouTubeCandidate,
} from './youtubeSearchMatcher'
import {
    BridgeExhaustedError,
    isReportedBridgeExhausted,
} from './bridgeExhaustedError'
import {
    claimBreakerEpisodeReport,
    getBreakerEpisode,
    classifyYtDlpFailure,
    isYtDlpBlocked,
    recordYtDlpFailure,
    recordYtDlpSuccess,
} from './ytdlpBlockBreaker'
import {
    getSpotifySource,
    setSpotifySource,
    setSpotifySourceNegative,
    isNegativeEntry,
    type SourceResolution,
    type SpotifySourceEntry,
} from './spotifySourceCache'
import { ensureSpotifyIsrc, trackIsrc } from './spotifyIsrc'
import { runBridgeStreamOnce } from './bridgeStreamsInFlight'
import {
    clearBridgeStamps,
    stampBridgeSource,
    stampFallbackStage,
    type StreamBridgeFallbackStage,
} from './streamFallbackState'
import { isPlayProbe } from './probeContext'
import {
    claimStageResult,
    isRaceLostError,
    raceStreams,
    raceWonByAnotherArm,
} from './bridgeRace'

type BridgeTrack = Pick<
    Track,
    'title' | 'author' | 'duration' | 'url' | 'metadata' | 'setMetadata'
>

// Per-stage failures are breadcrumbs, not Sentry events: a stage failing while
// the next one succeeds is an expected fallback. The class of the first
// YouTube failure is kept per track so the single all-exhausted event can be
// fingerprinted by root cause.
const firstYouTubeFailure = new WeakMap<object, string>()
// Breaker episode a play was blocked in, so its report claims that episode.
const breakerEpisodeByTrack = new WeakMap<object, number>()
// Tracks whose empty YouTube search went on to the broad retry, so the
// exhausted event can list that stage in stages_tried.
const broadSearchTried = new WeakSet<object>()
// Tracks whose cached YouTube match was skipped, not proven stale (kill
// switch, yt-dlp block): the entry is kept, so a SoundCloud match found
// meanwhile does not replace it.
const keepCachedEntry = new WeakSet<object>()

// Tracks whose all-exhausted event was already sent, so the final throw can
// carry the marker that lets handlePlayerError skip its duplicate exception.
const reportedExhausted = new WeakSet<object>()

// The play each track belongs to, so the block breaker counts at most one
// failure per play (see ytdlpBlockBreaker). A discord-player pass shares one
// play across its generic and fallback calls.
const breakerPlays = new WeakMap<object, object>()

// `videoUrl` is the URL yt-dlp was given when it differs from the track's
// (a cached YouTube match for a Spotify track).
function recordYouTubeFailure(
    track: BridgeTrack,
    error: unknown,
    videoUrl?: string,
): void {
    recordYtDlpFailure(
        error,
        Date.now(),
        breakerPlays.get(track),
        breakerVideoKey(track, videoUrl),
    )
}

// The breaker needs to tell videos apart (#2973): the YouTube id when the
// URL carries one, else the URL or title, which is still per track.
function breakerVideoKey(track: BridgeTrack, videoUrl?: string): string {
    try {
        const url = new URL(videoUrl ?? track.url)
        const id =
            url.searchParams.get('v') ??
            (url.hostname === 'youtu.be' ? url.pathname.slice(1) : null)
        if (id) return id
    } catch {
        // not a URL: fall through to the raw value
    }
    return track.url || `${track.author}|${track.title}`
}

function noteFirstYouTubeFailure(track: BridgeTrack, error: unknown): void {
    if (!firstYouTubeFailure.has(track)) {
        firstYouTubeFailure.set(track, classifyYtDlpFailure(error))
    }
}

type BridgeStage =
    | 'ytdlp_url'
    | 'ytdlp_search'
    | 'ytdlp_search_broad'
    | 'youtubei_native'
    | 'soundcloud_full'
    | 'soundcloud_title'
    | 'soundcloud_core'
    | 'bridge_total'

function observeStage(
    stage: BridgeStage,
    startedAt: number,
    outcome: 'ok' | 'fail',
): number {
    const durationMs = Date.now() - startedAt
    // A synthetic probe is not a play (#2920): it has its own metrics.
    if (isPlayProbe()) return durationMs
    try {
        playStageSeconds.observe({ stage, outcome }, durationMs / 1000)
    } catch {
        // Telemetry must never break stream resolution
    }
    return durationMs
}

// Remembers where a Spotify track resolved, keyed by its ISRC when known
// (every release of the recording shares it) and by the Spotify URL.
// Tracks from other sources are never cached here.
function cacheResolution(
    track: BridgeTrack,
    resolution: SourceResolution | null,
): void {
    if (!resolution) return
    if (!track.url || !isHost(track.url, 'open.spotify.com')) return
    if (isPlayProbe()) return
    if (keepCachedEntry.has(track)) return
    // A race loser must not record itself as the source that played.
    if (!claimStageResult()) return
    void setSpotifySource(track.url, resolution, trackIsrc(track))
}

function youtubeResolution(
    pick: ScoredYouTubeCandidate,
    method: string,
): SourceResolution {
    return {
        source: 'youtube',
        id: pick.id,
        ...(typeof pick.durationSec === 'number'
            ? { matchedDurationSec: pick.durationSec }
            : {}),
        method,
    }
}

// A re-upload is a last resort for this play only: cached, it would skip
// YouTube on every later play even once YouTube is back.
function soundCloudResolution(
    match: SoundCloudMatch,
    method: StreamBridgeFallbackStage,
): SourceResolution | null {
    if (match.reupload) return null
    return {
        source: 'soundcloud',
        id: match.id,
        ...(match.durationSec === undefined
            ? {}
            : { matchedDurationSec: match.durationSec }),
        method,
    }
}

async function attemptYtDlpUrl(
    track: BridgeTrack,
    cleanedTitle: string,
): Promise<Readable | null> {
    const startedAt = Date.now()
    try {
        const stream = await streamViaYtDlpPrewarmed(track.url as string)
        const durationMs = observeStage('ytdlp_url', startedAt, 'ok')
        recordYtDlpSuccess()
        addBreadcrumb(
            'YouTube stream resolved via yt-dlp',
            'music.youtube-extraction',
            'info',
        )
        infoLog({
            message: 'Bridge: streamed via yt-dlp',
            data: {
                url: track.url,
                title: cleanedTitle || track.title,
                durationMs,
            },
        })
        return stream
    } catch (ytdlpError) {
        // Stopped because SoundCloud won: not a yt-dlp failure.
        if (isRaceLostError(ytdlpError)) return null
        const durationMs = observeStage('ytdlp_url', startedAt, 'fail')
        recordYouTubeFailure(track, ytdlpError)
        addBreadcrumb(
            'YouTube extraction failed via yt-dlp URL',
            'music.youtube-extraction',
            'warning',
            {
                error: scrubUrls((ytdlpError as Error).message),
                url: safeUrlOrigin(track.url),
            },
        )
        noteFirstYouTubeFailure(track, ytdlpError)
        warnLog({
            message: 'Bridge: yt-dlp failed, falling back to SoundCloud',
            data: {
                error: (ytdlpError as Error).message,
                url: track.url,
                cleanedTitle,
                durationMs,
            },
        })
        return null
    }
}

type SearchOutcome =
    | {
          stream: Readable
          pick: ScoredYouTubeCandidate
          searchMs: number
          searchVia: YouTubeSearchVia
      }
    | { stream: null; rejected: RejectedYouTubeCandidate[] }

// Lists the top hits, plays the best one that passes validation, and never
// plays an unvalidated hit: no match returns the rejected list instead.
// searchMs splits the listing from the stream start in the success log.
async function streamValidatedSearchHit(
    query: string,
    cleanedTitle: string,
    cleanedAuthor: string,
    track: BridgeTrack,
): Promise<SearchOutcome> {
    const searchStartedAt = Date.now()
    const { candidates, via: searchVia } = await searchYouTubeCandidates(query)
    const searchMs = Date.now() - searchStartedAt
    const { ranked, rejected } = pickYouTubeCandidate(
        {
            title: cleanedTitle,
            author: cleanedAuthor,
            sourceTitle: track.title,
            duration: track.duration,
        },
        candidates,
    )
    if (ranked.length === 0) return { stream: null, rejected }
    const tries = ranked.slice(0, MAX_UNPLAYABLE_PICK_TRIES)
    for (const [index, pick] of tries.entries()) {
        try {
            const stream = await streamViaYtDlp(youtubeWatchUrl(pick.id))
            return { stream, pick, searchMs, searchVia }
        } catch (error) {
            const isLast = index === tries.length - 1
            if (isLast || isRaceLostError(error) || !isUnplayableVideo(error)) {
                throw error
            }
            warnLog({
                message:
                    'Bridge: YouTube search pick is unplayable, trying the next validated hit',
                data: {
                    query,
                    cleanedTitle,
                    videoId: pick.id,
                    channel: pick.channel,
                    error: (error as Error).message,
                },
            })
        }
    }
    // Unreachable: the last try returns or throws.
    return { stream: null, rejected }
}

// Validated hits tried in a row when the earlier ones cannot be played.
const MAX_UNPLAYABLE_PICK_TRIES = 3
// The video itself cannot be played (removed, private, region-locked or
// age-gated without a login): another upload of the same song usually can
// (the court of the 7 almonds, 4/12). Blocks and timeouts keep the old flow.
const UNPLAYABLE_VIDEO_RE =
    /video is not available|video unavailable|confirm your age|age-restricted|private video|has been removed|blocked it in your country|not made this video available/i

function isUnplayableVideo(error: unknown): boolean {
    return error instanceof Error && UNPLAYABLE_VIDEO_RE.test(error.message)
}

// Sentry log attributes drop arrays, so `rejected` never reached the log
// search; this flat string is what explains a failed request there (4/12).
function summarizeRejected(
    rejected: readonly RejectedYouTubeCandidate[],
): string {
    return rejected
        .map(
            (r) =>
                `${r.reason}: ${r.title} [${r.channel}, ${r.durationSec ?? '?'}s]`,
        )
        .join(' | ')
        .slice(0, 800)
}

function describePick(pick: ScoredYouTubeCandidate) {
    return {
        videoId: pick.id,
        channel: pick.channel,
        videoDurationSec: pick.durationSec,
        score: Number(pick.score.toFixed(2)),
        ...(pick.lengthRelaxed ? { lengthRelaxed: true } : {}),
    }
}

// An empty result keeps the 'empty' class it had before validation existed;
// hits that all failed validation get their own class.
function noteNoValidatedHit(
    track: BridgeTrack,
    rejected: RejectedYouTubeCandidate[],
): void {
    if (!firstYouTubeFailure.has(track)) {
        firstYouTubeFailure.set(track, rejected.length ? 'no_match' : 'empty')
    }
}

async function attemptYtDlpSearch(
    cleanedTitle: string,
    cleanedAuthor: string,
    track: BridgeTrack,
): Promise<Readable | null> {
    const ytQuery = `${cleanSearchQuery(cleanedTitle, cleanedAuthor)} official audio`
    const startedAt = Date.now()
    try {
        const outcome = await streamValidatedSearchHit(
            ytQuery,
            cleanedTitle,
            cleanedAuthor,
            track,
        )
        if (!outcome.stream) {
            const durationMs = observeStage('ytdlp_search', startedAt, 'fail')
            noteNoValidatedHit(track, outcome.rejected)
            warnLog({
                message: outcome.rejected.length
                    ? 'Bridge: no validated YouTube search hit, retrying with a broader query'
                    : 'Bridge: yt-dlp YouTube search returned nothing, retrying with a broader query',
                data: {
                    query: ytQuery,
                    cleanedTitle,
                    trackDuration: track.duration,
                    rejected: outcome.rejected,
                    rejectedSummary: summarizeRejected(outcome.rejected),
                    durationMs,
                },
            })
            return attemptBroadYtDlpSearch(cleanedTitle, cleanedAuthor, track)
        }
        const durationMs = observeStage('ytdlp_search', startedAt, 'ok')
        recordYtDlpSuccess()
        cacheResolution(track, youtubeResolution(outcome.pick, 'ytdlp-search'))
        addBreadcrumb(
            'YouTube search stream resolved for Spotify source',
            'music.youtube-extraction',
            'info',
        )
        infoLog({
            message:
                'Bridge: streamed via yt-dlp YouTube search (Spotify source)',
            data: {
                query: ytQuery,
                title: cleanedTitle,
                ...describePick(outcome.pick),
                searchMs: outcome.searchMs,
                searchVia: outcome.searchVia,
                durationMs,
            },
        })
        return outcome.stream
    } catch (ytSearchError) {
        if (isRaceLostError(ytSearchError)) return null
        const durationMs = observeStage('ytdlp_search', startedAt, 'fail')
        recordYouTubeFailure(track, ytSearchError)
        addBreadcrumb(
            'YouTube extraction failed via search',
            'music.youtube-extraction',
            'warning',
            {
                error: scrubUrls((ytSearchError as Error).message),
                searchText: ytQuery,
            },
        )
        noteFirstYouTubeFailure(track, ytSearchError)
        const isEmpty = classifyYtDlpFailure(ytSearchError) === 'empty'
        warnLog({
            message: isEmpty
                ? 'Bridge: yt-dlp YouTube search returned nothing, retrying with a broader query'
                : 'Bridge: yt-dlp YouTube search failed, falling back to SoundCloud',
            data: {
                error: (ytSearchError as Error).message,
                query: ytQuery,
                cleanedTitle,
                durationMs,
            },
        })
        // Niche tracks often have no "<title> <artist> official audio" hit at
        // all (LUCKY-79). Only an empty result is worth one broader retry;
        // 403, bot-check and timeout keep the existing flow.
        if (isEmpty) {
            return attemptBroadYtDlpSearch(cleanedTitle, cleanedAuthor, track)
        }
        return null
    }
}

// Broader YouTube query: no " official audio" suffix, title cut at its first
// parenthetical (or reduced to the song core), and only the lead artist when
// the author field is a credit list. A version the Spotify title asks for
// ("Duvet - Acoustic") goes back in: cleanTitle dropped it, and without it
// the search only finds the original, which the duration check rejects
// (#3276).
function buildBroadYtQuery(
    cleanedTitle: string,
    cleanedAuthor: string,
    sourceTitle: string,
): string {
    const leadArtist = cleanedAuthor
        .split(/,|;|\bfeat\.?\s|\bft\.?\s/i)[0]
        .trim()
    const query = cleanSearchQuery(
        computeCoreTitleCandidate(cleanedTitle, cleanedAuthor),
        leadArtist,
    )
    if (!query) return query
    return [query, ...missingVersionMarkers(sourceTitle, query)].join(' ')
}

async function attemptBroadYtDlpSearch(
    cleanedTitle: string,
    cleanedAuthor: string,
    track: BridgeTrack,
): Promise<Readable | null> {
    // SoundCloud already won the race: nothing this retry finds can be used.
    if (raceWonByAnotherArm()) return null
    const broadQuery = buildBroadYtQuery(
        cleanedTitle,
        cleanedAuthor,
        track.title,
    )
    if (!broadQuery) return null
    broadSearchTried.add(track)
    const startedAt = Date.now()
    try {
        const outcome = await streamValidatedSearchHit(
            broadQuery,
            cleanedTitle,
            cleanedAuthor,
            track,
        )
        if (!outcome.stream) {
            const durationMs = observeStage(
                'ytdlp_search_broad',
                startedAt,
                'fail',
            )
            warnLog({
                message:
                    'Bridge: no validated YouTube broad search hit, falling back to SoundCloud',
                data: {
                    query: broadQuery,
                    cleanedTitle,
                    trackDuration: track.duration,
                    rejected: outcome.rejected,
                    rejectedSummary: summarizeRejected(outcome.rejected),
                    durationMs,
                },
            })
            return null
        }
        const durationMs = observeStage('ytdlp_search_broad', startedAt, 'ok')
        recordYtDlpSuccess()
        cacheResolution(
            track,
            youtubeResolution(outcome.pick, 'ytdlp-search-broad'),
        )
        addBreadcrumb(
            'YouTube broad search stream resolved after empty result',
            'music.youtube-extraction',
            'info',
        )
        infoLog({
            message: 'Bridge: streamed via yt-dlp broad YouTube search retry',
            data: {
                query: broadQuery,
                title: cleanedTitle,
                ...describePick(outcome.pick),
                searchMs: outcome.searchMs,
                searchVia: outcome.searchVia,
                durationMs,
            },
        })
        return outcome.stream
    } catch (broadError) {
        if (isRaceLostError(broadError)) return null
        const durationMs = observeStage('ytdlp_search_broad', startedAt, 'fail')
        recordYouTubeFailure(track, broadError)
        addBreadcrumb(
            'YouTube broad search retry failed',
            'music.youtube-extraction',
            'warning',
            {
                error: scrubUrls((broadError as Error).message),
                searchText: broadQuery,
            },
        )
        warnLog({
            message:
                'Bridge: yt-dlp broad YouTube search retry failed, falling back to SoundCloud',
            data: {
                error: (broadError as Error).message,
                query: broadQuery,
                cleanedTitle,
                durationMs,
            },
        })
        return null
    }
}

// The cached YouTube URL for a Spotify track. Metrics, breaker and failure
// class follow the normal search path so cache hits are not invisible.
// `killSwitch` marks a HOSTED_YOUTUBE_ENABLED rejection: the cache entry is
// still good and a fresh search would be rejected the same way, so the caller
// goes straight to SoundCloud.
async function attemptCachedSpotifySource(
    cachedUrl: string,
    track: BridgeTrack,
    cleanedTitle: string,
): Promise<{ stream: Readable | null; killSwitch: boolean }> {
    const startedAt = Date.now()
    try {
        const stream = await streamViaYtDlpPrewarmed(cachedUrl)
        const durationMs = observeStage('ytdlp_search', startedAt, 'ok')
        recordYtDlpSuccess()
        infoLog({
            message: 'Bridge: Spotify cache hit - streamed via cached URL',
            data: { cleanedTitle, durationMs },
        })
        return { stream, killSwitch: false }
    } catch (error) {
        if (isRaceLostError(error)) return { stream: null, killSwitch: false }
        const durationMs = observeStage('ytdlp_search', startedAt, 'fail')
        recordYouTubeFailure(track, error, cachedUrl)
        addBreadcrumb(
            'YouTube extraction failed via cached Spotify source',
            'music.youtube-extraction',
            'warning',
            { error: scrubUrls((error as Error).message) },
        )
        noteFirstYouTubeFailure(track, error)
        const killSwitch = (error as Error).message.includes(
            'HOSTED_YOUTUBE_ENABLED',
        )
        warnLog({
            message: killSwitch
                ? 'Bridge: Spotify cache hit but YouTube is disabled - skipping to SoundCloud'
                : 'Bridge: Spotify cache hit but stream failed - searching fresh',
            data: {
                error: (error as Error).message,
                cleanedTitle,
                durationMs,
            },
        })
        return { stream: null, killSwitch }
    }
}

const SOUNDCLOUD_STAGES: Record<string, BridgeStage> = {
    'soundcloud-full': 'soundcloud_full',
    'soundcloud-title': 'soundcloud_title',
    'soundcloud-core': 'soundcloud_core',
}

// The cached SoundCloud upload for a Spotify track, streamed with no search:
// it skips the YouTube stages and the SoundCloud search ladder that found it.
// Observed and stamped under the stage that originally matched it, so the
// Now Playing footnote and the stage metrics read the same as a fresh match.
async function attemptCachedSoundCloud(
    cached: SourceResolution,
    track: BridgeTrack,
    cleanedTitle: string,
): Promise<Readable | null> {
    const fallbackStage: StreamBridgeFallbackStage =
        cached.method in SOUNDCLOUD_STAGES
            ? (cached.method as StreamBridgeFallbackStage)
            : 'soundcloud-full'
    const stage = SOUNDCLOUD_STAGES[fallbackStage]
    const startedAt = Date.now()
    try {
        const stream = await streamSoundCloudTrack(cached.id)
        const durationMs = observeStage(stage, startedAt, 'ok')
        stampFallbackStage(track, fallbackStage)
        infoLog({
            message:
                'Bridge: Spotify cache hit - streamed via cached SoundCloud track',
            data: { stage: fallbackStage, cleanedTitle, durationMs },
        })
        return stream
    } catch (error) {
        const durationMs = observeStage(stage, startedAt, 'fail')
        warnLog({
            message:
                'Bridge: Spotify cache hit but SoundCloud stream failed - resolving fresh',
            data: {
                error: (error as Error).message,
                cleanedTitle,
                durationMs,
            },
        })
        return null
    }
}

// The track's own YouTube video id, when its URL is a YouTube watch link.
function youtubeUrlVideoId(track: BridgeTrack): string | null {
    return track.url && isHost(track.url, 'youtube.com', 'youtu.be')
        ? extractYouTubeVideoId(track.url)
        : null
}

async function pickYoutubeiSearchHit(
    query: string,
    cleanedTitle: string,
    cleanedAuthor: string,
    track: BridgeTrack,
) {
    const candidates = await searchYoutubeiCandidates(query)
    return pickYouTubeCandidate(
        {
            title: cleanedTitle,
            author: cleanedAuthor,
            sourceTitle: track.title,
            duration: track.duration,
        },
        candidates,
    )
}

type YoutubeiPlan =
    | { urlVideoId: string; query?: undefined }
    | { urlVideoId: null; query: string }

// What the youtubei stage would try for this track, or null to skip it: off
// with HOSTED_YOUTUBE_ENABLED, and no search when the yt-dlp search already
// reached YouTube and found no valid hit (same catalog, same miss).
function planYoutubeiNative(
    track: BridgeTrack,
    cleanedTitle: string,
    cleanedAuthor: string,
): YoutubeiPlan | null {
    if (!isHostedYoutubeEnabled()) return null
    const urlVideoId = youtubeUrlVideoId(track)
    if (urlVideoId) return { urlVideoId }
    const searchMissed = ['no_match', 'empty'].includes(
        firstYouTubeFailure.get(track) ?? '',
    )
    if (!cleanedTitle || searchMissed) return null
    return {
        urlVideoId: null,
        query: `${cleanSearchQuery(cleanedTitle, cleanedAuthor)} official audio`,
    }
}

function logYoutubeiStreamed(
    track: BridgeTrack,
    cleanedTitle: string,
    plan: YoutubeiPlan,
    pick: ScoredYouTubeCandidate | null,
    durationMs: number,
): void {
    addBreadcrumb(
        'YouTube stream resolved via youtubei',
        'music.youtube-extraction',
        'info',
    )
    infoLog({
        message: 'Bridge: streamed via youtubei',
        data: {
            stage: 'youtubei-native',
            title: cleanedTitle || track.title,
            ...(pick
                ? { query: plan.query, ...describePick(pick) }
                : { videoId: plan.urlVideoId }),
            durationMs,
        },
    })
}

// Second YouTube client (youtubei.js), tried after every yt-dlp stage failed
// or the 403 breaker skipped them, before SoundCloud. A YouTube URL streams
// that video; anything else streams the top validated search hit. A failed
// attempt appends its label to `youtubeStages` for the exhausted event.
async function attemptYoutubeiNative(
    track: BridgeTrack,
    cleanedTitle: string,
    cleanedAuthor: string,
    youtubeStages: string[],
): Promise<Readable | null> {
    const plan = planYoutubeiNative(track, cleanedTitle, cleanedAuthor)
    if (!plan) return null
    const startedAt = Date.now()
    try {
        const hit = plan.query
            ? await pickYoutubeiSearchHit(
                  plan.query,
                  cleanedTitle,
                  cleanedAuthor,
                  track,
              )
            : null
        if (hit && !hit.pick) {
            const durationMs = observeStage(
                'youtubei_native',
                startedAt,
                'fail',
            )
            warnLog({
                message:
                    'Bridge: no validated youtubei search hit, falling back to SoundCloud',
                data: {
                    query: plan.query,
                    cleanedTitle,
                    trackDuration: track.duration,
                    rejected: hit.rejected,
                    durationMs,
                },
            })
            youtubeStages.push('youtubei-native')
            return null
        }
        const pick = hit?.pick ?? null
        const stream = await streamViaYoutubei(
            pick ? pick.id : (plan.urlVideoId as string),
        )
        const durationMs = observeStage('youtubei_native', startedAt, 'ok')
        stampBridgeSource(track, 'youtubei-native')
        if (pick) {
            cacheResolution(track, youtubeResolution(pick, 'youtubei-native'))
        }
        logYoutubeiStreamed(track, cleanedTitle, plan, pick, durationMs)
        return stream
    } catch (error) {
        const durationMs = observeStage('youtubei_native', startedAt, 'fail')
        addBreadcrumb(
            'YouTube extraction failed via youtubei',
            'music.youtube-extraction',
            'warning',
            { error: scrubUrls((error as Error).message) },
        )
        noteFirstYouTubeFailure(track, error)
        warnLog({
            message: 'Bridge: youtubei failed, falling back to SoundCloud',
            data: {
                // googlevideo errors can carry signed stream URLs.
                error: scrubUrls((error as Error).message),
                videoId: plan.urlVideoId ?? undefined,
                query: plan.query,
                cleanedTitle,
                durationMs,
            },
        })
        youtubeStages.push('youtubei-native')
        return null
    }
}

// Which accounts a SoundCloud upload may come from for this attempt.
type SoundCloudUploadRule = {
    expectedArtists: readonly string[]
    allowReupload: boolean
}

async function attemptSoundCloud(
    query: string,
    track: BridgeTrack,
    stageLabel: StreamBridgeFallbackStage,
    failureMessage: string,
    cleanedTitle: string,
    uploads: SoundCloudUploadRule,
): Promise<Readable | null> {
    const startedAt = Date.now()
    try {
        const { stream, match } = await resolveViaSoundCloud(
            query,
            track.duration,
            { ...uploads, sourceTitle: track.title },
        )
        const durationMs = observeStage(
            stageLabel === 'soundcloud-title'
                ? 'soundcloud_title'
                : 'soundcloud_full',
            startedAt,
            'ok',
        )
        if (claimStageResult()) stampFallbackStage(track, stageLabel)
        cacheResolution(track, soundCloudResolution(match, stageLabel))
        infoLog({
            message: 'Bridge: streamed via SoundCloud',
            data: { stage: stageLabel, cleanedTitle, durationMs },
        })
        return stream
    } catch (error) {
        // Stopped because yt-dlp won: not a SoundCloud miss.
        if (isRaceLostError(error)) return null
        const durationMs = observeStage(
            stageLabel === 'soundcloud-title'
                ? 'soundcloud_title'
                : 'soundcloud_full',
            startedAt,
            'fail',
        )
        // A search that matched nothing is expected while other stages may
        // still play the track; it surfaces in the exhausted line (#3275).
        const log = recordSoundCloudMiss(track, stageLabel, error)
            ? debugLog
            : warnLog
        log({
            message: failureMessage,
            data: {
                error: (error as Error).message,
                cleanedTitle,
                durationMs,
            },
        })
        return null
    }
}

type SoundCloudMissStage =
    'soundcloud-full' | 'soundcloud-title' | 'soundcloud-core'

// Why each SoundCloud stage of a play rejected its candidates, for the
// exhausted line. Only expected misses (the matcher's typed errors) land here.
const soundCloudMisses = new WeakMap<
    BridgeTrack,
    Partial<Record<SoundCloudMissStage, unknown>>
>()
const EXPECTED_SOUNDCLOUD_MISSES = new Set([
    'SoundCloudNoMatchError',
    'SoundCloudDrmError',
])

/** Records an expected miss and says whether it was one. */
function recordSoundCloudMiss(
    track: BridgeTrack,
    stage: StreamBridgeFallbackStage,
    error: unknown,
): boolean {
    if (
        !(error instanceof Error) ||
        !EXPECTED_SOUNDCLOUD_MISSES.has(error.name)
    ) {
        return false
    }
    const misses = soundCloudMisses.get(track) ?? {}
    misses[stage as SoundCloudMissStage] =
        (error as Error & { rejected?: unknown }).rejected ?? []
    soundCloudMisses.set(track, misses)
    return true
}

// Accounts a SoundCloud upload may come from: the track author and, for a
// YouTube upload whose author is a channel ("MoonWalker777"), the artist in
// front of an "Artist - Song" title.
function soundCloudArtists(
    cleanedTitle: string,
    cleanedAuthor: string,
): string[] {
    const [lead, rest] = cleanedTitle.split(/\s[-\u2013\u2014]\s/, 2)
    return rest ? [cleanedAuthor, lead] : [cleanedAuthor]
}

// #2142: this stage used to be gated on "the title had a parenthetical to
// strip", so titles without one (most tracks) silently never got a third
// attempt. It now always runs after stage 2 fails, broadening via
// extractSongCore (e.g. "Artist - Song" -> "Song") when there is no
// parenthetical to strip. The only reason to skip is a query that would
// be byte-identical to one already tried.
function computeCoreTitleCandidate(
    cleanedTitle: string,
    cleanedAuthor: string,
): string {
    const openParen = cleanedTitle.indexOf('(')
    const parenStrippedTitle =
        openParen > 0 ? cleanedTitle.slice(0, openParen).trim() : cleanedTitle
    return parenStrippedTitle !== cleanedTitle
        ? parenStrippedTitle
        : (extractSongCore(cleanedTitle, cleanedAuthor) ?? parenStrippedTitle)
}

async function attemptCoreStageOrLogExhausted(
    track: BridgeTrack,
    cleanedTitle: string,
    cleanedAuthor: string,
    youtubeStages: string[],
    expectedArtists: readonly string[],
): Promise<Readable | null> {
    const coreTitle = computeCoreTitleCandidate(cleanedTitle, cleanedAuthor)
    const alreadyTriedQueries = new Set([
        cleanSearchQuery(cleanedTitle, cleanedAuthor),
        cleanedTitle,
    ])

    if (!coreTitle || alreadyTriedQueries.has(coreTitle)) {
        logAllStagesExhausted(track, cleanedTitle, [
            ...youtubeStages,
            'soundcloud-full',
            'soundcloud-title',
        ])
        return null
    }

    const startedAt = Date.now()
    try {
        const { stream, match } = await resolveViaSoundCloud(
            coreTitle,
            track.duration,
            { expectedArtists, sourceTitle: track.title },
        )
        const durationMs = observeStage('soundcloud_core', startedAt, 'ok')
        stampFallbackStage(track, 'soundcloud-core')
        cacheResolution(track, soundCloudResolution(match, 'soundcloud-core'))
        infoLog({
            message: 'Bridge: streamed via SoundCloud',
            data: { stage: 'soundcloud-core', cleanedTitle, durationMs },
        })
        return stream
    } catch (coreError) {
        recordSoundCloudMiss(track, 'soundcloud-core', coreError)
        const coreDurationMs = observeStage(
            'soundcloud_core',
            startedAt,
            'fail',
        )
        logAllStagesExhausted(
            track,
            cleanedTitle,
            [
                ...youtubeStages,
                'soundcloud-full',
                'soundcloud-title',
                'soundcloud-core',
            ],
            { coreTitle, error: coreError, durationMs: coreDurationMs },
        )
        return null
    }
}

// Counts one breaker-open play and says whether it is the first of its episode.
// The play probe is not a user play: it neither counts nor takes the episode's
// one report (#3149).
function claimBreakerReport(track: BridgeTrack): boolean {
    if (isPlayProbe()) return false
    extractionFailuresTotal.inc({ type: 'breaker_open' })
    return claimBreakerEpisodeReport(
        breakerEpisodeByTrack.get(track) ?? getBreakerEpisode(),
    )
}

// Exhausted without the all-exhausted event (empty title, SoundCloud circuit
// open). A breaker-open play still counts, and only the first of its episode
// leaves the error unmarked so it is captured as an exception once.
function earlyExhaustedError(track: BridgeTrack, message: string): Error {
    const duplicate =
        firstYouTubeFailure.get(track) === 'breaker_open' &&
        !claimBreakerReport(track)
    return new BridgeExhaustedError(message, duplicate)
}

function logAllStagesExhausted(
    track: BridgeTrack,
    cleanedTitle: string,
    stages: string[],
    extra: {
        coreTitle?: string
        error?: unknown
        durationMs?: number
    } = {},
): void {
    reportedExhausted.add(track)
    // The probe records its own failure; this line and the Sentry event count
    // failed plays of real users (#2920).
    if (isPlayProbe()) return
    const failureClass = firstYouTubeFailure.get(track) ?? 'none'
    // An open breaker is a known condition: count each play, but send one
    // Sentry event per episode instead of one per play (#3082).
    const sendToSentry =
        failureClass !== 'breaker_open' || claimBreakerReport(track)
    if (sendToSentry) {
        captureMessage(
            'YouTube extraction exhausted all fallback stages',
            'warning',
            { title: track.title, url: safeUrlOrigin(track.url), stages },
            {
                category: 'music.youtube-extraction',
                stage: 'all-exhausted',
                failure_class: failureClass,
                stages_tried: stages.join(','),
            },
            ['youtube-extraction-exhausted', failureClass],
        )
    }
    warnLog({
        message: 'Bridge: all stages exhausted',
        error: extra.error,
        data: {
            title: track.title,
            cleanedTitle,
            coreTitle: extra.coreTitle,
            durationMs: extra.durationMs,
            url: track.url,
            stages,
            soundCloudRejected: soundCloudMisses.get(track),
        },
    })
}

// discord-player runs the extractor chain for one track more than once when a
// stream cannot be produced: `createGenericStream` hands the track to every
// extractor (YoutubeExtractor.validate accepts any string, so it reaches
// `createResilientStream`), and on failure `createFallbackStream` searches
// YouTube for "title author" and calls `createResilientStream` again with the
// search hit. Both calls happen inside one `extractors.context.provide(...)`
// scope, which is the only identity they share. A pass that already failed
// there is recorded here (with the URL that failed) so the second call does
// not repeat every yt-dlp/SoundCloud attempt (#2740). The fallback hit is a
// different upload, which can succeed where the original was geo-blocked or
// private, so a different URL still gets one direct yt-dlp attempt.
const exhaustedPasses = new WeakMap<object, string | null>()
// Passes whose first failure already sent the all-exhausted event.
const reportedPasses = new WeakSet<object>()

function currentPassKey(ext: unknown): object | null {
    try {
        const scope = (
            ext as { context?: { getContext?: () => unknown } } | undefined
        )?.context?.getContext?.()
        return scope !== null && typeof scope === 'object' ? scope : null
    } catch {
        return null
    }
}

export async function createResilientStream(
    track: BridgeTrack,
    ext?: unknown,
): Promise<Readable> {
    const passKey = currentPassKey(ext)
    breakerPlays.set(track, passKey ?? {})
    if (passKey && exhaustedPasses.has(passKey)) {
        return retryExhaustedPass(
            track,
            exhaustedPasses.get(passKey) ?? null,
            reportedPasses.has(passKey),
        )
    }

    const startedAt = Date.now()
    try {
        const stream = await resolveResilientStream(track)
        const durationMs = observeStage('bridge_total', startedAt, 'ok')
        debugLog({
            message: 'Bridge: resolved',
            data: { title: track.title, durationMs },
        })
        return stream
    } catch (error) {
        const durationMs = observeStage('bridge_total', startedAt, 'fail')
        if (passKey) {
            exhaustedPasses.set(passKey, track.url ?? null)
            if (isReportedBridgeExhausted(error)) reportedPasses.add(passKey)
        }
        debugLog({
            message: 'Bridge: failed',
            data: {
                title: track.title,
                error: (error as Error).message,
                durationMs,
            },
        })
        throw error
    }
}

// Second call inside an exhausted pass. No bridge_total observation here: it
// must stay one per track so the /play latency percentiles are not skewed.
// Only a different, non-Spotify URL gets a single yt-dlp URL attempt (the
// stage observation of that attempt is fine); no search, no SoundCloud.
async function retryExhaustedPass(
    track: BridgeTrack,
    failedUrl: string | null,
    reported: boolean,
): Promise<Readable> {
    const url = track.url
    const canRescue =
        Boolean(url) &&
        url !== failedUrl &&
        !isHost(url as string, 'open.spotify.com') &&
        !isYtDlpBlocked()
    if (canRescue) {
        const stream = await attemptYtDlpUrl(track, cleanTitle(track.title))
        if (stream) {
            // This pass already observed bridge_total fail; the play plays
            // after all, so the failed-play alert subtracts it (#3079).
            playRescuedTotal.inc()
            return stream
        }
    }
    debugLog({
        message: 'Bridge: already exhausted for this play, failing fast',
        data: { title: track.title, rescueTried: canRescue },
    })
    throw new BridgeExhaustedError(
        `Bridge exhausted: no stream for "${track.title}"`,
        reported,
    )
}

/**
 * `onBeforeCreateStream` hook: Spotify has metadata only, so every Spotify
 * track is resolved by the bridge. Running it from this hook skips
 * discord-player's own pre-bridge work (SpotifyExtractor.stream ->
 * requestBridge -> SoundCloudExtractor.bridge does a SoundCloud search and
 * stream resolve before our bridge ever starts) and its generic/fallback
 * second pass. Other sources return null and keep the normal extractor chain.
 */
export async function streamSpotifyTrackViaBridge(
    track: Pick<Track, 'source'> & BridgeTrack,
): Promise<Readable | null> {
    if (track.source !== 'spotify') return null
    // Two plays of the same Track at once (#3064) ran every stage twice in
    // parallel. The second waits and replays the first one's cached match;
    // the stack names the caller that asked for it.
    return runBridgeStreamOnce(
        track,
        () => createResilientStream(track),
        () =>
            warnLog({
                message:
                    'Bridge: stream requested again while still resolving, waiting for the first',
                data: {
                    title: track.title,
                    caller: new Error('duplicate stream request').stack,
                },
            }),
    )
}

type SpotifyCacheRead = {
    cached: SpotifySourceEntry | null
    // The cached match was tried and no longer streams.
    staleCache: boolean
    stream?: Readable
}

// Spotify tracks: read the ISRC (it keys the resolution cache), then replay a
// cached SoundCloud match before any YouTube stage. A cached YouTube match
// waits for attemptSpotifyViaYtDlp.
async function readSpotifyCache(
    track: BridgeTrack,
    cleanedTitle: string,
    ytDlpBlocked: boolean,
): Promise<SpotifyCacheRead> {
    let isrc: string | null = null
    try {
        isrc = await ensureSpotifyIsrc(track)
    } catch {
        // A failed lookup only means the URL key is used.
    }
    const cached = await getSpotifySource(track.url as string, isrc).catch(
        () => null,
    )
    if (cached === null || isNegativeEntry(cached)) {
        return { cached, staleCache: false }
    }
    if (cached.source === 'youtube') {
        // yt-dlp will not try it this play: keep it for when it can.
        if (ytDlpBlocked) keepCachedEntry.add(track)
        return { cached, staleCache: false }
    }
    spotifyCacheTotal.inc({ result: 'hit' })
    if (!providerHealthService.isAvailable('soundcloud')) {
        return { cached, staleCache: false }
    }
    const stream = await attemptCachedSoundCloud(cached, track, cleanedTitle)
    return stream
        ? { cached, staleCache: false, stream }
        : { cached, staleCache: true }
}

// yt-dlp for a Spotify track: the cached YouTube match, then a fresh search.
async function attemptSpotifyViaYtDlp(
    track: BridgeTrack,
    cleanedTitle: string,
    cleanedAuthor: string,
    { cached, staleCache: staleBefore }: SpotifyCacheRead,
): Promise<Readable | null> {
    const spotifyUrl = track.url as string
    let staleCache = staleBefore
    if (cached === null) {
        spotifyCacheTotal.inc({ result: 'miss' })
    } else if (isNegativeEntry(cached)) {
        spotifyCacheTotal.inc({ result: 'negative' })
        debugLog({
            message: 'Bridge: Spotify cache negative hit - skipping yt-dlp',
            data: { cleanedTitle },
        })
        return null
    } else if (cached.source === 'youtube') {
        spotifyCacheTotal.inc({ result: 'hit' })
        const hit = await attemptCachedSpotifySource(
            youtubeWatchUrl(cached.id),
            track,
            cleanedTitle,
        )
        if (hit.stream) return hit.stream
        if (hit.killSwitch) {
            // Skip the fresh search and keep the entry.
            keepCachedEntry.add(track)
            return null
        }
        staleCache = true
    }
    // SoundCloud won while the cached match was failing: skip the fresh search.
    if (raceWonByAnotherArm()) return null
    const stream = await attemptYtDlpSearch(cleanedTitle, cleanedAuthor, track)
    if (stream) return stream
    // The cached match no longer streams and a fresh search found nothing
    // either: remember that for 5 min instead of paying for the same two
    // failures on every replay. A SoundCloud match found below overwrites it.
    // A probe never writes the cache real plays read (#2920).
    // A SoundCloud match that won the race already replaced the entry.
    if (staleCache && !isPlayProbe() && !raceWonByAnotherArm()) {
        await setSpotifySourceNegative(spotifyUrl, trackIsrc(track))
    }
    return null
}

// SoundCloud's full-query search, then the title-only one. A race loser skips
// the second search: nothing it finds can be used. `allowReupload` is off
// while YouTube can still play the exact track: someone else's upload is a
// last resort, never a faster substitute for the original.
async function attemptSoundCloudSearches(
    track: BridgeTrack,
    cleanedTitle: string,
    cleanedAuthor: string,
    expectedArtists: readonly string[],
    allowReupload: boolean,
): Promise<Readable | null> {
    const fullSearchStream = await attemptSoundCloud(
        cleanSearchQuery(cleanedTitle, cleanedAuthor),
        track,
        'soundcloud-full',
        'Bridge: SoundCloud primary search failed, retrying with title only',
        cleanedTitle,
        { expectedArtists, allowReupload },
    )
    if (fullSearchStream || raceWonByAnotherArm()) return fullSearchStream

    return attemptSoundCloud(
        cleanedTitle,
        track,
        'soundcloud-title',
        'Bridge: title-only SoundCloud failed, retrying without parentheticals',
        cleanedTitle,
        { expectedArtists, allowReupload },
    )
}

// Whether the race's SoundCloud searches turned down an upload only because
// it came from someone else's account. Only then is a second, last-resort
// pass worth its searches.
function raceSkippedReupload(track: BridgeTrack): boolean {
    const misses = soundCloudMisses.get(track)
    if (!misses) return false
    return Object.values(misses).some(
        (rejected) =>
            Array.isArray(rejected) &&
            rejected.some(
                (candidate) =>
                    (candidate as { reupload?: boolean }).reupload === true,
            ),
    )
}

// The yt-dlp stages and the SoundCloud searches, raced: see bridgeRace.
function raceYtDlpAndSoundCloud(
    track: BridgeTrack,
    cleanedTitle: string,
    cleanedAuthor: string,
    isSpotifyUrl: boolean,
    spotifyCache: SpotifyCacheRead,
    expectedArtists: readonly string[],
): Promise<Readable | null> {
    return raceStreams([
        {
            name: 'yt-dlp',
            run: () =>
                isSpotifyUrl
                    ? attemptSpotifyViaYtDlp(
                          track,
                          cleanedTitle,
                          cleanedAuthor,
                          spotifyCache,
                      )
                    : attemptYtDlpUrl(track, cleanedTitle),
        },
        {
            name: 'soundcloud',
            run: () =>
                attemptSoundCloudSearches(
                    track,
                    cleanedTitle,
                    cleanedAuthor,
                    expectedArtists,
                    false,
                ),
        },
    ])
}

async function resolveResilientStream(track: BridgeTrack): Promise<Readable> {
    const cleanedTitle = cleanTitle(track.title)
    const cleanedAuthor = cleanAuthor(track.author)
    const isSpotifyUrl = track.url
        ? isHost(track.url, 'open.spotify.com')
        : false

    debugLog({
        message: 'Bridge: resolving stream',
        data: {
            title: track.title,
            author: track.author,
            cleanedTitle,
            cleanedAuthor,
            hasUrl: Boolean(track.url),
            isSpotifyUrl,
        },
    })

    let youtubeStages: string[] = []
    broadSearchTried.delete(track)
    keepCachedEntry.delete(track)
    // The same Track instance can be played again: drop the previous play's
    // failure class so this play's event is fingerprinted by its own cause.
    firstYouTubeFailure.delete(track)
    reportedExhausted.delete(track)
    soundCloudMisses.delete(track)
    clearBridgeStamps(track)

    // YouTube is answering media downloads with 403: skip yt-dlp instead of
    // paying 4-10 s per play for a known failure (#2653).
    const ytDlpBlocked = isYtDlpBlocked()
    if (ytDlpBlocked) {
        youtubeStages = ['yt-dlp-blocked']
        if (!firstYouTubeFailure.has(track)) {
            firstYouTubeFailure.set(track, 'breaker_open')
            breakerEpisodeByTrack.set(track, getBreakerEpisode())
        }
        debugLog({
            message:
                'Bridge: yt-dlp blocked (YouTube 403), skipping to SoundCloud',
            data: { title: track.title },
        })
    }

    // #2871: yt-dlp and SoundCloud run at once and the first stream wins,
    // instead of paying yt-dlp's whole budget (8 s when it times out) before
    // SoundCloud starts. Only when both can run: yt-dlp not blocked, a URL
    // for it to resolve (not a SoundCloud URL: that is the exact track, a search
    // would only add load), a title for SoundCloud to search, SoundCloud up.
    const raceSoundCloud =
        !ytDlpBlocked &&
        Boolean(track.url) &&
        !isHost(track.url, 'soundcloud.com') &&
        Boolean(cleanedTitle) &&
        providerHealthService.isAvailable('soundcloud')
    const expectedArtists = soundCloudArtists(cleanedTitle, cleanedAuthor)

    if (!ytDlpBlocked && track.url && !isSpotifyUrl && !raceSoundCloud) {
        const stream = await attemptYtDlpUrl(track, cleanedTitle)
        if (stream) return stream
        youtubeStages = ['yt-dlp-url']
    }

    let spotifyCache: SpotifyCacheRead = { cached: null, staleCache: false }
    if (isSpotifyUrl) {
        const read = await readSpotifyCache(track, cleanedTitle, ytDlpBlocked)
        if (read.stream) return read.stream
        spotifyCache = read
    }

    if (raceSoundCloud) {
        const stream = await raceYtDlpAndSoundCloud(
            track,
            cleanedTitle,
            cleanedAuthor,
            isSpotifyUrl,
            spotifyCache,
            expectedArtists,
        )
        if (stream) return stream
        youtubeStages = isSpotifyUrl
            ? broadSearchTried.has(track)
                ? ['yt-dlp-search', 'yt-dlp-search-broad']
                : ['yt-dlp-search']
            : ['yt-dlp-url']
    } else if (!ytDlpBlocked && isSpotifyUrl) {
        const stream = await attemptSpotifyViaYtDlp(
            track,
            cleanedTitle,
            cleanedAuthor,
            spotifyCache,
        )
        if (stream) return stream
        youtubeStages = broadSearchTried.has(track)
            ? ['yt-dlp-search', 'yt-dlp-search-broad']
            : ['yt-dlp-search']
    }

    // Neither yt-dlp branch ran (no URL): do not claim yt-dlp was attempted.
    if (youtubeStages.length === 0) youtubeStages = ['yt-dlp-not-attempted']

    const nativeStream = await attemptYoutubeiNative(
        track,
        cleanedTitle,
        cleanedAuthor,
        youtubeStages,
    )
    if (nativeStream) return nativeStream

    if (!cleanedTitle) {
        warnLog({
            message:
                'Bridge: yt-dlp failed and title is empty, cannot fallback',
            data: { url: track.url },
        })
        throw earlyExhaustedError(
            track,
            'Bridge exhausted: no stream for empty title',
        )
    }

    if (!providerHealthService.isAvailable('soundcloud')) {
        addBreadcrumb(
            'SoundCloud circuit open, skipping fallback',
            'music.youtube-extraction',
            'warning',
        )
        warnLog({
            message:
                'Bridge: SoundCloud circuit open, skipping fallback stages',
            data: {
                title: track.title,
                cleanedTitle,
                url: track.url,
            },
        })
        throw earlyExhaustedError(
            track,
            `Bridge exhausted: no stream for "${track.title}"`,
        )
    }

    // The race already ran the full and title-only searches, without
    // re-uploads. YouTube has failed by now, so they run again only when a
    // re-upload was what they turned down.
    if (!raceSoundCloud || raceSkippedReupload(track)) {
        const soundCloudStream = await attemptSoundCloudSearches(
            track,
            cleanedTitle,
            cleanedAuthor,
            expectedArtists,
            true,
        )
        if (soundCloudStream) return soundCloudStream
    }

    const coreStream = await attemptCoreStageOrLogExhausted(
        track,
        cleanedTitle,
        cleanedAuthor,
        youtubeStages,
        expectedArtists,
    )
    if (coreStream) return coreStream

    throw new BridgeExhaustedError(
        `Bridge exhausted: no stream for "${track.title}"`,
        reportedExhausted.has(track),
    )
}
