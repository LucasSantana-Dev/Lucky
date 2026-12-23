import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
    Activity,
    Headphones,
    ListMusic,
    Server,
    Sparkles,
    Users,
} from 'lucide-react'
import type { PublicLiveStats } from '@lucky/shared/constants'
import PublicHeader from '@/components/DocsShell/PublicHeader'
import StatTile from '@/components/ui/StatTile'
import { BarChart } from '@/components/Admin/charts'
import { useAdminFormat } from '@/components/Admin/useAdminFormat'
import LiveAreaChart from '@/components/Stats/LiveAreaChart'
import { api } from '@/services/api'
import { usePageMetadata } from '@/hooks/usePageMetadata'
import { metaFor } from '@/lib/seo/routeMeta'

const REFRESH_MS = 60_000

/**
 * Public live numbers (/stats): how many servers have Lucky, how many people
 * are listening right now and how much played in the last 24 h. Aggregates
 * only; the API never sends a server name or a track.
 */
export default function StatsPage() {
    const { t } = useTranslation()
    const f = useAdminFormat()
    usePageMetadata(metaFor('/stats'))
    const [stats, setStats] = useState<PublicLiveStats | null>(null)
    const [failed, setFailed] = useState(false)

    const load = useCallback(async () => {
        try {
            const res = await api.stats.getLive()
            setStats(res.data)
            setFailed(false)
        } catch {
            setFailed(true)
        }
    }, [])

    useEffect(() => {
        void load()
        const timer = setInterval(() => void load(), REFRESH_MS)
        return () => clearInterval(timer)
    }, [load])

    const listeners = (stats?.history ?? []).map((s) => ({
        t: s.t,
        value: s.listeners,
    }))
    const sessions = (stats?.history ?? []).map((s) => ({
        t: s.t,
        value: s.sessions,
    }))
    const hours = stats?.tracksPerHour ?? []
    const topMax = Math.max(1, ...(stats?.topSessions ?? []))

    return (
        <div className='min-h-screen bg-lucky-surface-canvas text-white'>
            <PublicHeader breadcrumb={t('stats.breadcrumb')} />
            <main className='mx-auto max-w-6xl space-y-8 px-4 py-10 md:px-6'>
                <header className='space-y-3'>
                    <p className='inline-flex items-center gap-2 text-xs font-medium text-lucky-text-tertiary'>
                        <span
                            className={`h-2 w-2 rounded-full ${stats?.live ? 'animate-pulse bg-lucky-success' : 'bg-lucky-text-muted'}`}
                            aria-hidden='true'
                        />
                        {stats?.live
                            ? t('stats.liveUpdated', {
                                  time: f.clock(stats.generatedAt),
                              })
                            : t('stats.notLive')}
                    </p>
                    <h1 className='type-h1 text-lucky-text-strong'>
                        {t('stats.title')}
                    </h1>
                    <p className='max-w-2xl text-lucky-text-secondary'>
                        {t('stats.subtitle')}
                    </p>
                </header>

                {failed && !stats && (
                    <p role='alert' className='text-lucky-error-text'>
                        {t('stats.loadError')}
                    </p>
                )}

                <section
                    aria-label={t('stats.nowHeading')}
                    className='grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6'
                >
                    <StatTile
                        label={t('stats.servers')}
                        value={stats ? f.number(stats.servers) : '…'}
                        icon={<Server className='h-4 w-4' />}
                        tone='brand'
                    />
                    <StatTile
                        label={t('stats.sessionsNow')}
                        value={stats ? f.number(stats.sessionsNow) : '…'}
                        icon={<Activity className='h-4 w-4' />}
                        tone='success'
                    />
                    <StatTile
                        label={t('stats.listenersNow')}
                        value={stats ? f.number(stats.listenersNow) : '…'}
                        icon={<Headphones className='h-4 w-4' />}
                        tone='success'
                    />
                    <StatTile
                        label={t('stats.peopleThisWeek')}
                        value={stats ? f.number(stats.peopleThisWeek) : '…'}
                        icon={<Users className='h-4 w-4' />}
                        tone='accent'
                    />
                    <StatTile
                        label={t('stats.tracks24h')}
                        value={stats ? f.number(stats.tracks24h) : '…'}
                        icon={<ListMusic className='h-4 w-4' />}
                        tone='brand'
                    />
                    <StatTile
                        label={t('stats.autoplay24h')}
                        value={stats ? `${stats.autoplayPct24h}%` : '…'}
                        icon={<Sparkles className='h-4 w-4' />}
                        tone='warning'
                    />
                </section>

                <section className='grid gap-4 lg:grid-cols-3'>
                    <article className='surface-panel space-y-4 p-5 lg:col-span-2'>
                        <h2 className='type-h3 text-lucky-text-strong'>
                            {t('stats.listenersChart')}
                        </h2>
                        {listeners.length > 1 ? (
                            <LiveAreaChart
                                points={listeners}
                                summary={t('stats.listenersChartSummary', {
                                    max: Math.max(
                                        ...listeners.map((p) => p.value),
                                    ),
                                })}
                            />
                        ) : (
                            <p className='text-sm text-lucky-text-tertiary'>
                                {t('stats.collecting')}
                            </p>
                        )}
                    </article>
                    <article className='surface-panel space-y-4 p-5'>
                        <h2 className='type-h3 text-lucky-text-strong'>
                            {t('stats.topSessions')}
                        </h2>
                        <p className='text-xs text-lucky-text-tertiary'>
                            {t('stats.topSessionsHint')}
                        </p>
                        {stats && stats.topSessions.length > 0 ? (
                            <ol className='space-y-2'>
                                {stats.topSessions.map((n, i) => (
                                    <li
                                        key={i}
                                        className='flex items-center gap-3 text-sm'
                                    >
                                        <span className='w-6 tabular-nums text-lucky-text-tertiary'>
                                            #{i + 1}
                                        </span>
                                        <span className='h-2 flex-1 overflow-hidden rounded-full bg-lucky-bg-active'>
                                            <span
                                                className='block h-full rounded-full bg-lucky-brand'
                                                style={{
                                                    width: `${(n / topMax) * 100}%`,
                                                }}
                                            />
                                        </span>
                                        <span className='w-24 text-right tabular-nums text-lucky-text-secondary'>
                                            {t('stats.listenersCount', {
                                                count: n,
                                            })}
                                        </span>
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            <p className='text-sm text-lucky-text-tertiary'>
                                {t('stats.nobodyNow')}
                            </p>
                        )}
                    </article>
                </section>

                <section className='grid gap-4 lg:grid-cols-2'>
                    <article className='surface-panel space-y-4 p-5'>
                        <h2 className='type-h3 text-lucky-text-strong'>
                            {t('stats.sessionsChart')}
                        </h2>
                        {sessions.length > 1 ? (
                            <LiveAreaChart
                                points={sessions}
                                height={140}
                                summary={t('stats.sessionsChartSummary', {
                                    max: Math.max(
                                        ...sessions.map((p) => p.value),
                                    ),
                                })}
                            />
                        ) : (
                            <p className='text-sm text-lucky-text-tertiary'>
                                {t('stats.collecting')}
                            </p>
                        )}
                    </article>
                    <article className='surface-panel space-y-4 p-5'>
                        <h2 className='type-h3 text-lucky-text-strong'>
                            {t('stats.tracksChart')}
                        </h2>
                        <BarChart
                            labels={hours.map((h) => f.clock(h.t))}
                            series={[
                                {
                                    label: t('stats.tracks'),
                                    fill: 'fill-lucky-brand',
                                    swatch: 'bg-lucky-brand',
                                    values: hours.map((h) => h.count),
                                },
                            ]}
                            summary={t('stats.tracksChartSummary', {
                                count: stats?.tracks24h ?? 0,
                            })}
                        />
                    </article>
                </section>

                <section className='surface-panel flex flex-col items-start gap-3 p-6 md:flex-row md:items-center md:justify-between'>
                    <p className='text-lucky-text-secondary'>
                        {t('stats.ctaText')}
                    </p>
                    <Link
                        to='/add'
                        className='inline-flex items-center rounded-md bg-lucky-brand-strong px-4 py-2 text-sm font-semibold text-white hover:bg-lucky-brand-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus'
                    >
                        {t('stats.cta')}
                    </Link>
                </section>

                <p className='text-xs text-lucky-text-muted'>
                    {t('stats.privacyNote')}
                </p>
            </main>
        </div>
    )
}
