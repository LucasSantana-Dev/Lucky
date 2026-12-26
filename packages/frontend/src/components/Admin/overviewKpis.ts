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
            { metric: 'activeServers', format: 'number', polarity: 'none' },
            { metric: 'playingServers', format: 'number', polarity: 'none' },
            { metric: 'newServers', format: 'number', polarity: 'none' },
            { metric: 'leftServers', format: 'number', polarity: 'down' },
            { metric: 'totalServers', format: 'number', polarity: 'none' },
        ],
    },
    {
        group: 'music',
        items: [
            { metric: 'plays', format: 'number', polarity: 'none' },
            { metric: 'requestedPlays', format: 'number', polarity: 'none' },
            { metric: 'requesters', format: 'number', polarity: 'none' },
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
            { metric: 'commands', format: 'number', polarity: 'none' },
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
