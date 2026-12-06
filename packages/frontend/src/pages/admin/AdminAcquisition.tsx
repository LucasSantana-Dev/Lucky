import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AdminAcquisition } from '@lucky/shared/constants'
import {
    AdminEmpty,
    AdminError,
    AdminLoading,
    AdminPageHeader,
    AdminPanel,
    AdminToolbar,
} from '@/components/Admin/AdminChrome'
import { Funnel, HorizontalBars } from '@/components/Admin/charts'
import DataTable, { type DataTableColumn } from '@/components/Admin/DataTable'
import { useAdminFormat } from '@/components/Admin/useAdminFormat'
import { useAdminAcquisition } from '@/hooks/useAdminMetrics'

type SourceRow = AdminAcquisition['sources'][number]

function AcquisitionContent({ data }: { data: AdminAcquisition }) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const h = (k: string) => t(`admin.glossary.metrics.${k}.label`)
    const sourceColumns = useMemo<DataTableColumn<SourceRow>[]>(() => {
        const rate = (a: number, b: number) => (b > 0 ? a / b : null)
        return [
            {
                id: 'source',
                header: t('admin.glossary.metrics.source.label'),
                hint: 'source',
                accessor: (r) => r.source,
                cell: (r) => (
                    <span className='font-mono text-xs text-lucky-text-primary'>
                        {r.source}
                    </span>
                ),
            },
            {
                id: 'clicks',
                header: t('admin.glossary.metrics.clicks.label'),
                hint: 'clicks',
                align: 'right',
                accessor: (r) => r.clicks,
                cell: (r) => f.number(r.clicks),
            },
            {
                id: 'joins',
                header: t('admin.glossary.metrics.joins.label'),
                hint: 'joins',
                align: 'right',
                accessor: (r) => r.joins,
                cell: (r) => f.number(r.joins),
            },
            {
                id: 'firstPlay',
                header: t('admin.glossary.metrics.firstPlay.label'),
                hint: 'firstPlay',
                align: 'right',
                accessor: (r) => r.firstPlay,
                cell: (r) => f.number(r.firstPlay),
            },
            {
                id: 'conversion',
                header: t('admin.glossary.metrics.conversion.label'),
                hint: 'conversion',
                align: 'right',
                accessor: (r) => rate(r.firstPlay, r.joins),
                cell: (r) => {
                    const v = rate(r.firstPlay, r.joins)
                    return v === null ? '' : f.rate(v)
                },
            },
        ]
    }, [t, f])

    const steps = (['clicks', 'joins', 'firstPlay', 'returned'] as const).map(
        (key) => ({ key, label: h(key), value: data.funnel[key] }),
    )
    const reasons = (items: Array<{ reason: string; count: number }>) =>
        [...items]
            .sort((a, b) => b.count - a.count)
            .map((r) => ({
                label: t(`admin.acquisition.reasons.${r.reason}`, {
                    defaultValue: r.reason,
                }),
                value: r.count,
            }))

    return (
        <div className='space-y-5'>
            <AdminPanel
                title={t('admin.acquisition.funnelTitle')}
                metric='conversion'
            >
                <Funnel steps={steps} />
            </AdminPanel>
            <AdminPanel
                title={t('admin.glossary.metrics.source.label')}
                metric='source'
            >
                <DataTable
                    label={t('admin.glossary.metrics.source.label')}
                    rows={data.sources}
                    columns={sourceColumns}
                    getRowId={(r) => r.source}
                    defaultSort={{ id: 'joins', dir: 'desc' }}
                    emptyText={t('admin.acquisition.noSources')}
                    csvFilename={`lucky-sources-${data.period}.csv`}
                />
            </AdminPanel>
            <div className='grid gap-4 lg:grid-cols-2'>
                <AdminPanel title={h('leaveReasons')} metric='leaveReasons'>
                    {data.leaveReasons.length === 0 ? (
                        <AdminEmpty>
                            {t('admin.acquisition.noLeaves')}
                        </AdminEmpty>
                    ) : (
                        <HorizontalBars
                            items={reasons(data.leaveReasons)}
                            barClass='bg-lucky-error'
                        />
                    )}
                </AdminPanel>
                <AdminPanel
                    title={h('sessionEndReasons')}
                    metric='sessionEndReasons'
                >
                    {data.sessionEndReasons.length === 0 ? (
                        <AdminEmpty>
                            {t('admin.acquisition.noSessions')}
                        </AdminEmpty>
                    ) : (
                        <HorizontalBars
                            items={reasons(data.sessionEndReasons)}
                        />
                    )}
                </AdminPanel>
            </div>
        </div>
    )
}

export default function AdminAcquisitionPage() {
    const { t } = useTranslation()
    const query = useAdminAcquisition()
    return (
        <section
            aria-labelledby='admin-acquisition-heading'
            className='space-y-4'
        >
            <AdminPageHeader
                id='admin-acquisition-heading'
                title={t('admin.acquisition.title')}
                subtitle={t('admin.acquisition.subtitle')}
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
                <AcquisitionContent data={query.data} />
            )}
        </section>
    )
}
