import { extractionFailuresTotal } from '../../utils/monitoring/prometheus'
import { isPlayProbe } from './probeContext'
import { isExtractorDegraded, setExtractorDegraded } from './extractorHealth'

// Since 2026-10-06 YouTube answers yt-dlp media downloads with HTTP 403 for
// days at a time, and every play paid 4-10 s waiting for that failure before
// the SoundCloud fallback (#2653). Two 403s for distinct videos with no
// successful stream between them and less than FORBIDDEN_WINDOW_MS apart
// open this breaker, and the
// bridge skips yt-dlp for the cooldown. The breaker is process-global, so it
// must not trip on one guild's bad luck (#2973):
// - 'forbidden' and 'botcheck' open it only across at least two DISTINCT video
//   ids inside the window; repeats of one video are a per-video problem.
// - 'timeout' and 'empty' share a separate streak that needs
//   SLOW_FAILURE_THRESHOLD failures in the window (#2742: a timeout storm
//   still trips it, but two plain 8 s timeouts no longer do). 'empty' is
//   grouped here because a no-output exit is also what an unavailable or
//   private video yields, so it is a weaker YouTube-wide signal than a 403.
// - 'other' neither counts nor breaks anything. The window outlasts the
//   cooldown, so a 403 on the first play after it reopens the breaker while
//   the block lasts, but a lone per-video 403 long after the last one does
//   not. A success closes it. Kept
// apart from providerHealthService on purpose: that one also orders search
// providers, and YouTube search still works while downloads are blocked.
//
// 'botcheck' ("Sign in to confirm you're not a bot") is treated the same as
// 'forbidden' for streak and degradation purposes: both are YouTube
// access-denial signals (#2744). The age gate ("Sign in to confirm your age")
// is per-video and stays 'other'.
//
// A timeout of the cookies retry is a budget miss, not a YouTube-wide
// signal: by then the plain attempt already got the bot-check, and a
// logged-in stream start is normally slow (5.8-7.5s against the old 8s,
// 2026-10-19 to 10-21). Counting it opened the breaker on slow starts and
// switched YouTube off for everyone (52 exhausted vs 3 plays, 10-19T23:44Z
// to 10-20T17:44Z). markYtDlpBudgetMiss tags such an error: the metric
// still counts it as 'timeout', but like 'other' it neither counts toward
// the streak nor breaks it.
//
// One play can reach yt-dlp up to three times: a cached URL then a fresh
// search (often of the same video), an empty search then the broad one, or a
// failed pass then discord-player's fallback hit. Counting each one let a
// single bad upload open the breaker for every guild. With `play`, only the
// first failure of that play that counts joins the streak; a budget miss or
// 'other' does not use up the play, so a later bot-check in it still counts.
// The metric still counts every attempt.
//
// The breaker only clears the youtube degraded gauge it set itself, so a
// boot-time registration failure (playerFactory) is never cleared by a
// later yt-dlp success. The gauge clears when the block expires, even if
// the bot is idle.
export const YTDLP_BLOCK_COOLDOWN_MS = 10 * 60_000
const FORBIDDEN_DISTINCT_VIDEOS = 2
const SLOW_FAILURE_THRESHOLD = 4
export const FORBIDDEN_WINDOW_MS = 15 * 60_000
// Right after a boot or a deploy handover two bots share the host and every
// session restores at once, so stream starts time out for host reasons, not
// YouTube's. On 2026-12-20 (v2.114.1) four such timeouts in the first 90 s
// opened the breaker and left YouTube off for 10 min. 'timeout' and 'empty'
// do not join the streak during this grace; 403 and bot-check still do.
export const YTDLP_STARTUP_GRACE_MS = 5 * 60_000

export type YtDlpFailureType =
    'forbidden' | 'botcheck' | 'empty' | 'timeout' | 'other'

// video key -> last access-denial time, and timestamps of timeout/empty failures
const forbiddenByVideo = new Map<string, number>()
let slowFailureAts: number[] = []
let anonymousVideoSeq = 0
let blockedUntil = 0
let slowGraceUntil = 0
let degradedByBreaker = false
// The open-breaker Sentry event is sent once per episode (#3082). Episodes are
// numbered so a play claims the one it was blocked in, not the current one.
let episodeSeq = 0
let reportedEpisode = 0
let expiryTimer: ReturnType<typeof setTimeout> | undefined
const budgetMisses = new WeakSet<object>()
const countedPlays = new WeakSet<object>()

export function markYtDlpBudgetMiss(error: unknown): void {
    if (typeof error === 'object' && error !== null) budgetMisses.add(error)
}

export function classifyYtDlpFailure(error: unknown): YtDlpFailureType {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('HTTP Error 403')) return 'forbidden'
    if (/Sign in to confirm you.re not a bot/.test(message)) return 'botcheck'
    if (message.includes('exited without output')) return 'empty'
    if (message.includes('timed out')) return 'timeout'
    return 'other'
}

function clearBreakerDegraded(): void {
    clearTimeout(expiryTimer)
    expiryTimer = undefined
    if (!degradedByBreaker) return
    degradedByBreaker = false
    setExtractorDegraded('youtube', false)
}

function markBreakerDegraded(): void {
    clearTimeout(expiryTimer)
    expiryTimer = setTimeout(() => isYtDlpBlocked(), YTDLP_BLOCK_COOLDOWN_MS)
    expiryTimer.unref?.()
    if (degradedByBreaker || isExtractorDegraded('youtube')) return
    degradedByBreaker = true
    setExtractorDegraded('youtube', true)
}

/**
 * Counts a yt-dlp failure in the Prometheus counter without updating the
 * circuit breaker. Use for failures that are immediately retried: the first
 * 403 before a retry-once attempt should be counted but must not open the
 * breaker — only a 403 that also failed the retry reaches recordYtDlpFailure.
 */
export function countYtDlpFailure(error: unknown): void {
    // A synthetic probe reports through its own metrics (#2920).
    if (isPlayProbe()) return
    extractionFailuresTotal.inc({ type: classifyYtDlpFailure(error) })
}

// Failures that neither count toward the streak nor use up the play: 'other',
// a budget miss, and a slow failure during the startup grace.
function isIgnoredFailure(
    type: YtDlpFailureType,
    error: unknown,
    now: number,
): boolean {
    if (type === 'other') return true
    if (typeof error === 'object' && error !== null && budgetMisses.has(error))
        return true
    return (type === 'timeout' || type === 'empty') && now < slowGraceUntil
}

/**
 * `videoId` identifies the video that failed. Without one, each failure counts
 * as a distinct video (the pre-#2973 behavior).
 */
export function recordYtDlpFailure(
    error: unknown,
    now = Date.now(),
    play?: object,
    videoId?: string,
): void {
    // A probe failure must not open the breaker that gates real plays (#2920).
    if (isPlayProbe()) return
    const type = classifyYtDlpFailure(error)
    extractionFailuresTotal.inc({ type })
    if (isIgnoredFailure(type, error, now)) return
    if (play) {
        if (countedPlays.has(play)) return
        countedPlays.add(play)
    }
    let opens: boolean
    if (type === 'forbidden' || type === 'botcheck') {
        for (const [key, at] of forbiddenByVideo) {
            if (now - at >= FORBIDDEN_WINDOW_MS) forbiddenByVideo.delete(key)
        }
        forbiddenByVideo.set(videoId ?? `anon-${anonymousVideoSeq++}`, now)
        opens = forbiddenByVideo.size >= FORBIDDEN_DISTINCT_VIDEOS
    } else {
        slowFailureAts = slowFailureAts.filter(
            (at) => now - at < FORBIDDEN_WINDOW_MS,
        )
        slowFailureAts.push(now)
        opens = slowFailureAts.length >= SLOW_FAILURE_THRESHOLD
    }
    if (opens) {
        if (now >= blockedUntil) episodeSeq++
        blockedUntil = now + YTDLP_BLOCK_COOLDOWN_MS
        markBreakerDegraded()
    }
}

/**
 * Starts (or extends) the window in which 'timeout' and 'empty' failures do
 * not count toward the breaker. Called when the bot becomes ready and when a
 * standby receives a handed-over guild.
 */
export function startYtDlpBreakerGrace(now = Date.now()): void {
    slowGraceUntil = Math.max(slowGraceUntil, now + YTDLP_STARTUP_GRACE_MS)
}

export function recordYtDlpSuccess(): void {
    // Nor may a probe success close one that real plays opened (#2920).
    if (isPlayProbe()) return
    forbiddenByVideo.clear()
    slowFailureAts = []
    blockedUntil = 0
    clearBreakerDegraded()
}

export function isYtDlpBlocked(now = Date.now()): boolean {
    if (now < blockedUntil) return true
    clearBreakerDegraded()
    return false
}

/** Id of the current breaker-open episode; a new one starts on each open. */
export function getBreakerEpisode(): number {
    return episodeSeq
}

/**
 * True for the first exhausted play of a breaker-open episode, false for the
 * rest of it. `episode` is the id the play observed when it was blocked, so a
 * play that outlives its episode cannot use up a newer episode's report.
 * Callers still count every play in Prometheus.
 */
export function claimBreakerEpisodeReport(episode: number): boolean {
    if (episode === reportedEpisode) return false
    reportedEpisode = episode
    return true
}
