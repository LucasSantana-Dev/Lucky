import { debugLog } from '@lucky/shared/utils'
import { redisClient } from '@lucky/shared/services'
import {
    OPS_LIVE_SESSIONS_KEY,
    OPS_LIVE_SESSIONS_TTL_SECONDS,
    PUBLIC_LIVE_HISTORY_KEY,
    PUBLIC_LIVE_HISTORY_MAX,
    PUBLIC_LIVE_HISTORY_TTL_SECONDS,
    PUBLIC_LIVE_SAMPLE_EVERY_TICKS,
    type OpsLiveSessionsSnapshot,
    type PublicLiveSample,
} from '@lucky/shared/constants'
import {
    buildActiveSessionsReport,
    getInternalGuildIds,
    type ActiveSessionsSources,
} from './activeSessions'
import { logListenerReach, recordListenerReach } from './listenerReach'

// Kept apart from activeSessions.ts so the player handlers that feed the
// tally do not pull the Redis client in.
// The same reading for the admin panel's Operations section, overwritten in
// Redis every minute with a short TTL: a view of now, never a history.

const PUBLISH_INTERVAL_MS = 60 * 1000
// The listener reach counts go to the logs every 10th tick (listenerReach.ts).
const REACH_LOG_EVERY_TICKS = 10
let publishTimer: ReturnType<typeof setInterval> | null = null

export function buildLiveSessionsSnapshot(
    sources: ActiveSessionsSources,
    now = Date.now(),
): OpsLiveSessionsSnapshot {
    const {
        lines,
        summary: _summary,
        externalGuildNames: _names,
        ...totals
    } = buildActiveSessionsReport(sources, getInternalGuildIds(), now)
    return {
        generatedAt: new Date(now).toISOString(),
        ...totals,
        sessions: lines,
    }
}

/** Counts only, for the public /stats page: no name, id or title. */
export function toPublicLiveSample(
    snapshot: OpsLiveSessionsSnapshot,
): PublicLiveSample {
    return {
        t: snapshot.generatedAt,
        sessions: snapshot.activeSessions,
        listeners: snapshot.listeners,
    }
}

/** Newest first, trimmed to 24 h (PUBLIC_LIVE_HISTORY_MAX samples). */
export async function recordPublicLiveSample(
    sample: PublicLiveSample,
): Promise<void> {
    await redisClient.lpush(PUBLIC_LIVE_HISTORY_KEY, JSON.stringify(sample))
    await redisClient.ltrim(
        PUBLIC_LIVE_HISTORY_KEY,
        0,
        PUBLIC_LIVE_HISTORY_MAX - 1,
    )
    await redisClient.expire(
        PUBLIC_LIVE_HISTORY_KEY,
        PUBLIC_LIVE_HISTORY_TTL_SECONDS,
    )
}

export async function publishLiveSessionsSnapshot(
    sources: ActiveSessionsSources,
    withPublicSample = false,
): Promise<void> {
    try {
        const snapshot = buildLiveSessionsSnapshot(sources)
        await redisClient.set(
            OPS_LIVE_SESSIONS_KEY,
            JSON.stringify(snapshot),
            OPS_LIVE_SESSIONS_TTL_SECONDS,
        )
        if (withPublicSample) {
            await recordPublicLiveSample(toPublicLiveSample(snapshot))
        }
    } catch (error) {
        // Redis down is already reported elsewhere; the panel shows the
        // reading as unavailable once the key expires.
        debugLog({
            message: 'Live sessions snapshot publish failed',
            data: {
                error: error instanceof Error ? error.message : String(error),
            },
        })
    }
}

export function startLiveSessionsPublisher(
    sources: ActiveSessionsSources,
    intervalMs = PUBLISH_INTERVAL_MS,
): void {
    if (publishTimer) return
    let ticks = 0
    const tick = () => {
        void publishLiveSessionsSnapshot(
            sources,
            ticks % PUBLIC_LIVE_SAMPLE_EVERY_TICKS === 0,
        )
        ticks += 1
        void recordListenerReach(sources).then(() => {
            if (ticks % REACH_LOG_EVERY_TICKS === 0) void logListenerReach()
        })
    }
    tick()
    publishTimer = setInterval(tick, intervalMs)
    publishTimer.unref?.()
}

export function stopLiveSessionsPublisher(): void {
    if (publishTimer) clearInterval(publishTimer)
    publishTimer = null
}
