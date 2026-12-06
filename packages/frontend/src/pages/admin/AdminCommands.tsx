import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AdminCommandsResponse } from '@lucky/shared/constants'
import {
    AdminError,
    AdminLoading,
    AdminPageHeader,
    AdminPanel,
    AdminToolbar,
} from '@/components/Admin/AdminChrome'
import DataTable, {
    type DataTableColumn,
    type DataTableState,
} from '@/components/Admin/DataTable'
import { useCommandColumns } from '@/components/Admin/commandColumns'
import { useAdminFormat } from '@/components/Admin/useAdminFormat'
import { useAdminFilters } from '@/hooks/useAdminFilters'
import { useAdminCommands } from '@/hooks/useAdminMetrics'

type ErrorClassRow = AdminCommandsResponse['errorClasses'][number]

function CommandsContent({ data }: { data: AdminCommandsResponse }) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const { params, update } = useAdminFilters()
    const columns = useCommandColumns()
    const onlyErrors = params.get('errors') === '1'
    const dir = params.get('dir')
    const state: DataTableState = {
        sort: params.get('sort') ?? 'count',
        dir: dir === 'asc' ? 'asc' : 'desc',
        search: params.get('q') ?? '',
        page: Math.max(1, Number(params.get('page')) || 1),
    }
    const rows = useMemo(
        () =>
            onlyErrors
                ? data.commands.filter((c) => c.errors > 0)
                : data.commands,
        [data.commands, onlyErrors],
    )
    const errorColumns = useMemo<DataTableColumn<ErrorClassRow>[]>(
        () => [
            {
                id: 'errorClass',
                header: t('admin.glossary.metrics.errorClass.label'),
                hint: 'errorClass',
                accessor: (r) => r.errorClass,
                cell: (r) => (
                    <span className='font-mono text-xs text-lucky-text-primary'>
                        {r.errorClass}
                    </span>
                ),
            },
            {
                id: 'command',
                header: t('admin.glossary.metrics.command.label'),
                hint: 'command',
                accessor: (r) => r.command,
                cell: (r) => <span className='font-mono'>/{r.command}</span>,
            },
            {
                id: 'count',
                header: t('admin.glossary.metrics.commandErrors.label'),
                hint: 'commandErrors',
                align: 'right',
                accessor: (r) => r.count,
                cell: (r) => f.number(r.count),
            },
        ],
        [t, f],
    )

    return (
        <div className='space-y-5'>
            <DataTable
                label={t('admin.commands.title')}
                rows={rows}
                total={data.commands.length}
                columns={columns}
                getRowId={(r) => r.command}
                searchText={(r) => `${r.command} ${r.lastErrorClass ?? ''}`}
                searchPlaceholder={t('admin.commands.search')}
                emptyText={t('admin.commands.empty')}
                csvFilename={`lucky-commands-${data.period}.csv`}
                state={state}
                onStateChange={(next) =>
                    update({
                        sort: next.sort === 'count' ? null : next.sort,
                        dir: next.dir === 'desc' ? null : next.dir,
                        q: next.search || null,
                        page: next.page > 1 ? String(next.page) : null,
                    })
                }
                toolbar={
                    <label className='flex items-center gap-2 text-xs text-lucky-text-secondary'>
                        <input
                            type='checkbox'
                            checked={onlyErrors}
                            onChange={(e) =>
                                update({
                                    errors: e.target.checked ? '1' : null,
                                    page: null,
                                })
                            }
                            className='lucky-focus-visible h-4 w-4 accent-lucky-brand'
                        />
                        {t('admin.commands.onlyErrors')}
                    </label>
                }
            />
            <AdminPanel
                title={t('admin.commands.errorClassesTitle')}
                metric='errorClass'
            >
                <DataTable
                    label={t('admin.commands.errorClassesTitle')}
                    rows={data.errorClasses}
                    columns={errorColumns}
                    getRowId={(r) => `${r.errorClass}-${r.command}`}
                    defaultSort={{ id: 'count', dir: 'desc' }}
                    emptyText={t('admin.commands.noErrorClasses')}
                />
            </AdminPanel>
        </div>
    )
}

export default function AdminCommandsPage() {
    const { t } = useTranslation()
    const query = useAdminCommands()
    return (
        <section aria-labelledby='admin-commands-heading' className='space-y-4'>
            <AdminPageHeader
                id='admin-commands-heading'
                title={t('admin.commands.title')}
                subtitle={t('admin.commands.subtitle')}
            />
            <AdminToolbar
                updatedAt={query.data?.generatedAt ?? query.dataUpdatedAt}
                onRefresh={() => void query.refetch()}
                refreshing={query.isFetching}
            />
            {query.isLoading ? (
                <AdminLoading rows={2} />
            ) : query.isError || !query.data ? (
                <AdminError onRetry={() => void query.refetch()} />
            ) : (
                <CommandsContent data={query.data} />
            )}
        </section>
    )
}
