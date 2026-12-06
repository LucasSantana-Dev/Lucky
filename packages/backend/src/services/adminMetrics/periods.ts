import { TRACK_HISTORY_RETENTION_DAYS } from '@lucky/shared/services/database/DatabaseService'
import type {
    AdminPeriod,
    AdminSeriesPoint,
    AdminWindow,
    AdminScope,
} from '@lucky/shared/constants'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

const PERIOD_MS: Record<AdminPeriod, number> = {
    '24h': DAY_MS,
    '7d': 7 * DAY_MS,
    '14d': 14 * DAY_MS,
    '30d': 30 * DAY_MS,
}

export type TimeWindow = {
    from: Date
    to: Date
    previousFrom: Date
    previousTo: Date
}

// track_history is trimmed on a schedule (docs/DATA_RETENTION.md).
export const TRACK_HISTORY_RETENTION_MS = TRACK_HISTORY_RETENTION_DAYS * DAY_MS

/** True when the previous window reaches back past track_history's retention. */
export function previousBeyondPlayRetention(
    window: TimeWindow,
    now: Date,
): boolean {
    return (
        now.getTime() - window.previousFrom.getTime() >
        TRACK_HISTORY_RETENTION_MS
    )
}

/** Rolling window ending now, plus the same-length window right before it. */
export function resolveWindow(period: AdminPeriod, now: Date): TimeWindow {
    const length = PERIOD_MS[period]
    const to = now
    const from = new Date(to.getTime() - length)
    return {
        from,
        to,
        previousFrom: new Date(from.getTime() - length),
        previousTo: from,
    }
}

export function windowHeader(
    period: AdminPeriod,
    scope: AdminScope,
    window: TimeWindow,
    now: Date,
): AdminWindow {
    return {
        period,
        scope,
        from: window.from.toISOString(),
        to: window.to.toISOString(),
        generatedAt: now.toISOString(),
    }
}

export type BucketUnit = 'hour' | 'day'

export function bucketUnit(period: AdminPeriod): BucketUnit {
    return period === '24h' ? 'hour' : 'day'
}

export function floorToBucket(date: Date, unit: BucketUnit): Date {
    const size = unit === 'hour' ? HOUR_MS : DAY_MS
    return new Date(Math.floor(date.getTime() / size) * size)
}

/** Every bucket start from the one holding `from` up to, not including, `to`. */
export function bucketStarts(from: Date, to: Date, unit: BucketUnit): Date[] {
    const size = unit === 'hour' ? HOUR_MS : DAY_MS
    const starts: Date[] = []
    for (
        let t = floorToBucket(from, unit).getTime();
        t < to.getTime();
        t += size
    ) {
        starts.push(new Date(t))
    }
    return starts
}

export type SeriesValues = Partial<Omit<AdminSeriesPoint, 'at'>>

/** Zero-fills the buckets so a quiet hour or day still draws a point. */
export function fillSeries(
    starts: Date[],
    values: Map<string, SeriesValues>,
): AdminSeriesPoint[] {
    return starts.map((start) => {
        const at = start.toISOString()
        const v = values.get(at) ?? {}
        return {
            at,
            plays: v.plays ?? 0,
            activeServers: v.activeServers ?? 0,
            playingServers: v.playingServers ?? 0,
            joins: v.joins ?? 0,
            leaves: v.leaves ?? 0,
            commands: v.commands ?? 0,
            commandErrors: v.commandErrors ?? 0,
        }
    })
}

/** Merges per-source partial values keyed by bucket start (ISO). */
export function mergeSeriesValues(
    ...sources: Array<Map<string, SeriesValues>>
): Map<string, SeriesValues> {
    const merged = new Map<string, SeriesValues>()
    for (const source of sources) {
        for (const [key, value] of source) {
            merged.set(key, { ...merged.get(key), ...value })
        }
    }
    return merged
}

/** Counts events per bucket, for sources that are filtered in JS. */
export function countByBucket(
    dates: Date[],
    unit: BucketUnit,
): Map<string, number> {
    const counts = new Map<string, number>()
    for (const date of dates) {
        const key = floorToBucket(date, unit).toISOString()
        counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
}
