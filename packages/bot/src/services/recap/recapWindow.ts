// The weekly boundary math lives in shared so the dashboard shows the same
// "next recap" the scheduler uses.
import {
    latestRecapBoundary,
    nextRecapBoundary,
    recapWindow,
    RECAP_HOUR_UTC,
    RECAP_WEEKDAY_UTC,
    RECAP_WEEK_MS as WEEK_MS,
} from '@lucky/shared/services/recapTiming'

export {
    latestRecapBoundary,
    nextRecapBoundary,
    recapWindow,
    RECAP_HOUR_UTC,
    RECAP_WEEKDAY_UTC,
}

/** How far back the comeback card looks, and its minimum spacing per guild. */
export const COMEBACK_WEEKS = 4

/**
 * The four weeks ending at `boundary`. A guild with a quiet week is reminded
 * of what it played in this window (track history keeps 30 days).
 */
export function comebackWindow(boundary: Date): { from: Date; to: Date } {
    return {
        from: new Date(boundary.getTime() - COMEBACK_WEEKS * WEEK_MS),
        to: boundary,
    }
}

/**
 * The yearly retrospective goes out on the first Sunday boundary from
 * December 13 (UTC month 11): mid-December leaves more weeks of data and
 * is still recap season (Luk's call, 2026-11-29).
 */
export const YEAR_RECAP_MONTH_UTC = 11
export const YEAR_RECAP_FIRST_DAY_UTC = 13

/**
 * The year whose retrospective is due at `boundary`, or null. Every Sunday
 * boundary from December 13 qualifies, so a guild missed on the first one (bot
 * down, transient failure) still gets it later in the month; the store's
 * claim keeps it to one post per year.
 */
export function yearRecapDue(boundary: Date): number | null {
    return boundary.getUTCMonth() === YEAR_RECAP_MONTH_UTC &&
        boundary.getUTCDate() >= YEAR_RECAP_FIRST_DAY_UTC
        ? boundary.getUTCFullYear()
        : null
}

/**
 * The same stretch one week earlier: what a recap over `[from, to)` is
 * compared with. A preview of a week still in progress is then compared with
 * the same days of last week, not with a whole one.
 */
export function previousWindow(window: { from: Date; to: Date }): {
    from: Date
    to: Date
} {
    return {
        from: new Date(window.from.getTime() - WEEK_MS),
        to: new Date(window.to.getTime() - WEEK_MS),
    }
}
