import { warnLog } from '@lucky/shared/utils'
import { TimeoutError } from '@lucky/shared/utils/async'

// YouTube's in-process search (youtubei) sometimes stops answering for 15 to
// 60 minutes while the rest of the bot is fine: on 2026-12-22 and 12-23, 740
// autoplay searches ran into the 5 s ceiling, refills came back empty and the
// listeners heard songs they had just heard. A healthy answer takes 0.6 s
// (p95 0.9 s, Sentry spans), so an arm that is silent for 2 s is given up
// while there is still time to ask SoundCloud, and after a few in a row
// YouTube is not asked at all for a while.
export const YOUTUBE_ARM_TIMEOUT_MS = 2_000
export const YOUTUBE_STALL_THRESHOLD = 3
export const YOUTUBE_STALL_COOLDOWN_MS = 60_000

let stallsInARow = 0
let stalledUntil = 0

/** True while autoplay should search SoundCloud instead of YouTube. */
export function isYoutubeSearchStalled(): boolean {
    return Date.now() < stalledUntil
}

/**
 * Records how a YouTube search ended. Only silence counts: an error is an
 * answer. After the cooldown one more stall reopens it, an answer clears it.
 */
export function recordYoutubeSearch(error?: unknown): void {
    if (!(error instanceof TimeoutError)) {
        stallsInARow = 0
        stalledUntil = 0
        return
    }
    stallsInARow++
    if (stallsInARow < YOUTUBE_STALL_THRESHOLD || isYoutubeSearchStalled()) {
        return
    }
    stalledUntil = Date.now() + YOUTUBE_STALL_COOLDOWN_MS
    warnLog({
        message:
            'Autoplay: YouTube search stopped answering, using SoundCloud for now',
        data: { stallsInARow, cooldownMs: YOUTUBE_STALL_COOLDOWN_MS },
    })
}

/** Test hook: forgets every recorded search. */
export function resetYoutubeSearchBreakerForTests(): void {
    stallsInARow = 0
    stalledUntil = 0
}
