import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AdminCommandRow } from '@lucky/shared/constants'
import type { DataTableColumn } from './dataTableCore'
import type { AdminMetricKey } from './adminGlossary'
import CompactCount from './CompactCount'
import { useAdminFormat } from './useAdminFormat'

/** Columns of a command table (Commands page and server detail). */
export function useCommandColumns(): DataTableColumn<AdminCommandRow>[] {
    const { t } = useTranslation()
    const f = useAdminFormat()
    return useMemo<DataTableColumn<AdminCommandRow>[]>(() => {
        const h = (k: string) => t(`admin.glossary.metrics.${k}.label`)
        const num = (
            id: string,
            hint: AdminMetricKey,
            get: (r: AdminCommandRow) => number,
            priority: number,
        ): DataTableColumn<AdminCommandRow> => ({
            id,
            priority,
            width: 124,
            header: h(hint),
            hint,
            align: 'right',
            accessor: get,
            cell: (r) => <CompactCount value={get(r)} />,
        })
        return [
            {
                id: 'command',
                priority: 1,
                width: 130,
                header: h('command'),
                hint: 'command',
                accessor: (r) => r.command,
                truncate: true,
                cell: (r) => (
                    <span className='font-mono text-lucky-text-primary'>
                        /{r.command}
                    </span>
                ),
            },
            num('count', 'commands', (r) => r.count, 1),
            num('users', 'commandUsers', (r) => r.users, 2),
            num('servers', 'commandServers', (r) => r.servers, 3),
            {
                id: 'errors',
                priority: 1,
                width: 104,
                header: h('commandErrors'),
                hint: 'commandErrors',
                align: 'right',
                accessor: (r) => r.errors,
                cell: (r) => (
                    <span
                        className={r.errors > 0 ? 'text-lucky-error-text' : ''}
                    >
                        {f.number(r.errors)}
                    </span>
                ),
            },
            num('userErrors', 'userErrors', (r) => r.userErrors, 3),
            num('denied', 'denied', (r) => r.denied, 4),
            {
                id: 'errorRate',
                priority: 1,
                width: 100,
                header: h('commandErrorRate'),
                hint: 'commandErrorRate',
                align: 'right',
                accessor: (r) => r.errorRate,
                cell: (r) => (
                    <span
                        className={
                            r.errorRate >= 0.05
                                ? 'font-semibold text-lucky-error-text'
                                : ''
                        }
                    >
                        {f.rate(r.errorRate)}
                    </span>
                ),
            },
            {
                id: 'p50Ms',
                priority: 3,
                width: 120,
                header: h('commandP50Ms'),
                hint: 'commandP50Ms',
                align: 'right',
                accessor: (r) => r.p50Ms,
                cell: (r) => f.ms(r.p50Ms),
            },
            {
                id: 'p95Ms',
                priority: 2,
                width: 120,
                header: h('commandP95Ms'),
                hint: 'commandP95Ms',
                align: 'right',
                accessor: (r) => r.p95Ms,
                cell: (r) => f.ms(r.p95Ms),
            },
            {
                id: 'lastErrorClass',
                priority: 3,
                width: 170,
                header: h('lastErrorClass'),
                hint: 'lastErrorClass',
                accessor: (r) => r.lastErrorClass,
                truncate: true,
                cell: (r) =>
                    r.lastErrorClass ? (
                        <span className='font-mono text-xs'>
                            {r.lastErrorClass}
                        </span>
                    ) : (
                        ''
                    ),
            },
            {
                id: 'lastErrorAt',
                priority: 2,
                width: 110,
                header: h('lastErrorAt'),
                hint: 'lastErrorAt',
                accessor: (r) => r.lastErrorAt,
                cell: (r) => f.relative(r.lastErrorAt) ?? '',
            },
        ]
    }, [t, f])
}
