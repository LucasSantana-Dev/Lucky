const DAY = 86_400_000

/** One opaque key per request, shared across playlist Tracks and retries. */
export type RequestEvidence = {
    key: string
    origin: 'human' | 'autoplay' | 'repeat' | 'unknown'
    requestedAt: number
    /** Linked playerStart in epoch milliseconds, null while queued or failed. */
    startedAt: number | null
}

/** One row per external Guild from membership history, even after departure.
 * Use the earliest JOIN and its first LEAVE, never the current membership.
 * Times are epoch milliseconds. No legacy command or Track history backfill.
 */
export type FirstInstallation = {
    firstInstalledAt: number
    firstLeftAt: number | null
    firstRejoinedAt: number | null
    /** Continuous evidence up to the first gap. Use null after purge or when unknown. */
    coverage: { from: number; until: number } | null
    requests: readonly RequestEvidence[]
}

type Outcome = { mature: boolean; success: boolean | null }

function qualifyingWeeks(
    requests: readonly RequestEvidence[],
    installedAt: number,
    until: number,
): Set<number> {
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
                r.startedAt < until,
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
    return weeks
}

/** Observation stops at the first LEAVE. Maturity still follows wall time. */
export function humanCohortV2(
    episode: FirstInstallation,
    asOf: number,
): [activated: Outcome, weekTwo: Outcome, weekFour: Outcome] {
    const {
        firstInstalledAt,
        firstLeftAt,
        firstRejoinedAt,
        coverage,
        requests,
    } = episode
    const leave = firstLeftAt ?? Infinity
    const weeks = qualifyingWeeks(
        requests,
        firstInstalledAt,
        Math.min(asOf, leave),
    )
    const outcome = (week: number): Outcome => {
        const end = firstInstalledAt + (week + 1) * 7 * DAY
        if (asOf < end) return { mature: false, success: null }
        const knownEpisode =
            leave >= firstInstalledAt &&
            (firstRejoinedAt === null || leave <= firstRejoinedAt)
        const covered =
            knownEpisode &&
            coverage !== null &&
            coverage.from <= firstInstalledAt &&
            coverage.until >= Math.min(end, leave)
        return {
            mature: true,
            success: covered ? weeks.has(0) && weeks.has(week) : null,
        }
    }
    return [outcome(0), outcome(1), outcome(3)]
}

/** Pure counts only. A gap in a mature installation suppresses the result
 * for that window. Never compute a rate from the surviving subset.
 */
export function summarizeHumanCohortV2(
    installations: readonly FirstInstallation[],
    asOf: number,
) {
    const rows = installations.map((episode) => humanCohortV2(episode, asOf))
    return ([0, 1, 2] as const).map((index) => {
        const eligible = rows.filter((row) => row[index].mature)
        const mature = eligible.length
        const unavailable = eligible.filter(
            (row) => row[index].success === null,
        ).length
        const complete = mature > 0 && unavailable === 0
        return {
            mature,
            unavailable,
            activated: complete
                ? eligible.filter((row) => row[0].success).length
                : null,
            successes: complete
                ? eligible.filter((row) => row[index].success).length
                : null,
        }
    })
}
