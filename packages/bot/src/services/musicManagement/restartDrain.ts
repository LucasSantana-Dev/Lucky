import { infoLog } from '@lucky/shared/utils'

/**
 * Restart at a track boundary (deploy drain, 2026-11-29).
 *
 * A deploy that finds people listening used to wait for every room to empty
 * (up to 4h). Instead, the deploy watcher sends SIGUSR2: from then on, each
 * session is paused the moment its next track starts, so it is held at the
 * start of a song. A held session no longer counts as listening in
 * `lucky_bot_active_listener_sessions`, and once that gauge reads 0 the
 * watcher recreates the bot. The new bot restores the snapshot and plays the
 * held song from its start, so listeners hear one short pause between two
 * songs instead of a cut in the middle of one.
 *
 * Bounds:
 * - HOLD_GRACE_MS after the request, every session counts as ready, so a
 *   long track elsewhere cannot keep a held room silent. The rest are cut
 *   mid-track and resume at their position, as a plain restart does.
 * - RELEASE_MS after the request, if the bot is still running (the watcher
 *   died or gave up), the held sessions are resumed and the request cleared,
 *   so nobody is left paused for good.
 */
export const HOLD_GRACE_MS = 4 * 60_000
export const RELEASE_MS = 10 * 60_000

type Resumable = { node: { resume(): boolean } }

let requestedAt: number | null = null
const held = new Map<string, Resumable>()
let releaseTimer: ReturnType<typeof setTimeout> | null = null
const releaseListeners = new Set<() => void>()

/**
 * Runs `listener` when a request ends without a restart (RELEASE_MS passed
 * and the held sessions were resumed). Returns an unsubscribe function.
 */
export function onRestartReleased(listener: () => void): () => void {
    releaseListeners.add(listener)
    return () => releaseListeners.delete(listener)
}

/** Returns true when this call made the request, false when one was pending. */
export function requestRestartAtBoundary(now = Date.now()): boolean {
    if (requestedAt !== null) return false
    requestedAt = now
    infoLog({
        message:
            'Restart drain: requested, holding each session at its next track',
    })
    releaseTimer = setTimeout(releaseHeldSessions, RELEASE_MS)
    releaseTimer.unref?.()
    return true
}

export function isRestartRequested(): boolean {
    return requestedAt !== null
}

/** True once the grace period has passed: every session counts as ready. */
export function isHoldGraceOver(now = Date.now()): boolean {
    return requestedAt !== null && now - requestedAt >= HOLD_GRACE_MS
}

export function isHeldForRestart(guildId: string): boolean {
    return held.has(guildId)
}

/**
 * Called when a track starts. Pauses the queue and records it as held when a
 * restart is pending. Returns whether it held the session.
 */
export function holdAtTrackStart(
    guildId: string,
    queue: Resumable & { node: { pause(): boolean } },
): boolean {
    if (requestedAt === null || held.has(guildId)) return false
    queue.node.pause()
    held.set(guildId, queue)
    infoLog({
        message: 'Restart drain: session held at a track boundary',
        data: { guildId },
    })
    return true
}

export function releaseHeldSessions(): void {
    if (releaseTimer) clearTimeout(releaseTimer)
    releaseTimer = null
    const count = held.size
    for (const queue of held.values()) {
        try {
            queue.node.resume()
        } catch {
            // A destroyed queue has nothing to resume.
        }
    }
    held.clear()
    if (requestedAt !== null && count > 0) {
        infoLog({
            message: 'Restart drain: no restart came, resumed held sessions',
            data: { count },
        })
    }
    const wasRequested = requestedAt !== null
    requestedAt = null
    if (!wasRequested) return
    for (const listener of releaseListeners) {
        try {
            listener()
        } catch {
            // A listener failing must not keep the others from running.
        }
    }
}

/** Test seam. */
export function resetRestartDrainForTests(): void {
    if (releaseTimer) clearTimeout(releaseTimer)
    releaseTimer = null
    held.clear()
    requestedAt = null
}
