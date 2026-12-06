import type { AdminServerHealth } from '@lucky/shared/constants'

/**
 * Every number, column and chart in the admin panel has one plain-language
 * definition under admin.glossary.metrics.<key> (label, short, help). The
 * info hints and the glossary panel read the same keys, so they never
 * diverge. Definitions follow packages/shared/src/constants/adminMetrics.ts.
 */
export const ADMIN_METRIC_GROUPS = {
    servers: [
        'totalServers',
        'activeServers',
        'playingServers',
        'newServers',
        'leftServers',
        'server',
        'health',
        'members',
        'joinedAt',
        'joinSource',
        'lastPlay',
    ],
    music: [
        'plays',
        'requestedPlays',
        'requesters',
        'skipRate',
        'autoplayShare',
        'topTracks',
        'topRequesters',
    ],
    commands: [
        'commands',
        'command',
        'commandUsers',
        'commandServers',
        'commandErrors',
        'userErrors',
        'denied',
        'commandErrorRate',
        'commandP50Ms',
        'commandP95Ms',
        'lastErrorClass',
        'lastErrorAt',
        'errorClass',
    ],
    charts: [
        'chartPlays',
        'chartActive',
        'chartJoinsLeaves',
        'healthDistribution',
        'attention',
        'timeline',
        'settings',
    ],
    acquisition: [
        'clicks',
        'joins',
        'firstPlay',
        'returned',
        'conversion',
        'source',
        'leaveReasons',
        'sessionEndReasons',
    ],
    live: [
        'sessionsNow',
        'listenersNow',
        'sessionDuration',
        'sessionTracks',
        'sessionListeners',
    ],
    system: [
        'checks',
        'checkLatency',
        'version',
        'uptime',
        'snapshotAge',
        'errorSource',
        'toggles',
    ],
    filters: ['period', 'scope'],
} as const

export type AdminMetricGroup = keyof typeof ADMIN_METRIC_GROUPS
export type AdminMetricKey =
    (typeof ADMIN_METRIC_GROUPS)[AdminMetricGroup][number]

export const ADMIN_METRIC_KEYS: AdminMetricKey[] =
    Object.values(ADMIN_METRIC_GROUPS).flat()

/** Health states in the order they are drawn (best to worst, then left). */
export const ADMIN_HEALTH_STATES: AdminServerHealth[] = [
    'active',
    'testing',
    'new',
    'at_risk',
    'dormant',
    'inactive',
    'never_played',
    'left',
]
