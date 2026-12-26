import type { AdminOverview } from '@lucky/shared/constants'
import type { AdminMetricKey } from './adminGlossary'

type Kpis = AdminOverview['kpis']
export type KpiFormat = 'number' | 'rate' | 'ms'

/** The overview numbers, grouped the way a person reads them. */
export const OVERVIEW_KPIS: Array<{
    group: 'servers' | 'music' | 'commands'
    items: Array<{
        metric: Extract<keyof Kpis, AdminMetricKey>
        sample?: 'plays' | 'commands'
        format: KpiFormat
        polarity: 'up' | 'down' | 'none'
    }>
}> = [
    {
        group: 'servers',
        items: [
            { metric: 'activeServers', format: 'number', polarity: 'up' },
            { metric: 'playingServers', format: 'number', polarity: 'up' },
            { metric: 'newServers', format: 'number', polarity: 'up' },
            { metric: 'leftServers', format: 'number', polarity: 'down' },
            { metric: 'totalServers', format: 'number', polarity: 'up' },
        ],
    },
    {
        group: 'music',
        items: [
            { metric: 'plays', format: 'number', polarity: 'up' },
            { metric: 'requestedPlays', format: 'number', polarity: 'up' },
            { metric: 'requesters', format: 'number', polarity: 'up' },
            {
                metric: 'skipRate',
                sample: 'plays',
                format: 'rate',
                polarity: 'down',
            },
            {
                metric: 'autoplayShare',
                sample: 'plays',
                format: 'rate',
                polarity: 'none',
            },
        ],
    },
    {
        group: 'commands',
        items: [
            { metric: 'commands', format: 'number', polarity: 'up' },
            {
                metric: 'commandErrorRate',
                sample: 'commands',
                format: 'rate',
                polarity: 'down',
            },
            {
                metric: 'commandP95Ms',
                sample: 'commands',
                format: 'ms',
                polarity: 'down',
            },
        ],
    },
]
