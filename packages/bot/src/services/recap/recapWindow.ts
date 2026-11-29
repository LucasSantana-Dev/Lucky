// Weekly recap timing (#2678, decisions/2026-10-07-lucky-render-rust-sidecar.md):
// one post per opted-in guild for the 7 days ending Sunday 18:00 UTC.
export const RECAP_WEEKDAY_UTC = 0 // Sunday
export const RECAP_HOUR_UTC = 18
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** The most recent Sunday 18:00 UTC at or before `now`. */
export function latestRecapBoundary(now: Date): Date {
    const boundary = new Date(
        Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate(),
            RECAP_HOUR_UTC,
        ),
    )
    const daysSinceSunday = (boundary.getUTCDay() - RECAP_WEEKDAY_UTC + 7) % 7
    boundary.setUTCDate(boundary.getUTCDate() - daysSinceSunday)
    if (boundary > now) boundary.setUTCDate(boundary.getUTCDate() - 7)
    return boundary
}

/** The recap window that ends at `boundary`: `[boundary - 7 days, boundary)`. */
export function recapWindow(boundary: Date): { from: Date; to: Date } {
    return { from: new Date(boundary.getTime() - WEEK_MS), to: boundary }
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

/** The Sunday 18:00 UTC after `now`: when the week in progress closes. */
export function nextRecapBoundary(now: Date): Date {
    return new Date(latestRecapBoundary(now).getTime() + WEEK_MS)
}
