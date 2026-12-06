import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AdminCommandRow } from '@lucky/shared/constants'
import type { DataTableColumn } from './dataTableCore'
import type { AdminMetricKey } from './adminGlossary'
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
        ): DataTableColumn<AdminCommandRow> => ({
            id,
            header: h(hint),
            hint,
            align: 'right',
            accessor: get,
            cell: (r) => f.number(get(r)),
        })
        return [
            {
                id: 'command',
                header: h('command'),
                hint: 'command',
                accessor: (r) => r.command,
                cell: (r) => (
                    <span className='font-mono text-lucky-text-primary'>
                        /{r.command}
                    </span>
                ),
            },
            num('count', 'commands', (r) => r.count),
            num('users', 'commandUsers', (r) => r.users),
            num('servers', 'commandServers', (r) => r.servers),
            {
                id: 'errors',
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
            num('userErrors', 'userErrors', (r) => r.userErrors),
            num('denied', 'denied', (r) => r.denied),
            {
                id: 'errorRate',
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
                header: h('commandP50Ms'),
                hint: 'commandP50Ms',
                align: 'right',
                accessor: (r) => r.p50Ms,
                cell: (r) => f.ms(r.p50Ms),
            },
            {
                id: 'p95Ms',
                header: h('commandP95Ms'),
                hint: 'commandP95Ms',
                align: 'right',
                accessor: (r) => r.p95Ms,
                cell: (r) => f.ms(r.p95Ms),
            },
            {
                id: 'lastErrorClass',
                header: h('lastErrorClass'),
                hint: 'lastErrorClass',
                accessor: (r) => r.lastErrorClass,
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
                header: h('lastErrorAt'),
                hint: 'lastErrorAt',
                accessor: (r) => r.lastErrorAt,
                cell: (r) => f.relative(r.lastErrorAt) ?? '',
            },
        ]
    }, [t, f])
}
