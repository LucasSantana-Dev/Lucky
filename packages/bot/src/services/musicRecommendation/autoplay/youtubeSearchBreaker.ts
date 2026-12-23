import { infoLog, warnLog } from '@lucky/shared/utils'
import { TimeoutError } from '@lucky/shared/utils/async'

// YouTube's in-process search (youtubei) sometimes stops answering for 15 to
// 60 minutes while the rest of the bot is fine: on 2026-12-22 and 12-23, 740
// autoplay searches ran into the 5 s ceiling, refills came back empty and the
// listeners heard songs they had just heard. A healthy answer takes 0.6 s
// (p95 0.9 s, Sentry spans), so an arm that is silent for 2 s is given up
// while there is still time to ask SoundCloud, and after a few in a row
// YouTube is not asked at all for a while.
//
// The silence is a block: all 25 searches given up on in 2.117.0 ended in a
// 403 after 5 to 10 s. It outlasts one cooldown, so a check in the background
// finds out when it is over, instead of the next person who types /play.
export const YOUTUBE_ARM_TIMEOUT_MS = 2_000
export const YOUTUBE_STALL_THRESHOLD = 3
export const YOUTUBE_STALL_COOLDOWN_MS = 60_000
// The check starts a new session first, so it does not have to wait for the
// block to end by itself.
export const YOUTUBE_FIRST_CHECK_MS = 5_000

let stallsInARow = 0
let stalledSince = 0
let stalledUntil = 0
let probe: (() => Promise<unknown>) | null = null
let probeTimer: NodeJS.Timeout | undefined

/** True while the in-process YouTube search should not be asked. */
export function isYoutubeSearchStalled(): boolean {
    return Date.now() < stalledUntil
}

/** A block answers late (seen as a timeout) or with a 403. */
function isBlocked(error: unknown): boolean {
    return (
        error instanceof TimeoutError ||
        (error instanceof Error && /status code 403\b/.test(error.message))
    )
}

function clearStall(): void {
    stallsInARow = 0
    stalledUntil = 0
    clearTimeout(probeTimer)
}

function scheduleProbe(delayMs: number): void {
    clearTimeout(probeTimer)
    probeTimer = setTimeout(() => void runProbe(), delayMs)
    probeTimer.unref()
}

async function runProbe(): Promise<void> {
    try {
        await probe?.()
    } catch (error) {
        if (isBlocked(error)) {
            if (isYoutubeSearchStalled()) {
                scheduleProbe(YOUTUBE_STALL_COOLDOWN_MS)
            }
            return
        }
    }
    if (!isYoutubeSearchStalled()) return
    clearStall()
    infoLog({
        message: 'YouTube search answers again',
        data: { stalledMs: Date.now() - stalledSince },
    })
}

/**
 * Sets the search that checks whether YouTube answers again. With one, a
 * stall lasts until it gets an answer; without one, for the cooldown.
 */
export function setYoutubeProbe(search: () => Promise<unknown>): void {
    probe = search
}

/**
 * Records how a YouTube search ended. Only a block counts: any other error is
 * an answer, and an answer clears the count.
 */
export function recordYoutubeSearch(error?: unknown): void {
    if (!isBlocked(error)) {
        clearStall()
        return
    }
    stallsInARow++
    if (stallsInARow < YOUTUBE_STALL_THRESHOLD || isYoutubeSearchStalled()) {
        return
    }
    stalledSince = Date.now()
    stalledUntil = probe ? Infinity : stalledSince + YOUTUBE_STALL_COOLDOWN_MS
    if (probe) scheduleProbe(YOUTUBE_FIRST_CHECK_MS)
    warnLog({
        message: 'YouTube search stopped answering, not asking it for now',
        data: { stallsInARow, cooldownMs: YOUTUBE_STALL_COOLDOWN_MS },
    })
}

/** Test hook: forgets every recorded search. */
export function resetYoutubeSearchBreakerForTests(): void {
    clearStall()
    probe = null
}
