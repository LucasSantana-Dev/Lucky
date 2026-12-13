import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
    ListMusic,
    Loader2,
    Music2,
    Pause,
    Play,
    Repeat,
    Repeat1,
    Shuffle,
    SkipBack,
    SkipForward,
    Volume2,
} from 'lucide-react'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { useMusicPlayer } from '@/hooks/useMusicPlayer'
import TrackVote from '@/components/Music/TrackVote'
import { formatPlaybackTime } from '@/lib/playbackTime'
import { cn } from '@/lib/utils'

type RepeatMode = 'off' | 'track' | 'queue' | 'autoplay'
const REPEAT_MODES: RepeatMode[] = ['off', 'track', 'queue', 'autoplay']

/**
 * Player bar pinned to the bottom of every dashboard page except /music,
 * which has the full player. Laid out like a streaming app: the track on
 * the left, transport and progress in the middle, queue and volume on the
 * right.
 */
export default function MiniPlayer() {
    const { selectedGuild } = useGuildSelection()
    if (!selectedGuild) return null
    return <MiniPlayerBar guildId={selectedGuild.id} />
}

/** Position in ms, moved forward locally between server updates. */
function useLivePosition(
    position: number,
    duration: number,
    playing: boolean,
    lastUpdate: number | null | undefined,
) {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        if (!playing) return
        const id = window.setInterval(() => setNow(Date.now()), 1000)
        return () => window.clearInterval(id)
    }, [playing])
    const base = Math.max(0, position || 0)
    const elapsed = playing && lastUpdate ? Math.max(0, now - lastUpdate) : 0
    const live = base + elapsed
    return duration > 0 ? Math.min(live, duration) : live
}

function MiniPlayerBar({ guildId }: { guildId: string }) {
    const { t } = useTranslation()
    const player = useMusicPlayer(guildId)
    const state = player.state
    const track = state.currentTrack
    const playing = state.isPlaying && !state.isPaused
    const duration = Math.max(0, track?.duration || 0)
    const position = useLivePosition(
        state.position ?? 0,
        duration,
        playing,
        player.lastStateUpdate,
    )
    const [volume, setVolume] = useState<number | null>(null)
    if (!track) return null

    const enabled = player.isConnected && !player.isLoading
    const busy = player.pendingAction !== null
    const disabled = !enabled || busy
    const repeatMode = (state.repeatMode ?? 'off') as RepeatMode
    const shownVolume = volume ?? state.volume ?? 50
    const progress = duration > 0 ? (position / duration) * 100 : 0

    const cycleRepeat = () => {
        const idx = REPEAT_MODES.indexOf(repeatMode)
        player.setRepeatMode?.(REPEAT_MODES[(idx + 1) % REPEAT_MODES.length])
    }
    const commitVolume = () => {
        if (volume === null) return
        player.setVolume?.(volume)
        setVolume(null)
    }

    const iconButton =
        'lucky-focus-visible flex h-9 w-9 items-center justify-center rounded-full text-lucky-text-tertiary transition-colors hover:text-lucky-text-primary disabled:opacity-40'

    return (
        <div
            role='region'
            aria-label={t('miniPlayer.label')}
            className='sticky bottom-0 z-20 border-t border-lucky-border bg-lucky-bg-primary lg:border-t-0'
        >
            <div className='flex w-full items-center gap-3 px-3 py-2 md:px-4 lg:min-h-[72px]'>
                <div className='flex min-w-0 flex-1 items-center gap-3'>
                    <Link
                        to='/music'
                        className='lucky-focus-visible flex min-w-0 items-center gap-3 rounded-md'
                        aria-label={t('miniPlayer.open')}
                    >
                        {track.thumbnail ? (
                            <img
                                src={track.thumbnail}
                                alt=''
                                width='56'
                                height='56'
                                className='h-12 w-12 shrink-0 rounded object-cover lg:h-14 lg:w-14'
                            />
                        ) : (
                            <span className='flex h-12 w-12 shrink-0 items-center justify-center rounded bg-lucky-bg-active text-lucky-brand-text lg:h-14 lg:w-14'>
                                <Music2 className='h-5 w-5' aria-hidden='true' />
                            </span>
                        )}
                        <span className='min-w-0'>
                            <span className='type-body-sm block truncate font-bold text-lucky-text-primary'>
                                {track.title}
                            </span>
                            <span className='type-body-sm block truncate text-lucky-text-tertiary'>
                                {track.author}
                            </span>
                        </span>
                    </Link>
                    {track.id ? (
                        <TrackVote
                            guildId={guildId}
                            trackId={track.id}
                            size='sm'
                        />
                    ) : null}
                </div>

                <div className='flex shrink-0 flex-col items-center gap-1 lg:w-[40%] lg:max-w-[640px]'>
                    <div className='flex items-center gap-1 sm:gap-2'>
                        <button
                            type='button'
                            onClick={() => player.shuffle?.()}
                            disabled={disabled}
                            aria-label={t('miniPlayer.shuffle')}
                            aria-pressed={Boolean(state.shuffled)}
                            className={cn(
                                iconButton,
                                'hidden md:flex',
                                state.shuffled && 'text-lucky-brand-text',
                            )}
                        >
                            <Shuffle className='h-4 w-4' aria-hidden='true' />
                        </button>
                        <button
                            type='button'
                            onClick={() => player.previous?.()}
                            disabled={disabled}
                            aria-label={t('miniPlayer.previous')}
                            className={cn(iconButton, 'hidden sm:flex')}
                        >
                            <SkipBack className='h-4 w-4' aria-hidden='true' />
                        </button>
                        <button
                            type='button'
                            onClick={() =>
                                playing ? player.pause() : player.resume()
                            }
                            disabled={disabled}
                            aria-label={
                                playing
                                    ? t('miniPlayer.pause')
                                    : t('miniPlayer.play')
                            }
                            className='lucky-focus-visible flex h-9 w-9 items-center justify-center rounded-full bg-lucky-text-primary text-lucky-bg-primary transition-transform hover:scale-105 disabled:opacity-40'
                        >
                            {busy ? (
                                <Loader2
                                    className='h-4 w-4 animate-spin'
                                    aria-hidden='true'
                                />
                            ) : playing ? (
                                <Pause
                                    className='h-4 w-4 fill-current'
                                    aria-hidden='true'
                                />
                            ) : (
                                <Play
                                    className='h-4 w-4 fill-current'
                                    aria-hidden='true'
                                />
                            )}
                        </button>
                        <button
                            type='button'
                            onClick={() => player.skip()}
                            disabled={disabled}
                            aria-label={t('miniPlayer.skip')}
                            className={iconButton}
                        >
                            <SkipForward
                                className='h-4 w-4'
                                aria-hidden='true'
                            />
                        </button>
                        <button
                            type='button'
                            onClick={cycleRepeat}
                            disabled={disabled}
                            aria-label={t('miniPlayer.repeat', {
                                mode: t(`ui.music.repeatModes.${repeatMode}`),
                            })}
                            className={cn(
                                iconButton,
                                'hidden md:flex',
                                repeatMode !== 'off' &&
                                    'text-lucky-brand-text',
                            )}
                        >
                            {repeatMode === 'track' ? (
                                <Repeat1
                                    className='h-4 w-4'
                                    aria-hidden='true'
                                />
                            ) : (
                                <Repeat className='h-4 w-4' aria-hidden='true' />
                            )}
                        </button>
                    </div>
                    <div className='hidden w-full items-center gap-2 text-[11px] tabular-nums text-lucky-text-tertiary lg:flex'>
                        <span className='w-10 text-right'>
                            {formatPlaybackTime(position)}
                        </span>
                        <div
                            role='progressbar'
                            aria-label={t('miniPlayer.progress')}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.round(progress)}
                            className='h-1 flex-1 overflow-hidden rounded-full bg-lucky-surface-highlight'
                        >
                            <div
                                className='h-full rounded-full bg-lucky-text-primary'
                                style={{ width: `${progress}%` }}
                            />
                        </div>
                        <span className='w-10'>
                            {duration > 0 ? formatPlaybackTime(duration) : ''}
                        </span>
                    </div>
                </div>

                <div className='hidden flex-1 items-center justify-end gap-2 lg:flex'>
                    <Link
                        to='/music'
                        aria-label={t('miniPlayer.queue')}
                        title={t('miniPlayer.queue')}
                        className={iconButton}
                    >
                        <ListMusic className='h-4 w-4' aria-hidden='true' />
                    </Link>
                    <label className='flex items-center gap-2 text-lucky-text-tertiary'>
                        <Volume2 className='h-4 w-4' aria-hidden='true' />
                        <span className='sr-only'>{t('miniPlayer.volume')}</span>
                        <input
                            type='range'
                            min={0}
                            max={100}
                            value={shownVolume}
                            disabled={disabled}
                            onChange={(e) => setVolume(Number(e.target.value))}
                            onPointerUp={commitVolume}
                            onKeyUp={commitVolume}
                            onBlur={commitVolume}
                            className='lucky-range w-24'
                        />
                    </label>
                </div>
            </div>
        </div>
    )
}
