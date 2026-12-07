import type { AdminServerHealth } from '@lucky/shared/constants'

const DAY_MS = 86_400_000

export type HealthInput = {
    now: Date
    joinedAt: Date | null
    leftAt: Date | null
    lastPlayAt: Date | null
    /** Distinct days with a play in the last 30 days. */
    playDays30: number
}

/**
 * Same states as the Grafana panel "Adoção por servidor", relative to now
 * (not to the chosen window). Boundaries are exclusive on the older side:
 * a last play exactly 7 days ago is at_risk, exactly 14 dormant, exactly 30
 * inactive.
 */
export function classifyHealth(input: HealthInput): AdminServerHealth {
    const { now, joinedAt, leftAt, lastPlayAt, playDays30 } = input
    if (leftAt) return 'left'
    if (!lastPlayAt) {
        // track_history is trimmed to 30 days, so "no play on record" only
        // proves "never played" for a guild younger than that. An older one
        // may have played before the cut: Grafana calls it inativo, and so
        // do we.
        const joinedAgeMs =
            joinedAt === null ? Infinity : now.getTime() - joinedAt.getTime()
        if (joinedAgeMs < 7 * DAY_MS) return 'new'
        return joinedAgeMs < 30 * DAY_MS ? 'never_played' : 'inactive'
    }
    const ageDays = (now.getTime() - lastPlayAt.getTime()) / DAY_MS
    if (ageDays < 7) return playDays30 >= 3 ? 'active' : 'testing'
    if (ageDays < 14) return 'at_risk'
    if (ageDays < 30) return 'dormant'
    return 'inactive'
}

export const EMPTY_HEALTH_COUNTS: Record<AdminServerHealth, number> = {
    new: 0,
    testing: 0,
    active: 0,
    at_risk: 0,
    dormant: 0,
    inactive: 0,
    never_played: 0,
    left: 0,
}
