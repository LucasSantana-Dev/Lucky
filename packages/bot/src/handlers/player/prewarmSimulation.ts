import {
    prewarmIdentityTotal,
    prewarmSimulationTotal,
    type PrewarmIdentity,
} from '../../utils/monitoring/prometheus'

export type { PrewarmIdentity }

export const PREWARM_LEAD_MS = 15_000
export const PREWARM_MAX_AGE_MS = 25_000
const FAST_WAIT_MS = 1_000

type PrewarmSimulation = {
    waitedMs: number
    ageMs: number
    delayMs?: number
    durationMs?: number
    headStableMs?: number
    identity: PrewarmIdentity
}

function isValidTiming(value: number | undefined): value is number {
    return value !== undefined && Number.isFinite(value) && value >= 0
}

export function recordPrewarmSimulation({
    waitedMs,
    ageMs,
    delayMs,
    durationMs,
    headStableMs,
    identity,
}: PrewarmSimulation): void {
    if (!isValidTiming(waitedMs)) return

    try {
        const observed = waitedMs <= FAST_WAIT_MS ? 'fast' : 'slow'
        prewarmIdentityTotal.labels(identity).inc()
        prewarmSimulationTotal.labels('observed', observed).inc()

        const availableGain =
            identity === 'matched' &&
            isValidTiming(ageMs) &&
            isValidTiming(delayMs) &&
            isValidTiming(durationMs) &&
            durationMs > PREWARM_LEAD_MS
                ? Math.min(delayMs, durationMs - PREWARM_LEAD_MS)
                : undefined

        for (const [scenario, fraction] of [
            ['half', 0.5],
            ['full', 1],
        ] as const) {
            const gain =
                availableGain === undefined
                    ? undefined
                    : availableGain * fraction
            if (
                gain === undefined ||
                !isValidTiming(headStableMs) ||
                gain > headStableMs ||
                ageMs + gain > PREWARM_MAX_AGE_MS
            ) {
                prewarmSimulationTotal
                    .labels(scenario, `unknown_${observed}`)
                    .inc()
            } else if (observed === 'fast') {
                prewarmSimulationTotal.labels(scenario, 'fast').inc()
            } else {
                const outcome =
                    waitedMs - gain <= FAST_WAIT_MS ? 'saved' : 'slow'
                prewarmSimulationTotal.labels(scenario, outcome).inc()
            }
        }
    } catch {
        // A monitoring failure must never interfere with the prewarmed stream.
    }
}
