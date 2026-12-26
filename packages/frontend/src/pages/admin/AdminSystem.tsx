import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react'
import type { AdminSystem } from '@lucky/shared/constants'
import {
    AdminEmpty,
    AdminQueryState,
    AdminPageHeader,
    AdminPanel,
    AdminToolbar,
} from '@/components/Admin/AdminChrome'
import InfoHint from '@/components/Admin/InfoHint'
import { useAdminFormat } from '@/components/Admin/useAdminFormat'
import { useAdminSystem } from '@/hooks/useAdminMetrics'
import { splitDuration } from '@/lib/adminFormat'
import { cn } from '@/lib/utils'

/** The bot writes its live reading every minute; three missed is stale. */
export const STALE_SNAPSHOT_SECONDS = 180

function Fact({
    metric,
    children,
    warn,
}: Readonly<{
    metric: Parameters<typeof InfoHint>[0]['metric']
    children: ReactNode
    warn?: boolean
}>) {
    const { t } = useTranslation()
    return (
        <div className='surface-card-flat flex min-w-0 flex-col gap-1 p-4'>
            <div className='flex items-center justify-between gap-2'>
                <dt className='type-meta text-lucky-text-secondary'>
                    {t(`admin.glossary.metrics.${metric}.label`)}
                </dt>
                <InfoHint metric={metric} />
            </div>
            <dd
                className={cn(
                    'flex items-center gap-1.5 font-mono text-base font-semibold tabular-nums',
                    warn ? 'text-lucky-warning' : 'text-lucky-text-primary',
                )}
            >
                {warn && (
                    <AlertTriangle className='h-4 w-4' aria-hidden='true' />
                )}
                {children}
            </dd>
        </div>
    )
}

function SystemContent({ data }: Readonly<{ data: AdminSystem }>) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const up = splitDuration(data.backend.uptimeSeconds)
    const age = data.liveSnapshotAgeSeconds
    const stale = age === null || age > STALE_SNAPSHOT_SECONDS
    // A late bot reading counts as a failing check, so the summary, the row
    // and the snapshot tile agree.
    const checks = data.checks.map((c) =>
        c.name === 'live_snapshot' && c.ok && stale
            ? { ...c, ok: false, detail: t('admin.system.staleSnapshot') }
            : c,
    )
    const failing = checks.filter((c) => !c.ok).length
    const complete = ['postgres', 'redis', 'live_snapshot'].every((name) =>
        checks.some((c) => c.name === name),
    )
    let summary = t('admin.system.allOk', { total: checks.length })
    let summaryTone = 'text-lucky-success'
    if (checks.length === 0) {
        summary = t('admin.system.noChecks')
        summaryTone = 'text-lucky-text-tertiary'
    } else if (failing > 0) {
        summary = t('admin.system.failing', { count: failing })
        summaryTone = 'text-lucky-error-text'
    } else if (!complete) {
        summary = t('admin.system.incomplete')
        summaryTone = 'text-lucky-text-tertiary'
    }

    return (
        <div className='space-y-5'>
            <AdminPanel
                title={t('admin.glossary.metrics.checks.label')}
                metric='checks'
                actions={
                    <span className={cn('text-xs font-semibold', summaryTone)}>
                        {summary}
                    </span>
                }
            >
                {checks.length === 0 ? (
                    <AdminEmpty>{t('admin.system.noChecks')}</AdminEmpty>
                ) : (
                    <>
                        <div className='flex items-center justify-end gap-1 pb-1 text-xs text-lucky-text-tertiary'>
                            {t('admin.glossary.metrics.checkLatency.label')}
                            <InfoHint metric='checkLatency' />
                        </div>
                        <ul className='divide-y divide-lucky-border/60'>
                            {checks.map((c) => (
                                <li
                                    key={c.name}
                                    className='flex flex-wrap items-center gap-x-3 gap-y-1 py-2'
                                    data-ok={c.ok}
                                >
                                    {c.ok ? (
                                        <CheckCircle2
                                            className='h-4 w-4 text-lucky-success'
                                            aria-hidden='true'
                                        />
                                    ) : (
                                        <XCircle
                                            className='h-4 w-4 text-lucky-error-text'
                                            aria-hidden='true'
                                        />
                                    )}
                                    <span className='font-mono text-sm text-lucky-text-primary'>
                                        {c.name}
                                    </span>
                                    <span
                                        className={cn(
                                            'text-xs font-semibold',
                                            c.ok
                                                ? 'text-lucky-success'
                                                : 'text-lucky-error-text',
                                        )}
                                    >
                                        {c.ok
                                            ? t('admin.system.ok')
                                            : t('admin.system.fail')}
                                    </span>
                                    {c.detail && (
                                        <span className='min-w-0 flex-1 truncate text-xs text-lucky-text-tertiary'>
                                            {c.detail}
                                        </span>
                                    )}
                                    <span className='ml-auto text-xs tabular-nums text-lucky-text-secondary'>
                                        {c.latencyMs === null
                                            ? ''
                                            : f.ms(c.latencyMs)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </AdminPanel>

            <dl className='grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4'>
                <Fact metric='version'>
                    <span className='truncate'>
                        {data.backend.version}
                        {data.backend.release && (
                            <span className='ml-1.5 text-xs font-normal text-lucky-text-tertiary'>
                                {data.backend.release.slice(0, 12)}
                            </span>
                        )}
                    </span>
                </Fact>
                <Fact metric='uptime'>
                    {up.days > 0
                        ? t('admin.system.uptimeDays', up)
                        : t('admin.system.uptimeHours', up)}
                </Fact>
                <Fact metric='snapshotAge' warn={stale}>
                    {age === null
                        ? t('admin.system.noSnapshot')
                        : t('admin.system.seconds', {
                              count: age,
                              n: f.number(age),
                          })}
                </Fact>
                <Fact metric='errorSource'>{data.errorSource}</Fact>
                <Fact metric='toggles'>
                    <Link
                        to='/admin/flags'
                        className='lucky-focus-visible hover:text-lucky-brand-text'
                    >
                        {t('admin.system.toggles', {
                            enabled: f.number(data.globalToggles.enabled),
                            total: f.number(data.globalToggles.total),
                        })}
                    </Link>
                </Fact>
                <div className='surface-card-flat flex flex-col gap-1 p-4'>
                    <dt className='type-meta text-lucky-text-secondary'>
                        {t('admin.system.runtime')}
                    </dt>
                    <dd className='font-mono text-sm text-lucky-text-primary'>
                        {data.backend.nodeVersion} · {data.backend.environment}
                    </dd>
                </div>
            </dl>
        </div>
    )
}

export default function AdminSystemPage() {
    const { t } = useTranslation()
    const query = useAdminSystem()
    return (
        <section aria-labelledby='admin-system-heading' className='space-y-4'>
            <AdminPageHeader
                id='admin-system-heading'
                title={t('admin.system.title')}
                subtitle={t('admin.system.subtitle')}
            />
            <AdminToolbar
                filters={false}
                updatedAt={query.data?.generatedAt ?? query.dataUpdatedAt}
                onRefresh={() => void query.refetch()}
                refreshing={query.isFetching}
            />
            <AdminQueryState query={query} rows={1}>
                {(data) => <SystemContent data={data} />}
            </AdminQueryState>
        </section>
    )
}
