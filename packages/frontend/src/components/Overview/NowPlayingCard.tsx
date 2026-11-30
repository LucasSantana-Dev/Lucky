import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Music2 } from 'lucide-react'
import Skeleton from '@/components/ui/Skeleton'
import TrackCover from '@/components/Music/TrackCover'
import { useNowPlaying } from '@/hooks/useOverviewMusic'

const openPlayerClass =
    'lucky-focus-visible inline-flex items-center gap-1.5 rounded-md bg-lucky-brand-strong px-3.5 py-2 type-body-sm font-semibold text-white transition-colors hover:bg-lucky-brand-deep'

/** What is playing in the server now, with a way into the full player. */
export default function NowPlayingCard({ guildId }: { guildId: string }) {
    const { t } = useTranslation()
    const { data: state, isLoading } = useNowPlaying(guildId)
    const track = state?.currentTrack ?? null
    const paused = Boolean(state?.isPaused)

    return (
        <section
            aria-labelledby='overview-now-playing'
            className='surface-panel border border-lucky-border p-4 sm:p-6'
        >
            <h2
                id='overview-now-playing'
                className='type-meta mb-3 font-semibold uppercase tracking-wide text-lucky-text-tertiary'
            >
                {t('dashboardOverview.nowPlaying')}
            </h2>

            {isLoading ? (
                <div className='flex items-center gap-4'>
                    <Skeleton className='h-16 w-16 shrink-0 rounded-lg' />
                    <div className='flex-1 space-y-2'>
                        <Skeleton className='h-5 w-1/2' />
                        <Skeleton className='h-4 w-1/3' />
                    </div>
                </div>
            ) : track ? (
                <div className='flex flex-wrap items-center gap-4'>
                    <TrackCover
                        thumbnail={track.thumbnail}
                        url={track.url}
                        size='lg'
                    />
                    <div className='min-w-0 flex-1'>
                        <p className='type-h2 truncate text-lucky-text-primary'>
                            {track.title}
                        </p>
                        <p className='type-body-sm truncate text-lucky-text-tertiary'>
                            {track.author}
                        </p>
                        <p className='type-body-sm mt-1 text-lucky-text-secondary'>
                            {paused
                                ? t('dashboardOverview.statePaused')
                                : t('dashboardOverview.statePlaying')}
                            {state?.voiceChannelName && (
                                <>
                                    {' · '}
                                    {t('dashboardOverview.inChannel', {
                                        channel: state.voiceChannelName,
                                    })}
                                </>
                            )}
                        </p>
                    </div>
                    <Link to='/music' className={openPlayerClass}>
                        {t('dashboardOverview.openPlayer')}
                        <ArrowRight className='h-4 w-4' aria-hidden='true' />
                    </Link>
                </div>
            ) : (
                <div className='flex flex-wrap items-center gap-4'>
                    <span
                        className='flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-lucky-bg-active text-lucky-brand-text'
                        aria-hidden='true'
                    >
                        <Music2 className='h-6 w-6' />
                    </span>
                    <div className='min-w-0 flex-1'>
                        <p className='type-h2 text-lucky-text-primary'>
                            {t('dashboardOverview.nothingPlayingTitle')}
                        </p>
                        <p className='type-body-sm text-lucky-text-tertiary'>
                            {t('dashboardOverview.nothingPlayingHint')}
                        </p>
                    </div>
                    <Link to='/music' className={openPlayerClass}>
                        {t('dashboardOverview.openPlayer')}
                        <ArrowRight className='h-4 w-4' aria-hidden='true' />
                    </Link>
                </div>
            )}
        </section>
    )
}
