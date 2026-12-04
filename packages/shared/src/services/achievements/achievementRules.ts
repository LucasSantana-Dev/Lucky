/**
 * Pure rules behind the profile achievements. No database here: the service
 * reads the rows and these functions decide, so every rule is testable with
 * plain arrays.
 */

const DAY_MS = 24 * 60 * 60 * 1000

/** Days in a row with at least one request that earn the streak badge. */
export const STREAK_GOAL = 7
/** Other members who must request an artist after the discoverer did. */
export const DISCOVERER_FOLLOWERS = 2
/** Weeks as the #1 DJ of a server for the DJ badge. */
export const DJ_WEEKS_GOAL = 3
/** Liked songs for the collector badge. */
export const COLLECTOR_GOAL = 25
/**
 * Track history only keeps 30 days, so an artist whose first request in the
 * window is near its start may have been requested before by someone else.
 * Only first requests at least this far into the window count.
 */
export const DISCOVERER_WINDOW_MARGIN_MS = 7 * DAY_MS

function utcDay(date: Date): number {
    return Math.floor(date.getTime() / DAY_MS)
}

/** Longest run of consecutive UTC days with at least one date in it. */
export function longestDailyStreak(dates: Date[]): number {
    const days = [...new Set(dates.map(utcDay))].sort((a, b) => a - b)
    let best = 0
    let run = 0
    let previous: number | undefined
    for (const day of days) {
        run = previous !== undefined && day === previous + 1 ? run + 1 : 1
        best = Math.max(best, run)
        previous = day
    }
    return best
}

export type RequestRow = {
    guildId: string
    playedBy: string
    playedAt: Date
    /** Normalized artist key (primaryArtistKey). */
    artistKey: string
    artistName: string
}

export type Discovery = {
    guildId: string
    userId: string
    artistName: string
    /** Distinct other members who requested the artist afterwards. */
    followers: number
}

/**
 * Who brought an artist to a server: the first member to request it (inside
 * the history window, past the margin) when at least `DISCOVERER_FOLLOWERS`
 * other members requested it later. One discovery per server and artist, the
 * one with the most followers first.
 */
export function findDiscoveries(
    rows: RequestRow[],
    windowStart: Date,
): Discovery[] {
    const earliest = windowStart.getTime() + DISCOVERER_WINDOW_MARGIN_MS
    const groups = new Map<string, RequestRow[]>()
    for (const row of rows) {
        if (!row.artistKey) continue
        const id = `${row.guildId}\u0000${row.artistKey}`
        const group = groups.get(id)
        if (group) group.push(row)
        else groups.set(id, [row])
    }
    const found: Discovery[] = []
    for (const group of groups.values()) {
        group.sort(
            (a, b) =>
                a.playedAt.getTime() - b.playedAt.getTime() ||
                a.playedBy.localeCompare(b.playedBy),
        )
        const first = group[0]
        if (first.playedAt.getTime() < earliest) continue
        const followers = new Set(
            group
                .filter((row) => row.playedBy !== first.playedBy)
                .map((row) => row.playedBy),
        )
        if (followers.size < DISCOVERER_FOLLOWERS) continue
        found.push({
            guildId: first.guildId,
            userId: first.playedBy,
            artistName: first.artistName,
            followers: followers.size,
        })
    }
    return found.sort((a, b) => b.followers - a.followers)
}
