import type { OpsLiveSession } from '@/types/operations'

export type Origin = 'all' | 'external' | 'internal'
export type StatusFilter = 'all' | OpsLiveSession['status']
export type SessionSort = 'listeners' | 'duration' | 'tracks'

const SORT_VALUE: Record<SessionSort, (s: OpsLiveSession) => number> = {
    listeners: (s) => s.listeners,
    duration: (s) => s.minutesActive,
    tracks: (s) => s.tracks,
}

/** Filters live sessions by origin and status, sorted high to low. */
export function filterSessions(
    sessions: OpsLiveSession[],
    origin: Origin,
    status: StatusFilter,
    sort: SessionSort,
): OpsLiveSession[] {
    return sessions
        .filter(
            (s) =>
                origin === 'all' ||
                (origin === 'external' ? s.external : !s.external),
        )
        .filter((s) => status === 'all' || s.status === status)
        .sort((a, b) => SORT_VALUE[sort](b) - SORT_VALUE[sort](a))
}
