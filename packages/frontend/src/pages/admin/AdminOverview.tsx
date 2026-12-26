import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
    AlertTriangle,
    ArrowRight,
    LifeBuoy,
    LogOut,
    Radio,
    Terminal,
} from 'lucide-react'
import type { AdminOverview } from '@lucky/shared/constants'
import {
    AdminEmpty,
    AdminQueryState,
    AdminPageHeader,
    AdminPanel,
    AdminToolbar,
} from '@/components/Admin/AdminChrome'
import KpiTile from '@/components/Admin/KpiTile'
import { HealthBar } from '@/components/Admin/health'
import { BarChart, DivergingBars } from '@/components/Admin/charts'
import { useAdminFormat } from '@/components/Admin/useAdminFormat'
import { canViewAdminPage } from '@/components/Admin/adminAccess'
import { OVERVIEW_KPIS, type KpiFormat } from '@/components/Admin/overviewKpis'
import { useAdminFilters } from '@/hooks/useAdminFilters'
import { useAdminOperations, useAdminOverview } from '@/hooks/useAdminMetrics'
import { selectAdminRole } from '@/lib/adminRole'
import { useAuthStore } from '@/stores/authStore'

function LiveStrip() {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const { link, scope } = useAdminFilters()
    const ops = useAdminOperations()
    const live = ops.data?.live
    const snap = live?.available ? live.snapshot : null
    // Same scope as the rest of the page: external by default.
    const external = scope === 'external'
    let sessions = 0
    let listeners = 0
    if (snap) {
        sessions = external ? snap.externalSessions : snap.activeSessions
        listeners = external ? snap.externalListeners : snap.listeners
    }
    return (
        <Link
            to={link('/admin/live')}
            className='lucky-focus-visible flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl bg-lucky-brand-deep px-5 py-3.5 transition-colors hover:bg-lucky-brand-strong'
            data-testid='live-strip'
        >
            <span className='flex items-center gap-2.5 type-body font-bold text-lucky-text-primary'>
                <span className='relative flex h-2.5 w-2.5' aria-hidden='true'>
                    <span className='absolute inline-flex h-full w-full rounded-full bg-lucky-success opacity-60 motion-safe:animate-ping' />
                    <span className='relative inline-flex h-2.5 w-2.5 rounded-full bg-lucky-success' />
                </span>
                <Radio className='h-4 w-4' aria-hidden='true' />
                {t('admin.overview.liveNow')}
            </span>
            {live?.available ? (
                <>
                    <span className='text-sm text-lucky-text-secondary'>
                        <span className='text-lg font-extrabold tabular-nums text-lucky-text-primary'>
                            {f.number(sessions)}
                        </span>{' '}
                        {t('admin.glossary.metrics.sessionsNow.label')}
                    </span>
                    <span className='text-sm text-lucky-text-secondary'>
                        <span className='text-lg font-extrabold tabular-nums text-lucky-text-primary'>
                            {f.number(listeners)}
                        </span>{' '}
                        {t('admin.glossary.metrics.listenersNow.label')}
                    </span>
                </>
            ) : (
                <span className='text-sm text-lucky-text-tertiary'>
                    {ops.isLoading
                        ? t('common.loading')
                        : t('admin.overview.liveUnavailable')}
                </span>
            )}
            <span className='ml-auto flex items-center gap-1 type-body-sm font-bold text-lucky-text-primary'>
                {t('admin.overview.openLive')}
                <ArrowRight className='h-3.5 w-3.5' aria-hidden='true' />
            </span>
        </Link>
    )
}

function Attention({
    data,
    showCommands,
}: Readonly<{
    data: AdminOverview
    showCommands: boolean
}>) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const { link } = useAdminFilters()
    const a = data.attention
    const nothing =
        a.supportNew === 0 &&
        a.recentLeaves.length === 0 &&
        a.atRisk.length === 0 &&
        (!showCommands || a.failingCommands.length === 0)
    return (
        <AdminPanel
            title={t('admin.glossary.metrics.attention.label')}
            metric='attention'
        >
            {nothing ? (
                <AdminEmpty>{t('admin.overview.allClear')}</AdminEmpty>
            ) : (
                <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-4'>
                    <div className='space-y-2'>
                        <h4 className='flex items-center gap-1.5 type-body-sm font-bold text-lucky-text-secondary'>
                            <LifeBuoy
                                className='h-3.5 w-3.5'
                                aria-hidden='true'
                            />
                            {t('admin.overview.supportTitle')}
                        </h4>
                        <Link
                            to={link('/admin/support')}
                            className='lucky-focus-visible inline-flex items-center gap-1 text-sm text-lucky-text-primary hover:text-lucky-brand-text'
                        >
                            {t('admin.overview.supportNew', {
                                count: a.supportNew,
                            })}
                            <ArrowRight
                                className='h-3.5 w-3.5'
                                aria-hidden='true'
                            />
                        </Link>
                    </div>
                    <div className='space-y-2'>
                        <h4 className='flex items-center gap-1.5 type-body-sm font-bold text-lucky-text-secondary'>
                            <LogOut
                                className='h-3.5 w-3.5'
                                aria-hidden='true'
                            />
                            {t('admin.overview.recentLeaves')}
                        </h4>
                        {a.recentLeaves.length === 0 ? (
                            <p className='text-sm text-lucky-text-tertiary'>
                                {t('admin.overview.none')}
                            </p>
                        ) : (
                            <ul className='space-y-1'>
                                {a.recentLeaves.slice(0, 5).map((s) => (
                                    <li key={s.guildId} className='text-sm'>
                                        <Link
                                            to={link(
                                                `/admin/servers/${s.guildId}`,
                                            )}
                                            className='lucky-focus-visible text-lucky-text-primary hover:text-lucky-brand-text'
                                        >
                                            {s.name}
                                        </Link>
                                        <span className='ml-1.5 text-xs text-lucky-text-tertiary'>
                                            {t('admin.overview.leftDetail', {
                                                when: f.relative(s.leftAt),
                                                plays: f.number(s.plays),
                                            })}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                    <div className='space-y-2'>
                        <h4 className='flex items-center gap-1.5 type-body-sm font-bold text-lucky-text-secondary'>
                            <AlertTriangle
                                className='h-3.5 w-3.5'
                                aria-hidden='true'
                            />
                            {t('admin.glossary.health.at_risk.label')}
                        </h4>
                        {a.atRisk.length === 0 ? (
                            <p className='text-sm text-lucky-text-tertiary'>
                                {t('admin.overview.none')}
                            </p>
                        ) : (
                            <ul className='space-y-1'>
                                {a.atRisk.slice(0, 5).map((s) => (
                                    <li key={s.guildId} className='text-sm'>
                                        <Link
                                            to={link(
                                                `/admin/servers/${s.guildId}`,
                                            )}
                                            className='lucky-focus-visible text-lucky-text-primary hover:text-lucky-brand-text'
                                        >
                                            {s.name}
                                        </Link>
                                        <span className='ml-1.5 text-xs text-lucky-text-tertiary'>
                                            {t('admin.overview.lastPlayed', {
                                                when: f.relative(s.lastPlayAt),
                                            })}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                    {showCommands && (
                        <div className='space-y-2'>
                            <h4 className='flex items-center gap-1.5 type-body-sm font-bold text-lucky-text-secondary'>
                                <Terminal
                                    className='h-3.5 w-3.5'
                                    aria-hidden='true'
                                />
                                {t('admin.overview.failingCommands')}
                            </h4>
                            {a.failingCommands.length === 0 ? (
                                <p className='text-sm text-lucky-text-tertiary'>
                                    {t('admin.overview.none')}
                                </p>
                            ) : (
                                <ul className='space-y-1'>
                                    {a.failingCommands.slice(0, 5).map((c) => (
                                        <li key={c.command} className='text-sm'>
                                            <Link
                                                to={link('/admin/commands', {
                                                    errors: '1',
                                                    q: c.command,
                                                })}
                                                className='lucky-focus-visible font-mono text-lucky-text-primary hover:text-lucky-brand-text'
                                            >
                                                /{c.command}
                                            </Link>
                                            <span className='ml-1.5 text-xs text-lucky-text-tertiary'>
                                                {t(
                                                    'admin.overview.commandFailing',
                                                    {
                                                        count: c.errors,
                                                        rate: f.rate(
                                                            c.errorRate,
                                                        ),
                                                    },
                                                )}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}
                </div>
            )}
        </AdminPanel>
    )
}

function OverviewContent({ data }: Readonly<{ data: AdminOverview }>) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const { link } = useAdminFilters()
    const role = useAuthStore(selectAdminRole)
    const hourly = data.period === '24h'
    const labels = data.series.map((p) => f.bucket(p.at, hourly))
    const formatters: Record<KpiFormat, (v: number) => string> = {
        number: f.number,
        rate: (v) => f.rate(v),
        ms: f.ms,
    }
    const fmt = (format: KpiFormat, v: number) => formatters[format](v)
    const sum = (k: 'plays' | 'joins' | 'leaves') =>
        data.series.reduce((acc, p) => acc + p[k], 0)

    return (
        <div className='space-y-5'>
            <LiveStrip />
            <p className='text-sm text-lucky-text-secondary'>
                {t('admin.overview.activityNote')}
            </p>

            {OVERVIEW_KPIS.map(({ group, items }) => (
                <section key={group} aria-labelledby={`kpi-${group}`}>
                    <h3
                        id={`kpi-${group}`}
                        className='mb-3 text-lg font-bold text-lucky-text-primary'
                    >
                        {t(`admin.glossary.groups.${group}`)}
                    </h3>
                    <div className='grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5'>
                        {items.map(({ metric, format, polarity, sample }) => {
                            const raw = data.kpis[metric]
                            // The API retains numeric placeholders for empty windows.
                            const counts = sample && data.kpis[sample]
                            const empty = counts?.value === 0
                            const value =
                                typeof raw === 'number' ? raw : raw.value
                            return (
                                <KpiTile
                                    key={metric}
                                    metric={metric}
                                    value={value}
                                    display={
                                        empty
                                            ? t('admin.delta.noSample')
                                            : fmt(format, value)
                                    }
                                    comparison={
                                        typeof raw === 'number' ||
                                        empty ||
                                        counts?.previous === 0
                                            ? undefined
                                            : raw
                                    }
                                    polarity={polarity}
                                />
                            )
                        })}
                    </div>
                </section>
            ))}

            <div className='grid gap-4 lg:grid-cols-2'>
                <AdminPanel
                    title={t('admin.glossary.metrics.chartPlays.label')}
                    metric='chartPlays'
                >
                    <BarChart
                        labels={labels}
                        series={[
                            {
                                label: t('admin.glossary.metrics.plays.label'),
                                fill: 'fill-lucky-brand',
                                swatch: 'bg-lucky-brand',
                                values: data.series.map((p) => p.plays),
                            },
                        ]}
                        summary={t('admin.overview.playsSummary', {
                            total: f.number(sum('plays')),
                        })}
                    />
                </AdminPanel>
                <AdminPanel
                    title={t('admin.glossary.metrics.chartActive.label')}
                    metric='chartActive'
                >
                    <BarChart
                        labels={labels}
                        series={[
                            {
                                label: t(
                                    'admin.glossary.metrics.activeServers.label',
                                ),
                                fill: 'fill-lucky-brand-strong',
                                swatch: 'bg-lucky-brand-strong',
                                values: data.series.map((p) => p.activeServers),
                            },
                            {
                                label: t(
                                    'admin.glossary.metrics.playingServers.label',
                                ),
                                fill: 'fill-lucky-brand-text',
                                swatch: 'bg-lucky-brand-text',
                                values: data.series.map(
                                    (p) => p.playingServers,
                                ),
                            },
                        ]}
                        summary={t('admin.overview.activeSummary', {
                            max: f.number(
                                Math.max(
                                    0,
                                    ...data.series.map((p) => p.activeServers),
                                ),
                            ),
                        })}
                    />
                </AdminPanel>
                <AdminPanel
                    title={t('admin.glossary.metrics.chartJoinsLeaves.label')}
                    metric='chartJoinsLeaves'
                >
                    <DivergingBars
                        labels={labels}
                        up={data.series.map((p) => p.joins)}
                        down={data.series.map((p) => p.leaves)}
                        upLabel={t('admin.overview.joined')}
                        downLabel={t('admin.overview.left')}
                        summary={t('admin.overview.joinsSummary', {
                            joins: f.number(sum('joins')),
                            leaves: f.number(sum('leaves')),
                        })}
                    />
                </AdminPanel>
                <AdminPanel
                    title={t('admin.glossary.metrics.healthDistribution.label')}
                    metric='healthDistribution'
                >
                    <HealthBar
                        health={data.health}
                        linkFor={(s) => link('/admin/servers', { health: s })}
                    />
                </AdminPanel>
            </div>

            <Attention
                data={data}
                showCommands={canViewAdminPage(role, 'commands')}
            />
        </div>
    )
}

export default function AdminOverviewPage() {
    const { t } = useTranslation()
    const query = useAdminOverview()
    return (
        <section aria-labelledby='admin-overview-heading' className='space-y-4'>
            <AdminPageHeader
                id='admin-overview-heading'
                title={t('admin.overview.title')}
                subtitle={t('admin.overview.subtitle')}
            />
            <AdminToolbar
                updatedAt={query.data?.generatedAt ?? query.dataUpdatedAt}
                onRefresh={() => void query.refetch()}
                refreshing={query.isFetching}
            />
            <AdminQueryState query={query}>
                {(data) => <OverviewContent data={data} />}
            </AdminQueryState>
        </section>
    )
}
