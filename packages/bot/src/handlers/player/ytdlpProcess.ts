import {
    audioFormatArgs,
    captureSourceAudioQuality,
} from './sourceAudioQuality'
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import {
    accessSync,
    constants,
    copyFileSync,
    mkdtempSync,
    rmSync,
    statSync,
} from 'node:fs'
import { setPriority, tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import type { Readable } from 'node:stream'
import { infoLog, warnLog } from '@lucky/shared/utils'
import { assertDefined } from '@lucky/shared/utils/guards'
import { isHostedYoutubeEnabled } from '../../config/featureFlags'
import { ytdlpLiveProcesses } from '../../utils/monitoring/prometheus'
import {
    classifyYtDlpFailure,
    countYtDlpFailure,
    markYtDlpBudgetMiss,
} from './ytdlpBlockBreaker'
import {
    RaceLostError,
    isRaceLostError,
    onRaceLost,
    raceLostByThisArm,
} from './bridgeRace'
import { YtDlpStageClock, ytDlpFailureLine } from './ytdlpStages'

// Absolute path, not a bare "yt-dlp" resolved via PATH lookup (CWE-426):
// the Dockerfile symlinks the venv binary to this fixed location. Override
// for local dev where it may live elsewhere (e.g. a pyenv/homebrew path).
const YTDLP_BINARY_PATH =
    process.env.YTDLP_BINARY_PATH || '/usr/local/bin/yt-dlp'

const ALLOWED_YTDLP_DOMAINS = new Set([
    'youtube.com',
    'www.youtube.com',
    'youtu.be',
    'music.youtube.com',
    'soundcloud.com',
    'www.soundcloud.com',
])

// Subset of ALLOWED_YTDLP_DOMAINS the HOSTED_YOUTUBE_ENABLED kill switch
// actually gates. This module also streams the allowlisted SoundCloud
// domains via yt-dlp, and that path has nothing to do with YouTube, so it
// must keep working when YouTube is disabled.
const YOUTUBE_YTDLP_DOMAINS = new Set([
    'youtube.com',
    'www.youtube.com',
    'youtu.be',
    'music.youtube.com',
])

function isYoutubeYtDlpTarget(url: string): boolean {
    // streamViaYtDlpSearch always builds a `ytsearch1:<query>` string, which
    // only ever searches YouTube.
    if (url.startsWith('ytsearch')) return true
    try {
        const hostname = new URL(url).hostname.toLowerCase().replace(/\.$/, '')
        return YOUTUBE_YTDLP_DOMAINS.has(hostname)
    } catch {
        // Not a parseable URL: validateYtDlpUrl below will reject it on its
        // own terms, independent of the flag.
        return false
    }
}

function validateYtDlpUrl(url: string): void {
    if (url.startsWith('ytsearch')) return
    let parsed: URL
    try {
        parsed = new URL(url)
    } catch (error) {
        throw new Error(`yt-dlp: invalid URL`, { cause: error })
    }
    if (parsed.protocol !== 'https:') {
        throw new Error(`yt-dlp: only https URLs are allowed`)
    }
    if (
        !ALLOWED_YTDLP_DOMAINS.has(
            parsed.hostname.toLowerCase().replace(/\.$/, ''),
        )
    ) {
        throw new Error(`yt-dlp: domain not in allowlist: ${parsed.hostname}`)
    }
}

// ADR 2026-06-18 (youtube-extraction-reliability): YouTube's velocity-based
// bot detection returns 403 on cookie-less requests. Point YTDLP_COOKIES_FILE
// at a Netscape-format cookies.txt (exported from a logged-in browser
// session) to authenticate yt-dlp's requests. Optional - falls back to the
// prior cookie-less behavior when unset or the file isn't there.
let loggedCookiesMissing = false
let loggedCookiesApplied = false
let cookiesRejectedWarnedAt = 0

// "cookies file applied" only proves the file is readable. When the cookies
// retry gets the same sign-in challenge, the session in the file is logged
// out or expired, and every YouTube play falls to SoundCloud until someone
// re-exports it (2026-10-19). Warn about that, at most once an hour.
const COOKIES_REJECTED_WARN_COOLDOWN_MS = 60 * 60_000

// Test-only: the log-once dedup above is module-level state, so tests that
// assert on it must reset between cases instead of relying on run order.
export function __resetYtdlpCookiesLogStateForTests(): void {
    loggedCookiesMissing = false
    loggedCookiesApplied = false
    cookiesRejectedWarnedAt = 0
    cookiesUnparseableWarnedAt = 0
}

// Since 2026-10-19 the plain attempt hit YouTube's bot-check on nearly every
// request, so a recent plain bot-check skipped that wasted attempt and went
// straight to the cookies path (#2921). By 2026-11 the bot-check was rare and
// isolated (8 of 1324 plain attempts in 7 days, none within 15 min of
// another), while the cookies path is slower (p50 7.4 s vs 2.3 s, plain p99
// 4.4 s) and timed out on 4 of 41 attempts. 33 of those 41 were plays the
// shortcut diverted after a single bot-check (#3333). The shortcut now arms
// on a second plain bot-check in a row, i.e. when the bot-check is sticky
// again. A 403 on the cookies attempt signals that cookies are also degraded;
// clear the shortcut and the bot-check history so plain runs on the next call.
//
// While it stays sticky, each re-check that is refused doubles the wait, up to
// the maximum: 2026-12-19 to 12-23, plays in servers paid for 409 refused plain
// attempts (p50 1.7 s each) and 24 that streamed. A plain attempt that streams
// starts over.
export const PLAIN_BOTCHECK_SKIP_WINDOW_MS = 15 * 60_000
export const PLAIN_BOTCHECK_SKIP_MAX_MS = 2 * 60 * 60_000
let plainBotChecksInARow = 0
let plainBotCheckSkipUntil = 0

export function __resetPlainBotCheckStateForTests(): void {
    resetPlainBotCheckState()
}

function resetPlainBotCheckState(): void {
    plainBotChecksInARow = 0
    plainBotCheckSkipUntil = 0
}

function recordPlainBotCheck(now: number): void {
    // Attempts already running when the shortcut armed are the same refusal,
    // not another one.
    if (now < plainBotCheckSkipUntil) return
    plainBotChecksInARow += 1
    if (plainBotChecksInARow < 2) return
    plainBotCheckSkipUntil =
        now +
        Math.min(
            PLAIN_BOTCHECK_SKIP_WINDOW_MS * 2 ** (plainBotChecksInARow - 2),
            PLAIN_BOTCHECK_SKIP_MAX_MS,
        )
}

function warnCookiesRejected(cookiesFile: string | undefined): void {
    const now = Date.now()
    if (now - cookiesRejectedWarnedAt < COOKIES_REJECTED_WARN_COOLDOWN_MS)
        return
    cookiesRejectedWarnedAt = now
    warnLog({
        message:
            'Bridge: yt-dlp still got the sign-in check with cookies, re-export the cookies file (secrets/README.md)',
        data: { cookiesFile },
    })
}

// A readable file can still be garbage to yt-dlp (truncated, saved as JSON,
// pasted with spaces instead of tabs). yt-dlp then fails the cookies attempt
// with "does not look like a Netscape format cookies file" before reaching
// YouTube, so the bot ran cookie-less for hours on 2026-12-14 with only a
// generic "yt-dlp failed" in the logs. Name the real problem, hourly.
const COOKIES_UNPARSEABLE_MARKER = 'does not look like a Netscape format'
let cookiesUnparseableWarnedAt = 0

function warnCookiesUnparseable(cookiesFile: string | undefined): void {
    const now = Date.now()
    if (now - cookiesUnparseableWarnedAt < COOKIES_REJECTED_WARN_COOLDOWN_MS)
        return
    cookiesUnparseableWarnedAt = now
    warnLog({
        message:
            'Bridge: yt-dlp cannot parse the cookies file, re-export it in Netscape format (secrets/README.md)',
        data: { cookiesFile },
    })
}

function warnIfCookiesUnusable(error: unknown): void {
    const cookiesFile = process.env.YTDLP_COOKIES_FILE
    if (needsSignIn(error)) warnCookiesRejected(cookiesFile)
    else if (
        error instanceof Error &&
        error.message.includes(COOKIES_UNPARSEABLE_MARKER)
    )
        warnCookiesUnparseable(cookiesFile)
}

function isReadableFile(cookiesFile: string): boolean {
    try {
        const stats = statSync(cookiesFile)
        // An empty file is as good as none: yt-dlp rejects it as "not a
        // Netscape format cookies file" and the attempt fails outright.
        if (!stats.isFile() || stats.size === 0) return false
        accessSync(cookiesFile, constants.R_OK)
        return true
    } catch {
        return false
    }
}

function ytdlpCookiesArgs(): string[] {
    const cookiesFile = process.env.YTDLP_COOKIES_FILE
    if (!cookiesFile) return []

    if (!isReadableFile(cookiesFile)) {
        if (!loggedCookiesMissing) {
            loggedCookiesMissing = true
            warnLog({
                message:
                    'Bridge: YTDLP_COOKIES_FILE is set but not a readable file — running cookie-less',
                data: { cookiesFile },
            })
        }
        return []
    }

    if (!loggedCookiesApplied) {
        loggedCookiesApplied = true
        infoLog({
            message: 'Bridge: yt-dlp cookies file applied',
            data: { cookiesFile },
        })
    }
    return ['--cookies', cookiesFile]
}

// yt-dlp writes its cookie jar back to the --cookies file when it exits, and
// one killed while writing (timeout, lost race) leaves the file empty. On
// 2026-12-14 and 2026-12-19 the shared file went to 0 bytes and every YouTube
// stream failed until it was restored by hand. Each run reads and writes its
// own copy inside its work dir instead, so the configured file is only read.
// When the copy fails the run keeps the configured file, as before.
export function privateCookiesArgs(
    cookiesArgs: string[],
    workDir: string,
): string[] {
    const flag = cookiesArgs.indexOf('--cookies')
    const source = flag >= 0 ? cookiesArgs[flag + 1] : undefined
    if (!source) return cookiesArgs
    const copy = join(workDir, 'cookies.txt')
    try {
        copyFileSync(source, copy)
    } catch {
        return cookiesArgs
    }
    const args = [...cookiesArgs]
    args[flag + 1] = copy
    return args
}

// ADR 2026-06-18, step 2 of the escalation ladder (amendment 2026-10-21):
// a bgutil po_token provider. The plugin sits in its own plugin dir (see the
// Dockerfile), outside yt-dlp's default search path, so it only loads when
// YTDLP_POT_PROVIDER_URL is set and nothing changes while it is unset. If the
// sidecar is down, the plugin's /ping fails fast and yt-dlp extracts without a
// PO token, exactly as it does with the provider unset.
const YTDLP_POT_PLUGIN_DIR =
    process.env.YTDLP_POT_PLUGIN_DIR || '/opt/ytdlp-plugins'
let loggedPotProvider = false

export function __resetYtdlpPotLogStateForTests(): void {
    loggedPotProvider = false
}

function ytdlpPotProviderArgs(url: string): string[] {
    const baseUrl = process.env.YTDLP_POT_PROVIDER_URL
    if (!baseUrl || !isYoutubeYtDlpTarget(url)) return []

    let parsed: URL | undefined
    try {
        parsed = new URL(baseUrl)
    } catch {
        // Falls through to the warning below.
    }
    // `;` separates extractor args, so it must not reach the arg value.
    const valid =
        (parsed?.protocol === 'http:' || parsed?.protocol === 'https:') &&
        !baseUrl.includes(';')
    if (!loggedPotProvider) {
        loggedPotProvider = true
        if (valid) {
            infoLog({
                message: 'Bridge: yt-dlp po_token provider configured',
                data: { origin: parsed?.origin },
            })
        } else {
            warnLog({
                message:
                    'Bridge: YTDLP_POT_PROVIDER_URL is not an http(s) URL, running without a po_token provider',
            })
        }
    }
    if (!valid) return []
    return [
        '--plugin-dirs',
        YTDLP_POT_PLUGIN_DIR,
        '--extractor-args',
        `youtubepot-bgutilhttp:base_url=${baseUrl}`,
    ]
}

// Prod 2026-11-12: 98 of 161 plain attempts in 24 h hit the 8 s budget. The
// default clients (tv_samsung, then mweb) now get a pre-roll ad and yt-dlp
// waits it out (~5 s) before googlevideo serves the stream, so a start took
// 7 to 13 s. visionos has no ad: measured 2.4 to 3.1 s on the same videos,
// full file downloaded.
//
// #3170: a client list is not a fallback chain. With visionos,default yt-dlp
// also fetched tv_samsung after visionos answered and then solved its JS
// challenge in a fresh node process, on every spawn. Prod container
// 2026-11-20, same video, 3 runs each: first byte 5.3 to 5.9 s against 2.0 to
// 2.4 s with visionos alone, so loaded starts crossed the 8 s budget. When
// visionos is refused, tv_samsung was refused too (LOGIN_REQUIRED on both),
// and that sign-in failure goes to the cookies retry, which keeps default:
// visionos takes no cookies, so the logged-in session needs the default
// clients.
//
// Do not narrow the logged-in list to tv_downgraded alone to save a request
// (#3843, reverted): real plays then started in about 8 s instead of 5 s (prod
// 2026-12-23). The gap matches the pre-roll wait yt-dlp applies per client. The
// play probe did not show it: its videos started in 3.4 to 3.8 s.
//
// With cookies the default clients are only asked when visionos gives no direct
// audio (ytdlp-plugins, first_client.py), so keep visionos first in the list.
function ytdlpYoutubeClientArgs(url: string, withCookies: boolean): string[] {
    if (!isYoutubeYtDlpTarget(url)) return []
    const clients = withCookies ? 'visionos,default' : 'visionos'
    return ['--extractor-args', `youtube:player_client=${clients}`]
}

// #2141: the prior 6s budget (set by #2044) sat inside the normal latency
// distribution rather than above it. Prod measurement with --cookies (the
// live path then; since #2653 cookies only apply on a sign-in retry) gave a
// p100 of 7673ms, and the
// 6s budget was killing 16.8% of otherwise-healthy resolutions. Set just
// above that measured p100.
//
// Still right for a cookie-less attempt (prod 2026-10-13 to 10-17): direct
// URL stream start 2.0-3.0s (n=10); search-path totals (flat search plus
// stream start) p99 8.2s, p100 8.9s over n=433, and the flat search alone is
// 1.4-2.4s (n=60), which leaves the stream start under 8s.
export const YTDLP_STREAM_START_TIMEOUT_MS = 8_000

// The cookies retry runs a logged-in session, and that stream start is slower
// than a cookie-less one. Measured in prod from the "Bridge: yt-dlp attempt"
// logs (attempt=cookies), 2026-10-21 20:30 to 2026-10-24 21:05 UTC, under the
// 15s measurement ceiling that #2911 set: n=13, all streamed, 0 timeouts;
// p50 8.2s, p90 9.6s, p99 10.6s, max 10.7s. Set just above that max (the
// #2141 convention), with a margin for the small sample. Before #2911, 9 of
// 14 cookie retries (2026-10-19 to 10-21) were cut at the 8s plain budget.
export const YTDLP_COOKIES_STREAM_START_TIMEOUT_MS = 12_000

// Only streamViaYtDlpSearch (single-shot ytsearch1) uses this. The bridge's
// search path lists candidates first (YTDLP_SEARCH_RESOLVE_TIMEOUT_MS) and
// then streams the pick through streamViaYtDlp, so its stream start gets
// YTDLP_STREAM_START_TIMEOUT_MS, not this (#2742).
export const YTDLP_SEARCH_STREAM_TIMEOUT_MS = 7_000

type YtDlpAttempt = 'plain' | 'forbidden_retry' | 'cookies'

// The bridge's durationMs spans the search and every attempt, so on its own
// it cannot tell a slow stream start from a slow search, or from a fast
// sign-in failure followed by the cookies retry. One line per YouTube attempt
// gives each phase its own number. SoundCloud is not logged: its budget is
// not in question and it would double the volume.
function spawnTimed(
    url: string,
    attempt: YtDlpAttempt,
    cookiesArgs: string[],
    timeoutMs: number,
): Promise<Readable> {
    if (!isYoutubeYtDlpTarget(url)) {
        return spawnYtDlp(url, cookiesArgs, timeoutMs)
    }
    const startedAt = Date.now()
    const stages = new YtDlpStageClock()
    const report = (outcome: string, timing?: StartTiming) =>
        infoLog({
            message: 'Bridge: yt-dlp attempt',
            data: {
                attempt,
                outcome,
                ms: Date.now() - startedAt,
                timeoutMs,
                ...timing,
                ...stages.snapshot(),
            },
        })
    return spawnYtDlp(url, cookiesArgs, timeoutMs, stages).then(
        (stream) => {
            report('ok')
            return stream
        },
        (error: unknown) => {
            report(
                isRaceLostError(error)
                    ? 'race_lost'
                    : classifyYtDlpFailure(error),
                startTimingOf(error),
            )
            throw error
        },
    )
}

// HOSTED_YOUTUBE_ENABLED (decisions/2026-09-27-music-first-positioning.md
// point 3): this is the layer that actually spawns yt-dlp against YouTube, so
// the kill switch is enforced here rather than only at the extractor
// registration in playerFactory.ts. Registration is normally the only path
// in, but this module is exported (re-exported at playerFactory.ts) and
// callers reaching it directly must not be able to bypass the flag.
// streamViaYtDlpSearch delegates to this function for every call, so this
// single check covers both the URL and search entry points. Scoped to actual
// YouTube targets (isYoutubeYtDlpTarget) so the allowlisted SoundCloud path
// through this same function keeps working when YouTube is disabled.
export function streamViaYtDlp(
    url: string,
    timeoutMs = YTDLP_STREAM_START_TIMEOUT_MS,
): Promise<Readable> {
    if (isYoutubeYtDlpTarget(url) && !isHostedYoutubeEnabled()) {
        return Promise.reject(
            new Error('yt-dlp: YouTube disabled (HOSTED_YOUTUBE_ENABLED)'),
        )
    }
    try {
        validateYtDlpUrl(url)
    } catch (err) {
        return Promise.reject(err)
    }
    // Fast-path: while the plain attempt keeps hitting the bot-check (two in a
    // row, #3333), skip it and go straight to cookies, saving
    // the ~1.6 s of wasted budget (#2921). A 403 on the cookies path means
    // cookies are also blocked; clear the shortcut so plain runs again on the
    // next call.
    if (isYoutubeYtDlpTarget(url) && Date.now() < plainBotCheckSkipUntil) {
        const cookiesArgs = ytdlpCookiesArgs()
        if (cookiesArgs.length > 0) {
            return spawnTimed(
                url,
                'cookies',
                cookiesArgs,
                Math.max(timeoutMs, YTDLP_COOKIES_STREAM_START_TIMEOUT_MS),
            ).catch((retryError: unknown) => {
                warnIfCookiesUnusable(retryError)
                if (classifyYtDlpFailure(retryError) === 'timeout')
                    markYtDlpBudgetMiss(retryError)
                if (classifyYtDlpFailure(retryError) === 'forbidden')
                    resetPlainBotCheckState()
                throw retryError
            })
        }
    }

    // Cookies only answer a sign-in challenge (#2653). Since 2026-10-06 a
    // logged-in session makes yt-dlp use web clients that need a GVS PO
    // token, so every cookie-backed download got HTTP 403, while the same
    // download without cookies streams. The bot-check that cookies were added
    // for (#2036) logged 0 times in the 30 days before.
    //
    // A per-request 403 is intermittent (measured 2026-10-13: 2 of 12 runs of
    // the same command, other runs of the same query succeeded). Re-running
    // gets a freshly signed URL and usually works, so a 403 is retried once,
    // cookie-less like the first attempt. Each cause gets at most one extra
    // attempt and only the first failure is inspected, so the paths never
    // chain: sign-in -> cookies retry, 403 -> plain retry, anything else ->
    // throw. A failure of the retry itself propagates as is. The retry runs
    // inside this function, so the block breaker (recordYtDlpFailure in the
    // bridge) only sees a 403 that also failed the retry.
    return spawnTimed(url, 'plain', [], timeoutMs).then(
        (stream) => {
            if (isYoutubeYtDlpTarget(url)) resetPlainBotCheckState()
            return stream
        },
        (error: unknown) => retryOnce(url, error, timeoutMs),
    )
}

async function retryOnce(
    url: string,
    error: unknown,
    timeoutMs: number,
): Promise<Readable> {
    if (classifyYtDlpFailure(error) === 'forbidden') {
        // Count the first 403 so Prometheus reflects every attempt, even
        // those the retry recovers. The block breaker (recordYtDlpFailure
        // in the bridge) only fires when the retry also fails (#2864).
        // YouTube only: the metric and its alert describe YouTube blocks.
        if (isYoutubeYtDlpTarget(url)) countYtDlpFailure(error)
        infoLog({
            message: 'Bridge: yt-dlp got HTTP 403, retrying once',
            data: { retry: 'forbidden' },
        })
        return spawnTimed(url, 'forbidden_retry', [], timeoutMs)
    }
    const cookiesArgs = needsSignIn(error) ? ytdlpCookiesArgs() : []
    if (cookiesArgs.length === 0) throw error
    // Count the first sign-in challenge too: the cookies retry may
    // recover it, and the breaker only sees a failed retry (#2864).
    if (isYoutubeYtDlpTarget(url)) countYtDlpFailure(error)
    // Bot-check on the plain attempt: the second one in a row arms the
    // fast-path skip (#2921, #3333).
    if (isYoutubeYtDlpTarget(url) && classifyYtDlpFailure(error) === 'botcheck')
        recordPlainBotCheck(Date.now())
    try {
        // Never less than the caller asked for.
        return await spawnTimed(
            url,
            'cookies',
            cookiesArgs,
            Math.max(timeoutMs, YTDLP_COOKIES_STREAM_START_TIMEOUT_MS),
        )
    } catch (retryError) {
        warnIfCookiesUnusable(retryError)
        // A slow logged-in start must not open the block breaker; see
        // markYtDlpBudgetMiss.
        if (classifyYtDlpFailure(retryError) === 'timeout')
            markYtDlpBudgetMiss(retryError)
        // 403 on the cookies retry: cookies are also blocked; clear the shortcut.
        if (
            isYoutubeYtDlpTarget(url) &&
            classifyYtDlpFailure(retryError) === 'forbidden'
        )
            resetPlainBotCheckState()
        throw retryError
    }
}

// Deliberately broad: matches both the bot-check ("Sign in to confirm you're
// not a bot") and the age gate ("Sign in to confirm your age"), since a
// logged-in cookies session is what an age-gated video needs. Not the same as
// classifyYtDlpFailure in ytdlpBlockBreaker.ts, which matches only the
// bot-check (#2779) so age-gate failures never open a YouTube-wide block.
function needsSignIn(error: unknown): boolean {
    return (
        error instanceof Error && error.message.includes('Sign in to confirm')
    )
}

// A timeout that fired 1.9 s past its 8 s budget (#2927) was either a slow
// synchronous spawn (the timer was armed only after spawn() returned) or an
// event-loop stall. The timer now counts the spawn against the budget, and a
// timeout carries both numbers so the attempt log tells them apart.
type StartTiming = { spawnMs: number; timerLagMs: number }

function startTimingOf(error: unknown): StartTiming | undefined {
    const timing = (error as { startTiming?: StartTiming } | null)?.startTiming
    return timing ?? undefined
}

// Room for the error line yt-dlp ends with.
const LATE_STDERR_CHARS = 4_000

function spawnYtDlp(
    url: string,
    cookiesArgs: string[],
    timeoutMs = YTDLP_STREAM_START_TIMEOUT_MS,
    stages?: YtDlpStageClock,
): Promise<Readable> {
    // Another source already won this play: spawning would only burn CPU.
    if (raceLostByThisArm()) return Promise.reject(new RaceLostError())
    return new Promise<Readable>((resolve, reject) => {
        // Monotonic: a wall-clock step must not stretch or cut the budget.
        const startedAt = performance.now()
        // HLS sources (SoundCloud AAC) make yt-dlp write fragment .part
        // files (`--Frag1.part`) to the cwd even with `-o -`. The container's
        // cwd (/app) is root-owned, and concurrent streams would clobber each
        // other's fragments in a shared dir, so each run gets its own.
        const workDir = mkdtempSync(join(tmpdir(), 'ytdlp-'))
        const removeWorkDir = () =>
            rmSync(workDir, { recursive: true, force: true })
        const proc = spawn(
            YTDLP_BINARY_PATH,
            [
                '--no-playlist',
                '-f',
                'bestaudio/best',
                ...audioFormatArgs,
                '-o',
                '-',
                // With `-o -` yt-dlp prints its steps to stderr, never into
                // the audio on stdout.
                ...(stages ? [] : ['--quiet']),
                '--no-warnings',
                '--no-progress',
                '--js-runtimes',
                `node:${process.execPath}`,
                ...ytdlpYoutubeClientArgs(url, cookiesArgs.length > 0),
                ...ytdlpPotProviderArgs(url),
                ...privateCookiesArgs(cookiesArgs, workDir),
                url,
            ],
            { stdio: ['ignore', 'pipe', 'pipe'], cwd: workDir },
        )
        proc.once('close', removeWorkDir)
        const kill = trackYtDlpChild(proc)

        // On every attempt this fires, the caller still has to wait out the
        // full duration before falling back to SoundCloud, so a long timeout
        // directly taxes perceived playback latency whenever yt-dlp is
        // degraded (rate-limited/blocked) rather than erroring fast. See the
        // constants above for why these aren't shorter. The 403 retry adds one
        // more attempt only after a fast failure, never after a timeout.
        const spawnMs = Math.round(performance.now() - startedAt)
        const delayMs = Math.max(0, timeoutMs - spawnMs)
        const dueAt = performance.now() + delayMs
        const timeout = setTimeout(() => {
            kill()
            reject(
                Object.assign(
                    new Error('yt-dlp: timed out waiting for stream start'),
                    {
                        startTiming: {
                            spawnMs,
                            timerLagMs: Math.round(performance.now() - dueAt),
                        },
                    },
                ),
            )
        }, delayMs)

        let settled = false
        // Set while the song downloads; false again once we stop it.
        let downloading = false
        const stop = () => {
            downloading = false
            kill()
        }
        const stderrChunks: Buffer[] = []
        let lateStderr = ''
        assertDefined(proc.stderr, 'stderr guaranteed by stdio config').on(
            'data',
            (chunk: Buffer) => {
                // What it says after the start only matters if it fails.
                if (settled) {
                    lateStderr = (lateStderr + chunk).slice(-LATE_STDERR_CHARS)
                    return
                }
                stderrChunks.push(chunk)
                stages?.push(chunk)
            },
        )

        // Losing a bridge race: stop now instead of running to the budget.
        onRaceLost(() => {
            if (settled) return
            settled = true
            clearTimeout(timeout)
            kill()
            reject(new RaceLostError())
        })

        assertDefined(proc.stdout, 'stdout guaranteed by stdio config').once(
            'data',
            (firstChunk: Buffer) => {
                if (settled) return
                settled = true
                clearTimeout(timeout)
                downloading = true
                const through = new PassThrough()
                void captureSourceAudioQuality(through, workDir)
                stopWhenAbandoned(through, stop)
                stopWhenStalled(
                    assertDefined(
                        proc.stdout,
                        'stdout guaranteed by stdio config',
                    ),
                    through,
                    stop,
                )
                through.write(firstChunk)
                assertDefined(
                    proc.stdout,
                    'stdout guaranteed by stdio config',
                ).pipe(through)
                resolve(through)
            },
        )

        proc.once('error', (err) => {
            removeWorkDir()
            if (settled) return
            settled = true
            clearTimeout(timeout)
            kill()
            reject(err)
        })

        proc.once('close', (code, signal) => {
            // The listener hears the song stop and the next one start.
            if (downloading && code !== 0) {
                warnLog({
                    message: 'yt-dlp: download failed after the song started',
                    data: {
                        url,
                        code,
                        signal,
                        downloadingMs: Math.round(
                            performance.now() - startedAt,
                        ),
                        reason: ytDlpFailureLine(lateStderr),
                    },
                })
            }
            if (settled) return
            settled = true
            clearTimeout(timeout)
            const failure = ytDlpFailureLine(
                Buffer.concat(stderrChunks).toString(),
            )
            const reason = failure ? ` - ${failure}` : ''
            if (code && code !== 0) {
                reject(new Error(`yt-dlp exited with code ${code}${reason}`))
            } else {
                reject(
                    new Error(
                        `yt-dlp exited without output (code ${code})${reason}`,
                    ),
                )
            }
        })
    })
}

/**
 * Niceness for yt-dlp children. The bot container has a CPU quota, and a
 * yt-dlp start (Python, the JS challenge solver it spawns, the HLS ffmpeg)
 * competed on equal terms with the Node thread that feeds the voice
 * connection every 20 ms: the event loop stalled 1.2 to 1.5 s at track
 * starts (prod 2026-11-30) and the audio stuttered, then played fast while
 * the player caught up. Children forked later by yt-dlp inherit the value.
 */
export const YTDLP_NICENESS = 10

function lowerPriority(proc: ChildProcess): void {
    if (proc.pid === undefined) return
    try {
        setPriority(proc.pid, YTDLP_NICENESS)
    } catch {
        // Not fatal: the child runs at normal priority.
    }
}

// SIGTERM alone is not enough: a yt-dlp blocked on a full pipe, or one whose
// ffmpeg child holds the download, can outlive it (#3119).
export const YTDLP_KILL_ESCALATION_MS = 3_000

/**
 * Counts the child in the live-process gauge and returns its kill switch:
 * SIGTERM once, then SIGKILL if the process is still there after
 * YTDLP_KILL_ESCALATION_MS. A no-op once the process is gone.
 */
function trackYtDlpChild(proc: ChildProcess): () => void {
    // 'exit' comes before stdio closes, and the stream handed to the player
    // can close in between: no kill for a process already gone. A failed
    // spawn emits 'error' and may never emit 'exit'.
    let gone = false
    let killed = false
    let force: ReturnType<typeof setTimeout> | undefined
    ytdlpLiveProcesses.inc()
    const markGone = () => {
        if (gone) return
        gone = true
        clearTimeout(force)
        ytdlpLiveProcesses.dec()
    }
    proc.once('exit', markGone)
    proc.once('close', markGone)
    proc.once('error', markGone)
    lowerPriority(proc)
    return () => {
        if (gone || killed) return
        killed = true
        proc.kill()
        // Closes our end of the pipe, so a downloader yt-dlp spawned (ffmpeg
        // for HLS) that outlives it fails its next write instead of blocking.
        proc.stdout?.destroy()
        force = setTimeout(() => proc.kill('SIGKILL'), YTDLP_KILL_ESCALATION_MS)
        force.unref()
    }
}

// Every caller hands the stream to the player at once, which pipes it into
// ffmpeg within the same play. A stream still unread after this long belongs
// to a track that was skipped or stopped while it resolved.
export const YTDLP_UNREAD_STREAM_GRACE_MS = 30_000

// When a track ends early (skip, stop, a new filter), discord-player destroys
// its ffmpeg transcoder, which only unpipes this stream. Nothing reads it any
// more, yt-dlp blocks on a full pipe and stays alive holding ~57MB: prod
// gathered 29 of them in 3h and the container hit its memory limit (OOM kill
// 2026-11-09 23:54Z). An unpipe leaves no data listener; a paused playback
// (backpressure) keeps its listener, so pausing never stops the stream.
//
// The unpipe is watched through the listener removal, not through 'pause': a
// playing stream sits in backpressure nearly all the time, so it is already
// paused when the reader goes away and no 'pause' fires (#3119: 4 of 6 yt-dlp
// children orphaned 24 min after a restart, all from tracks that had played).
function stopWhenAbandoned(stream: PassThrough, onAbandon: () => void): void {
    let stopped = false
    const stop = () => {
        if (stopped) return
        stopped = true
        clearTimeout(unread)
        onAbandon()
    }
    const stopIfUnread = () => {
        if (stream.listenerCount('data') > 0 || stream.destroyed) return
        stop()
        stream.destroy()
    }
    const unread = setTimeout(() => {
        if (!stream.readableDidRead) stopIfUnread()
    }, YTDLP_UNREAD_STREAM_GRACE_MS)
    unread.unref()
    watchPipeDestinations(stream, () => {
        stop()
        stream.destroy()
    })
    stream.on('pause', () => setImmediate(stopIfUnread))
    stream.on('removeListener', (event) => {
        if (event === 'data') setImmediate(stopIfUnread)
    })
    stream.once('close', stop)
}

// discord-player pipes this stream into its FFmpeg transcoder, a Duplex that
// forwards 'unpipe' and 'drain' to the ffmpeg child's stdio and never emits
// 'close' itself. On a skip it SIGKILLs ffmpeg, so the pipe is never undone
// and the removeListener check above never fires: prod 2026-11-28 had 6
// yt-dlp children, all from tracks skipped 2 to 120s in, blocked on a full
// stdout for hours. Watching the destination itself catches that: once the
// reader's process exits (or the reader closes), nothing will read again.
function watchPipeDestinations(
    stream: PassThrough,
    onReaderGone: () => void,
): void {
    const pipe = stream.pipe.bind(stream)
    stream.pipe = (<T extends NodeJS.WritableStream>(
        destination: T,
        options?: { end?: boolean },
    ): T => {
        const reader = destination as unknown as {
            once?: (event: string, listener: () => void) => unknown
            process?: Pick<ChildProcess, 'once'> | null
        }
        reader.process?.once('exit', onReaderGone)
        reader.once?.('close', onReaderGone)
        return pipe(destination, options)
    }) as PassThrough['pipe']
}

// Backstop for every abandon path stopWhenAbandoned cannot see: once the
// reader stops pulling, yt-dlp blocks on its full stdout and keeps ~58MB for
// good. Prod 2026-11-28: 6 such children (0.5 to 29MB written, none read for
// hours, 0 listeners) pushed the 1GiB container into two OOM kills, at
// 07:44Z and 08:30Z. A playing track pulls data every few seconds; only a
// pause this long goes quiet, and ending that track is cheaper than the OOM.
export const YTDLP_STALLED_STREAM_KILL_MS = 15 * 60_000

// The same pause cut the track short for whoever came back: a 24/7 call that
// emptied for 15 minutes lost the rest of its song, then waited for the next
// one to load (prod 2026-12-22, 09:01Z to 09:33Z). After a minute unread the
// rest of the file moves to memory, so yt-dlp exits on its own and nothing is
// lost. 8MB is about 8 minutes of Opus audio; a longer track keeps yt-dlp
// waiting for the reader, and the backstop above still applies to it.
export const YTDLP_PAUSED_STREAM_BUFFER_MS = 60_000
export const YTDLP_PAUSED_STREAM_BUFFER_BYTES = 8 * 1024 * 1024

function stopWhenStalled(
    source: Readable,
    stream: PassThrough,
    onStall: () => void,
): void {
    let timer: ReturnType<typeof setTimeout> | undefined
    let bufferTimer: ReturnType<typeof setTimeout> | undefined
    const arm = () => {
        clearTimeout(timer)
        timer = setTimeout(() => {
            warnLog({
                message: 'yt-dlp: stream stalled, stopping the process',
                data: { stalledMs: YTDLP_STALLED_STREAM_KILL_MS },
            })
            onStall()
            // Ends the track instead of leaving the player waiting forever.
            stream.end()
        }, YTDLP_STALLED_STREAM_KILL_MS)
        timer.unref()
        clearTimeout(bufferTimer)
        bufferTimer = setTimeout(
            () => bufferRest(source, stream),
            YTDLP_PAUSED_STREAM_BUFFER_MS,
        )
        bufferTimer.unref()
    }
    arm()
    source.on('data', arm)
    const disarm = () => {
        clearTimeout(timer)
        clearTimeout(bufferTimer)
    }
    source.once('close', disarm)
    stream.once('close', disarm)
}

const buffering = new WeakSet<Readable>()

/** Reads what is left of `source` into `stream`'s buffer, up to the cap. */
function bufferRest(source: Readable, stream: PassThrough): void {
    // Not a paused reader: the source itself has nothing to give.
    if (!stream.writableNeedDrain) return
    if (stream.writableLength >= YTDLP_PAUSED_STREAM_BUFFER_BYTES) return
    // Already at it, and the download went quiet for a while.
    if (buffering.has(source)) return
    buffering.add(source)
    const end = () => stream.end()
    const take = (chunk: Buffer) => {
        if (stream.destroyed) return
        stream.write(chunk)
        if (stream.writableLength < YTDLP_PAUSED_STREAM_BUFFER_BYTES) return
        // Back to waiting for the reader.
        source.off('data', take)
        source.off('end', end)
        buffering.delete(source)
        source.pipe(stream)
    }
    source.unpipe(stream)
    source.on('data', take)
    source.once('end', end)
    source.resume()
}

export function streamViaYtDlpSearch(query: string): Promise<Readable> {
    if (!query.trim())
        return Promise.reject(new Error('yt-dlp search: empty query'))
    return streamViaYtDlp(`ytsearch1:${query}`, YTDLP_SEARCH_STREAM_TIMEOUT_MS)
}

export type YtSearchCandidate = {
    id: string
    title: string
    channel: string
    durationSec: number | null
}

// A flat search only fetches the results page (no player JS, no formats):
// prod 2026-10-14 to 10-20, 1.4-2.4s over n=60. The stream of the chosen
// video then gets its own YTDLP_STREAM_START_TIMEOUT_MS, the same budget a
// direct URL play has.
export const YTDLP_SEARCH_RESOLVE_TIMEOUT_MS = 5_000
const YTDLP_SEARCH_MAX_OUTPUT_BYTES = 64 * 1024

/**
 * Lists the top YouTube search hits without streaming any of them, so the
 * caller can validate title, channel and duration before playing one.
 * Resolves [] when the search has no results.
 */
export function searchYtDlpCandidates(
    query: string,
    limit = 5,
): Promise<YtSearchCandidate[]> {
    if (!query.trim())
        return Promise.reject(new Error('yt-dlp search: empty query'))
    if (!isHostedYoutubeEnabled()) {
        return Promise.reject(
            new Error('yt-dlp: YouTube disabled (HOSTED_YOUTUBE_ENABLED)'),
        )
    }
    if (raceLostByThisArm()) return Promise.reject(new RaceLostError())
    return new Promise<YtSearchCandidate[]>((resolve, reject) => {
        const proc = spawn(
            YTDLP_BINARY_PATH,
            [
                '--flat-playlist',
                '--no-warnings',
                '--print',
                '%(.{id,title,channel,duration})j',
                `ytsearch${limit}:${query}`,
            ],
            { stdio: ['ignore', 'pipe', 'pipe'], cwd: tmpdir() },
        )
        const kill = trackYtDlpChild(proc)

        let settled = false
        const finish = (error: Error | null, result?: YtSearchCandidate[]) => {
            if (settled) return
            settled = true
            clearTimeout(timeout)
            if (error) reject(error)
            else resolve(result ?? [])
        }

        const timeout = setTimeout(() => {
            kill()
            finish(new Error('yt-dlp: timed out resolving search results'))
        }, YTDLP_SEARCH_RESOLVE_TIMEOUT_MS)

        onRaceLost(() => {
            if (settled) return
            kill()
            finish(new RaceLostError())
        })

        const stdoutChunks: Buffer[] = []
        let stdoutBytes = 0
        const stderrChunks: Buffer[] = []
        assertDefined(proc.stdout, 'stdout guaranteed by stdio config').on(
            'data',
            (chunk: Buffer) => {
                stdoutBytes += chunk.length
                if (stdoutBytes <= YTDLP_SEARCH_MAX_OUTPUT_BYTES) {
                    stdoutChunks.push(chunk)
                }
            },
        )
        assertDefined(proc.stderr, 'stderr guaranteed by stdio config').on(
            'data',
            (chunk: Buffer) => stderrChunks.push(chunk),
        )

        proc.once('error', (err) => {
            kill()
            finish(err)
        })

        proc.once('close', (code, signal) => {
            // A signal kill reports code null: that output is partial, so only
            // a clean exit counts as a search result.
            if (code !== 0) {
                const stderr = Buffer.concat(stderrChunks).toString().trim()
                const reason = stderr ? ` - ${stderr.split('\n')[0]}` : ''
                const exit = code === null ? `signal ${signal}` : `code ${code}`
                finish(new Error(`yt-dlp exited with ${exit}${reason}`))
                return
            }
            finish(
                null,
                parseSearchCandidates(Buffer.concat(stdoutChunks).toString()),
            )
        })
    })
}

function parseSearchCandidates(output: string): YtSearchCandidate[] {
    const candidates: YtSearchCandidate[] = []
    for (const line of output.split('\n')) {
        if (!line.trim()) continue
        try {
            const entry = JSON.parse(line) as Record<string, unknown>
            if (typeof entry.id !== 'string' || !entry.id) continue
            candidates.push({
                id: entry.id,
                title: typeof entry.title === 'string' ? entry.title : '',
                channel: typeof entry.channel === 'string' ? entry.channel : '',
                durationSec:
                    typeof entry.duration === 'number' && entry.duration > 0
                        ? entry.duration
                        : null,
            })
        } catch {
            // A truncated or non-JSON line is skipped, not fatal.
        }
    }
    return candidates
}
