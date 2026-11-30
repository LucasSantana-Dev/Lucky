import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight } from 'lucide-react'
import Skeleton from '@/components/ui/Skeleton'
import { useGuildRecap } from '@/hooks/useOverviewMusic'

function formatListened(seconds: number): string {
    const hrs = Math.floor(seconds / 3600)
    const mins = Math.floor((seconds % 3600) / 60)
    return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`
}

/** The server's week in music in three numbers, linking to /music/week. */
export default function WeekSummaryCard({ guildId }: { guildId: string }) {
    const { t } = useTranslation()
    const { data: recap, isLoading } = useGuildRecap(guildId)
    const week = recap?.week
    const topArtist = week?.topArtists[0]?.name

    return (
        <section
            aria-labelledby='overview-week'
            className='surface-panel border border-lucky-border p-4 sm:p-6'
        >
            <div className='flex items-start justify-between gap-3'>
                <div>
                    <h2
                        id='overview-week'
                        className='type-title text-lucky-text-primary'
                    >
                        {t('dashboardOverview.thisWeek')}
                    </h2>
                    <p className='type-body-sm text-lucky-text-tertiary'>
                        {t('dashboardOverview.thisWeekHint')}
                    </p>
                </div>
                <Link
                    to='/music/week'
                    className='type-body-sm lucky-focus-visible inline-flex shrink-0 items-center gap-1 rounded-md text-lucky-brand-text transition-colors hover:text-lucky-text-strong'
                >
                    {t('dashboardOverview.seeWeek')}
                    <ArrowRight className='h-3.5 w-3.5' aria-hidden='true' />
                </Link>
            </div>

            {isLoading ? (
                <div className='mt-4 grid grid-cols-2 gap-4'>
                    <Skeleton className='h-12 w-full' />
                    <Skeleton className='h-12 w-full' />
                </div>
            ) : week && week.plays > 0 ? (
                <dl className='mt-4 grid grid-cols-2 gap-4'>
                    <div>
                        <dt className='type-meta uppercase tracking-wide text-lucky-text-tertiary'>
                            {t('serverWeek.plays')}
                        </dt>
                        <dd className='font-[var(--font-lucky-display)] text-2xl font-semibold tabular-nums text-lucky-text-strong'>
                            {week.plays.toLocaleString()}
                        </dd>
                    </div>
                    <div>
                        <dt className='type-meta uppercase tracking-wide text-lucky-text-tertiary'>
                            {t('serverWeek.listened')}
                        </dt>
                        <dd className='font-[var(--font-lucky-display)] text-2xl font-semibold tabular-nums text-lucky-text-strong'>
                            {formatListened(week.listenedSeconds)}
                        </dd>
                    </div>
                    {topArtist && (
                        <div className='col-span-2 min-w-0'>
                            <dt className='type-meta uppercase tracking-wide text-lucky-text-tertiary'>
                                {t('dashboardOverview.topArtist')}
                            </dt>
                            <dd className='type-body truncate text-lucky-text-primary'>
                                {topArtist}
                            </dd>
                        </div>
                    )}
                </dl>
            ) : (
                <p className='type-body-sm mt-4 text-lucky-text-secondary'>
                    {t('serverWeek.emptyWeek')}
                </p>
            )}
        </section>
    )
}
