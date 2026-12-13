import { Link, useLocation, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Building2, LogOut } from 'lucide-react'
import type { AdminServerDetail } from '@lucky/shared/constants'
import {
    AdminEmpty,
    AdminQueryState,
    AdminPanel,
    AdminToolbar,
} from '@/components/Admin/AdminChrome'
import { BarChart, HorizontalBars } from '@/components/Admin/charts'
import { HealthBadge } from '@/components/Admin/health'
import { CopyId, GuildIcon } from '@/components/Admin/GuildIdentity'
import KpiTile from '@/components/Admin/KpiTile'
import { useAdminFormat } from '@/components/Admin/useAdminFormat'
import { useCommandColumns } from '@/components/Admin/commandColumns'
import DataTable from '@/components/Admin/DataTable'
import { useAdminFilters } from '@/hooks/useAdminFilters'
import { useAdminServerDetail } from '@/hooks/useAdminMetrics'

function settingValue(
    v: string | number | boolean | null,
    t: (k: string) => string,
) {
    if (v === null) return t('admin.detail.unset')
    if (typeof v === 'boolean')
        return v ? t('admin.detail.on') : t('admin.detail.off')
    return String(v)
}

function DetailContent({ data }: Readonly<{ data: AdminServerDetail }>) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const commandColumns = useCommandColumns()
    const s = data.server
    const hourly = data.period === '24h'
    const labels = data.series.map((p) => f.bucket(p.at, hourly))

    return (
        <div className='space-y-5'>
            <header className='surface-card-flat flex flex-wrap items-center gap-4 p-4'>
                <GuildIcon name={s.name} iconUrl={s.iconUrl} size='lg' />
                <div className='min-w-0 flex-1 space-y-1'>
                    <h2
                        id='admin-server-heading'
                        className='type-h2 truncate text-lucky-text-primary'
                    >
                        {s.name}
                    </h2>
                    <CopyId id={s.guildId} />
                    <div className='flex flex-wrap items-center gap-1.5 pt-1'>
                        <HealthBadge health={s.health} />
                        {s.internal && (
                            <span className='inline-flex items-center gap-1 rounded-sm border border-lucky-border-strong bg-lucky-bg-active px-1.5 py-0.5 text-xs font-semibold text-lucky-text-secondary'>
                                <Building2
                                    className='h-3 w-3'
                                    aria-hidden='true'
                                />
                                {t('admin.detail.internal')}
                            </span>
                        )}
                        {!s.inGuild && (
                            <span className='inline-flex items-center gap-1 rounded-sm border border-lucky-error/30 bg-lucky-error/10 px-1.5 py-0.5 text-xs font-semibold text-lucky-error-text'>
                                <LogOut
                                    className='h-3 w-3'
                                    aria-hidden='true'
                                />
                                {t('admin.detail.leftOn', {
                                    date: f.date(s.leftAt) ?? '',
                                })}
                            </span>
                        )}
                    </div>
                </div>
                <dl className='grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4'>
                    {[
                        [
                            'members',
                            s.memberCount === null
                                ? ''
                                : f.number(s.memberCount),
                        ],
                        ['joinedAt', f.date(s.joinedAt) ?? ''],
                        [
                            'joinSource',
                            s.joinSource ?? t('admin.servers.unknownSource'),
                        ],
                        [
                            'lastPlay',
                            f.relative(s.lastPlayAt) ??
                                t('admin.servers.never'),
                        ],
                    ].map(([key, value]) => (
                        <div key={key}>
                            <dt className='text-lucky-text-tertiary'>
                                {t(`admin.glossary.metrics.${key}.label`)}
                            </dt>
                            <dd className='font-medium tabular-nums text-lucky-text-primary'>
                                {value}
                            </dd>
                        </div>
                    ))}
                </dl>
            </header>

            <div className='grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6'>
                <KpiTile
                    metric='plays'
                    value={s.plays}
                    display={f.number(s.plays)}
                />
                <KpiTile
                    metric='requestedPlays'
                    value={s.requestedPlays}
                    display={f.number(s.requestedPlays)}
                />
                <KpiTile
                    metric='requesters'
                    value={s.requesters}
                    display={f.number(s.requesters)}
                />
                <KpiTile
                    metric='skipRate'
                    value={s.skipRate}
                    display={f.rate(s.skipRate)}
                />
                <KpiTile
                    metric='autoplayShare'
                    value={s.autoplayShare}
                    display={f.rate(s.autoplayShare)}
                />
                <KpiTile
                    metric='commandErrors'
                    value={s.commandErrors}
                    display={`${f.number(s.commandErrors)} / ${f.number(s.commands)}`}
                />
            </div>

            <div className='grid gap-4 lg:grid-cols-3'>
                <AdminPanel
                    title={t('admin.glossary.metrics.chartPlays.label')}
                    metric='chartPlays'
                    className='lg:col-span-2'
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
                            total: f.number(s.plays),
                        })}
                    />
                </AdminPanel>
                <AdminPanel
                    title={t('admin.glossary.metrics.timeline.label')}
                    metric='timeline'
                >
                    {data.timeline.length === 0 ? (
                        <AdminEmpty>{t('admin.detail.noTimeline')}</AdminEmpty>
                    ) : (
                        <ol className='max-h-64 space-y-2 overflow-y-auto pr-1'>
                            {data.timeline.map((e, i) => (
                                <li
                                    key={`${e.at}-${i}`}
                                    className='border-l-2 border-lucky-border-strong pl-3'
                                >
                                    <p className='text-sm text-lucky-text-primary'>
                                        {t(`admin.detail.events.${e.kind}`, {
                                            defaultValue: e.kind,
                                        })}
                                        {e.detail && (
                                            <span className='ml-1.5 text-lucky-text-tertiary'>
                                                {e.kind === 'session_ended'
                                                    ? t(
                                                          `admin.acquisition.reasons.${e.detail.split(':')[0]}`,
                                                          {
                                                              defaultValue:
                                                                  e.detail,
                                                          },
                                                      )
                                                    : e.detail}
                                            </span>
                                        )}
                                    </p>
                                    <time
                                        dateTime={e.at}
                                        className='text-xs tabular-nums text-lucky-text-tertiary'
                                    >
                                        {f.dateTime(e.at)}
                                    </time>
                                </li>
                            ))}
                        </ol>
                    )}
                </AdminPanel>
            </div>

            <div className='grid gap-4 lg:grid-cols-2'>
                <AdminPanel
                    title={t('admin.glossary.metrics.topTracks.label')}
                    metric='topTracks'
                >
                    {data.topTracks.length === 0 ? (
                        <AdminEmpty>{t('admin.detail.noTracks')}</AdminEmpty>
                    ) : (
                        <HorizontalBars
                            items={data.topTracks.map((tr) => ({
                                label: `${tr.title} · ${tr.author}`,
                                value: tr.plays,
                            }))}
                        />
                    )}
                </AdminPanel>
                <AdminPanel
                    title={t('admin.glossary.metrics.topRequesters.label')}
                    metric='topRequesters'
                >
                    {data.topRequesters.length === 0 ? (
                        <AdminEmpty>
                            {t('admin.detail.noRequesters')}
                        </AdminEmpty>
                    ) : (
                        <ol className='space-y-1.5'>
                            {data.topRequesters.map((r, i) => (
                                <li
                                    key={r.userId}
                                    className='flex items-center justify-between gap-3 text-sm'
                                >
                                    <span className='flex items-center gap-2'>
                                        <span className='w-4 text-right text-xs tabular-nums text-lucky-text-tertiary'>
                                            {i + 1}
                                        </span>
                                        <span className='font-mono text-xs text-lucky-text-secondary'>
                                            {r.userId}
                                        </span>
                                    </span>
                                    <span className='tabular-nums text-lucky-text-primary'>
                                        {t('admin.detail.plays', {
                                            count: r.plays,
                                            n: f.number(r.plays),
                                        })}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    )}
                </AdminPanel>
            </div>

            <AdminPanel
                title={t('admin.detail.commandsTitle')}
                metric='commands'
            >
                <DataTable
                    label={t('admin.detail.commandsTitle')}
                    rows={data.commands}
                    columns={commandColumns}
                    getRowId={(r) => r.command}
                    searchText={(r) => r.command}
                    defaultSort={{ id: 'count', dir: 'desc' }}
                    emptyText={t('admin.detail.noCommands')}
                    csvFilename={`lucky-server-${s.guildId}-commands.csv`}
                    tableId='admin-server-commands'
                />
            </AdminPanel>

            <AdminPanel
                title={t('admin.glossary.metrics.settings.label')}
                metric='settings'
            >
                {Object.keys(data.settings).length === 0 ? (
                    <AdminEmpty>{t('admin.detail.noSettings')}</AdminEmpty>
                ) : (
                    <dl className='grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3'>
                        {Object.entries(data.settings).map(([key, value]) => (
                            <div
                                key={key}
                                className='flex items-baseline justify-between gap-3 border-b border-lucky-border/60 pb-1'
                            >
                                <dt className='font-mono text-xs text-lucky-text-tertiary'>
                                    {key}
                                </dt>
                                <dd className='truncate text-sm text-lucky-text-primary'>
                                    {settingValue(value, t)}
                                </dd>
                            </div>
                        ))}
                    </dl>
                )}
            </AdminPanel>
        </div>
    )
}

export default function AdminServerDetailPage() {
    const { t } = useTranslation()
    const { guildId } = useParams()
    const location = useLocation()
    const { link } = useAdminFilters()
    const query = useAdminServerDetail(guildId)
    const from = (location.state as { from?: string } | null)?.from
    const back = from ? `/admin/servers${from}` : link('/admin/servers')

    return (
        <section aria-labelledby='admin-server-heading' className='space-y-4'>
            <Link
                to={back}
                className='lucky-focus-visible inline-flex items-center gap-1.5 text-sm text-lucky-text-secondary hover:text-lucky-text-primary'
            >
                <ArrowLeft className='h-4 w-4' aria-hidden='true' />
                {t('admin.detail.back')}
            </Link>
            <AdminToolbar
                updatedAt={query.data?.generatedAt ?? query.dataUpdatedAt}
                onRefresh={() => void query.refetch()}
                refreshing={query.isFetching}
            />
            {!query.data && (
                // The section is labelled by the server name once it loads;
                // until then (loading or error) this heading names it.
                <h2 id='admin-server-heading' className='sr-only'>
                    {t('admin.detail.title')}
                </h2>
            )}
            <AdminQueryState query={query}>
                {(data) => <DetailContent data={data} />}
            </AdminQueryState>
        </section>
    )
}
