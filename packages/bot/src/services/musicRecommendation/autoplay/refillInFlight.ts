/**
 * Which guilds have an autoplay refill running right now.
 *
 * Between two autoplay tracks the queue is empty (no current track, nothing
 * queued) while the refill searches. That can take up to the refill deadline
 * (REPLENISH_DEADLINE_MS) when the sources are slow, plus the 5 s retry after
 * a failed run. Readers that judge a queue by "is anything queued" must not
 * read that gap as a dead session: the orphan watchdog restored nothing into
 * it and cleared the snapshot, and the deploy handover moved it to the
 * standby with an empty snapshot, so the session ended for good (NININI,
 * 8/12 03:04 UTC).
 *
 * Kept apart from replenisher.ts so the watchdog and the handover can read it
 * without importing the whole recommendation stack.
 */

/** A failed run is followed by one retry 5 s later (trackEventHandlers). */
export const REFILL_RETRY_GRACE_MS = 10_000

const running = new Map<string, number>()
const lastFailedAt = new Map<string, number>()

export function markRefillStarted(guildId: string): void {
    running.set(guildId, (running.get(guildId) ?? 0) + 1)
}

export function markRefillSettled(
    guildId: string,
    succeeded: boolean,
    now: number = Date.now(),
): void {
    const left = (running.get(guildId) ?? 1) - 1
    if (left > 0) running.set(guildId, left)
    else running.delete(guildId)
    if (succeeded) lastFailedAt.delete(guildId)
    else lastFailedAt.set(guildId, now)
}

/**
 * True while a refill runs for the guild, or within the retry grace after
 * one failed: the queue is between autoplay tracks, not abandoned.
 */
export function isRefillPending(
    guildId: string,
    now: number = Date.now(),
): boolean {
    if ((running.get(guildId) ?? 0) > 0) return true
    const failedAt = lastFailedAt.get(guildId)
    if (failedAt === undefined) return false
    if (now - failedAt <= REFILL_RETRY_GRACE_MS) return true
    lastFailedAt.delete(guildId)
    return false
}

/** Test helper. */
export function resetRefillInFlight(): void {
    running.clear()
    lastFailedAt.clear()
}
