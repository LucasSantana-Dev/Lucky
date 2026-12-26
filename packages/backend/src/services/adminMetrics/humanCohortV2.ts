const DAY = 86_400_000

/** One opaque key per request, shared across playlist Tracks and retries. */
export type RequestEvidence = {
    key: string
    origin: 'human' | 'autoplay' | 'repeat' | 'unknown'
    requestedAt: number
    /** Linked playerStart in epoch milliseconds, null while queued or failed. */
    startedAt: number | null
}

type Outcome = boolean | null

/**
 * One external Guild, first installation only. Supply evidence from the same
 * installation and a continuous coverage interval in epoch milliseconds.
 * Cap coverage at the first gap. Legacy acquisition and Grafana v1 cannot
 * supply linked starts. Never backfill from command status or Track history.
 *
 * Count true over all non-null results per window. For conditional returns,
 * further restrict the denominator to activated Guilds in that mature window.
 */
export function humanCohortV2(
    installedAt: number,
    coveredFrom: number,
    coveredUntil: number,
    requests: readonly RequestEvidence[],
): [activated: Outcome, weekTwo: Outcome, weekFour: Outcome] {
    if (!(
        coveredFrom <= installedAt && coveredUntil >= installedAt + 7 * DAY
    )) {
        return [null, null, null]
    }
    const seen = new Set<string>()
    const weeks = new Set<number>()
    const starts = requests
        .filter(
            (r) =>
                r.origin === 'human' &&
                r.key.trim() &&
                r.requestedAt >= installedAt &&
                r.startedAt !== null &&
                r.startedAt >= r.requestedAt &&
                r.startedAt < coveredUntil,
        )
        .sort((a, b) => Number(a.startedAt) - Number(b.startedAt))

    const weekOf = (time: number) =>
        Math.floor((time - installedAt) / (7 * DAY))
    for (const { key, requestedAt, startedAt } of starts) {
        if (startedAt === null || seen.has(key)) continue
        seen.add(key)
        const week = weekOf(requestedAt)
        if (weekOf(startedAt) === week) weeks.add(week)
    }
    const activated = weeks.has(0)
    const returned = (week: number) =>
        coveredUntil >= installedAt + (week + 1) * 7 * DAY
            ? activated && weeks.has(week)
            : null
    return [activated, returned(1), returned(3)]
}
