import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import {
    Music2,
    Wifi,
    WifiOff,
    Play,
    Pause,
    SkipBack,
    SkipForward,
    Shuffle,
    Repeat,
    Repeat1,
    Loader2,
    AlertCircle,
    ChevronDown,
    SlidersHorizontal,
} from 'lucide-react'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { useMusicPlayer } from '@/hooks/useMusicPlayer'
import SearchBar from '@/components/Music/SearchBar'
import ImportPlaylist from '@/components/Music/ImportPlaylist'
import QueueList from '@/components/Music/QueueList'
import AutoplayGenres from '@/components/Music/AutoplayGenres'
import AutoplayTelemetry from '@/components/Music/AutoplayTelemetry'
import EmptyState from '@/components/ui/EmptyState'
import Skeleton from '@/components/ui/Skeleton'
import type { QueueState } from '@/types'
import { whyPlayedText } from '@/components/Music/whyPlayed'
import TrackVote from '@/components/Music/TrackVote'
import { formatPlaybackTime } from '@/lib/playbackTime'
import TrackCover from '@/components/Music/TrackCover'
import VolumeControl from '@/components/Music/VolumeControl'
import TasteTipCard from '@/components/Music/TasteTipCard'
import type { MusicActionKey } from '@/hooks/useMusicPlayer'
import { useCoverColor } from '@/hooks/useCoverColor'

export default function MusicPage() {
    const { t } = useTranslation()
    const { selectedGuild } = useGuildSelection()
    const [searchParams, setSearchParams] = useSearchParams()
    const initialQuery = searchParams.get('q') ?? ''
    // ?play=1 queues the song, ?play=now plays it right away.
    const playParam = searchParams.get('play')
    const autoPlay = playParam === '1' || playParam === 'now'
    const autoPlayNow = playParam === 'now'
    // A song picked in the header search plays once; drop the flag so a
    // reload or going back does not queue it again.
    const clearAutoPlay = useCallback(() => {
        setSearchParams({}, { replace: true })
    }, [setSearchParams])
    const guildId = selectedGuild?.id
    const player = useMusicPlayer(guildId)
    const controlsEnabled = player.isConnected && !player.isLoading

    const handlePlayPause = useCallback(() => {
        if (!player.isConnected || player.isLoading) return
        if (player.state.isPlaying) player.pause()
        else player.resume()
    }, [player])

    const handleRepeatCycle = useCallback(() => {
        if (!player.isConnected || player.isLoading) return
        const modes: Array<'off' | 'track' | 'queue' | 'autoplay'> = [
            'off',
            'track',
            'queue',
            'autoplay',
        ]
        const idx = modes.indexOf(player.state.repeatMode)
        player.setRepeatMode(modes[(idx + 1) % modes.length])
    }, [player])

    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if ((e.target as HTMLElement).tagName === 'INPUT') return
            if (e.key === ' ' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault()
                handlePlayPause()
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [handlePlayPause])

    if (!selectedGuild) {
        return (
            <EmptyState
                headingLevel='h1'
                icon={<Music2 className='h-10 w-10' aria-hidden='true' />}
                title={t('music.noServerSelected')}
                description={t('music.selectServerToControlMusic')}
            />
        )
    }

    const queueList = (
        <QueueList
            tracks={player.state.tracks}
            isLoading={player.lastStateUpdate === null}
            disabled={!controlsEnabled}
            onRemove={(i) => {
                if (!controlsEnabled) return
                player.removeTrack(i)
            }}
            onMove={(from, to) => {
                if (!controlsEnabled) return
                player.moveTrack(from, to)
            }}
            onClear={() => {
                if (!controlsEnabled) return
                player.clearQueue()
            }}
        />
    )

    return (
        <div className='grid grid-cols-1 items-start gap-6 pb-8 xl:grid-cols-[minmax(0,1fr)_23rem]'>
            <div className='min-w-0 space-y-6'>
                <h1 className='sr-only'>{t('music.musicPlayer')}</h1>
                <NowPlayingHero
                    guildId={guildId}
                    state={player.state}
                    lastStateUpdate={player.lastStateUpdate}
                    controlsEnabled={controlsEnabled}
                    pendingAction={player.pendingAction}
                    connected={player.isConnected}
                    onPlayPause={handlePlayPause}
                    onPrevious={() => {
                        if (controlsEnabled) player.previous()
                    }}
                    onSkip={() => {
                        if (controlsEnabled) player.skip()
                    }}
                    onShuffle={() => {
                        if (controlsEnabled) player.shuffle()
                    }}
                    onRepeatCycle={handleRepeatCycle}
                    onVolumeChange={(v) => {
                        if (controlsEnabled) player.setVolume(v)
                    }}
                />

                {player.error && (
                    <div
                        className='type-body-sm text-lucky-error-text bg-lucky-error/10 border border-lucky-error/20 rounded-lg p-3 flex items-start gap-3'
                        role='alert'
                    >
                        <AlertCircle
                            className='h-4 w-4 shrink-0 mt-0.5'
                            aria-hidden='true'
                        />
                        <span className='flex-1'>{player.error}</span>
                        <button
                            type='button'
                            onClick={() => player.clearError()}
                            className='shrink-0 type-meta text-lucky-error-text/80 hover:text-lucky-error-text underline'
                        >
                            {t('music.dismissError')}
                        </button>
                    </div>
                )}

                {guildId && <TasteTipCard guildId={guildId} />}

                <div className='grid grid-cols-1 gap-4 sm:gap-6 2xl:grid-cols-2'>
                    <SearchBar
                        key={initialQuery}
                        initialQuery={initialQuery}
                        autoPlay={autoPlay}
                        autoPlayNow={autoPlayNow}
                        onAutoPlayed={clearAutoPlay}
                        disabled={!controlsEnabled}
                        onPlay={async (q, now) => {
                            if (!controlsEnabled) {
                                throw new Error(t('music.playerNotConnected'))
                            }
                            // The reason shows in the error banner; this only picks the toast.
                            if (!(await player.play(q, undefined, now)))
                                throw new Error('command failed')
                        }}
                    />
                    <ImportPlaylist
                        disabled={!controlsEnabled}
                        onImport={async (url) => {
                            if (!controlsEnabled) {
                                throw new Error(t('music.playerNotConnected'))
                            }
                            // The reason shows in the error banner; this only picks the toast.
                            if (!(await player.importPlaylist(url)))
                                throw new Error('command failed')
                        }}
                    />
                </div>

                {guildId && (
                    <details className='group surface-panel border border-lucky-border'>
                        <summary className='flex min-h-[56px] cursor-pointer list-none items-center gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus sm:px-5 [&::-webkit-details-marker]:hidden'>
                            <span
                                className='flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-lucky-brand/15 text-lucky-brand-text'
                                aria-hidden='true'
                            >
                                <SlidersHorizontal className='h-4 w-4' />
                            </span>
                            <span className='min-w-0 flex-1'>
                                <span className='type-title block text-lucky-text-primary'>
                                    {t('music.autoplaySettings')}
                                </span>
                                <span className='type-body-sm block truncate text-lucky-text-tertiary'>
                                    {t('music.autoplaySettingsHint')}
                                </span>
                            </span>
                            <ChevronDown
                                className='h-4 w-4 shrink-0 text-lucky-text-tertiary transition-transform group-open:rotate-180'
                                aria-hidden='true'
                            />
                        </summary>
                        <div className='space-y-4 border-t border-lucky-border p-3 sm:space-y-6 sm:p-4'>
                            <AutoplayGenres guildId={guildId} />
                            <AutoplayTelemetry guildId={guildId} />
                        </div>
                    </details>
                )}
            </div>
            <aside className='min-w-0 xl:sticky xl:top-0'>{queueList}</aside>
        </div>
    )
}

/**
 * Progress is stale when no SSE/REST state or heartbeat arrives this long.
 * Server heartbeat is 30s (stateRoutes stream); 1.5x that misses one ping.
 */
const STALE_AFTER_MS = 45_000

function NowPlayingHero({
    guildId,
    state,
    lastStateUpdate,
    controlsEnabled,
    pendingAction,
    connected,
    onPlayPause,
    onPrevious,
    onSkip,
    onShuffle,
    onRepeatCycle,
    onVolumeChange,
}: {
    guildId: string | undefined
    state: QueueState
    lastStateUpdate: number | null
    controlsEnabled: boolean
    pendingAction: MusicActionKey | null
    connected: boolean
    onPlayPause: () => void
    onPrevious: () => void
    onSkip: () => void
    onShuffle: () => void
    onRepeatCycle: () => void
    onVolumeChange: (v: number) => void
}) {
    const { t } = useTranslation()
    const currentTrack = state.currentTrack ?? state.tracks[0]
    const currentWhy = currentTrack ? whyPlayedText(t, currentTrack) : null
    const busy = Boolean(pendingAction)
    const [now, setNow] = useState(() => Date.now())
    const band = useCoverColor(
        currentTrack?.thumbnail,
        currentTrack?.url,
        currentTrack?.title ?? state.voiceChannelName ?? 'lucky',
    )

    useEffect(() => {
        if (!state.isPlaying) return
        const id = window.setInterval(() => setNow(Date.now()), 1000)
        return () => window.clearInterval(id)
    }, [state.isPlaying])

    const isStale =
        state.isPlaying &&
        lastStateUpdate !== null &&
        now - lastStateUpdate > STALE_AFTER_MS

    const channelLine = (
        <div className='flex flex-wrap items-center justify-between gap-3'>
            <p className='type-body-sm font-semibold text-lucky-text-primary'>
                {state.voiceChannelName
                    ? t('music.connectedToVoiceChannel', {
                          channel: state.voiceChannelName,
                      })
                    : t('music.notConnectedToVoiceChannel')}
            </p>
            <ConnectionBadge connected={connected} />
        </div>
    )

    // No SSE/REST payload has arrived yet for this guild: render a skeleton
    // instead of "nothing playing" so a real track loading in doesn't flash
    // as an empty player first.
    if (lastStateUpdate === null) {
        return (
            <section
                data-testid='now-playing-skeleton'
                className='rounded-xl bg-lucky-bg-tertiary p-5 sm:p-6'
            >
                <div className='flex flex-col gap-5 sm:flex-row sm:items-end'>
                    <Skeleton className='aspect-square w-40 rounded-lg sm:w-52' />
                    <div className='flex-1 space-y-3'>
                        <Skeleton className='h-3 w-24' />
                        <Skeleton className='h-10 w-3/4' />
                        <Skeleton className='h-4 w-1/2' />
                    </div>
                </div>
            </section>
        )
    }

    if (!currentTrack) {
        return (
            <section className='overflow-hidden rounded-xl bg-lucky-bg-tertiary'>
                <div className='px-5 pt-5 sm:px-6'>{channelLine}</div>
                <EmptyState
                    bare
                    icon={<Music2 className='h-10 w-10' aria-hidden='true' />}
                    title={t('music.nothingPlaying')}
                    description={t('music.searchOrImportToGetStarted')}
                />
            </section>
        )
    }

    // The bot reports both in milliseconds (durationMS and streamTime).
    const duration = Math.max(0, currentTrack.duration || 0)
    const position = Math.min(
        Math.max(0, state.position || 0),
        duration || Infinity,
    )
    const progress = duration > 0 ? (position / duration) * 100 : 0
    const playBusy = pendingAction === 'pause' || pendingAction === 'resume'

    return (
        <section
            aria-labelledby='now-playing-title'
            className='overflow-hidden rounded-xl bg-lucky-bg-tertiary'
        >
            <div
                data-testid='now-playing-band'
                className='space-y-5 px-5 pb-6 pt-5 transition-colors duration-500 sm:px-6'
                style={{ backgroundColor: band }}
            >
                {channelLine}
                <div className='flex flex-col gap-5 sm:flex-row sm:items-end sm:gap-6'>
                    <div className='aspect-square w-40 shrink-0 overflow-hidden rounded-lg bg-lucky-bg-active shadow-[0_8px_24px_rgb(0_0_0/0.4)] sm:w-48 lg:w-52'>
                        <TrackCover
                            thumbnail={currentTrack.thumbnail}
                            url={currentTrack.url}
                            size='fill'
                        />
                    </div>
                    <div className='min-w-0 flex-1'>
                        <p className='mb-1.5 type-body-sm font-semibold text-lucky-text-primary'>
                            {t('music.nowPlaying')}
                        </p>
                        <h2
                            id='now-playing-title'
                            className='type-display line-clamp-2 text-lucky-text-primary'
                        >
                            {currentTrack.title || t('music.unknown')}
                        </h2>
                        <p className='mt-2 type-body-lg font-bold text-lucky-text-primary'>
                            {currentTrack.author || t('music.unknown')}
                        </p>
                        {currentWhy ? (
                            <p className='mt-1 type-body-sm line-clamp-2 text-lucky-text-secondary'>
                                {currentWhy}
                            </p>
                        ) : null}
                    </div>
                </div>
            </div>

            <div className='space-y-4 px-5 py-5 sm:px-6'>
                <div className='flex flex-wrap items-center gap-x-5 gap-y-4'>
                    <button
                        type='button'
                        onClick={onPlayPause}
                        disabled={!controlsEnabled}
                        className='flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-lucky-brand text-lucky-bg-primary transition-transform hover:scale-105 hover:bg-lucky-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus focus-visible:ring-offset-2 focus-visible:ring-offset-lucky-bg-tertiary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100'
                        aria-label={
                            state.isPlaying ? t('music.pause') : t('music.play')
                        }
                        aria-busy={playBusy}
                    >
                        {playBusy ? (
                            <Loader2 className='h-6 w-6 animate-spin' />
                        ) : state.isPlaying ? (
                            <Pause className='h-6 w-6' fill='currentColor' />
                        ) : (
                            <Play className='h-6 w-6' fill='currentColor' />
                        )}
                    </button>
                    <div
                        className='flex items-center gap-1'
                        role='toolbar'
                        aria-label={t('music.musicPlayer')}
                        aria-disabled={!controlsEnabled}
                    >
                        <ControlButton
                            icon={
                                busy && pendingAction === 'shuffle' ? (
                                    <Loader2 className='h-5 w-5 animate-spin' />
                                ) : (
                                    <Shuffle className='h-5 w-5' />
                                )
                            }
                            onClick={onShuffle}
                            active={state.shuffled}
                            disabled={!controlsEnabled}
                            aria-label={t('music.shuffle')}
                        />
                        <ControlButton
                            icon={
                                busy && pendingAction === 'previous' ? (
                                    <Loader2 className='h-5 w-5 animate-spin' />
                                ) : (
                                    <SkipBack className='h-5 w-5' />
                                )
                            }
                            onClick={onPrevious}
                            disabled={!controlsEnabled}
                            aria-label={t('music.previousTrack')}
                        />
                        <ControlButton
                            icon={
                                busy && pendingAction === 'skip' ? (
                                    <Loader2 className='h-5 w-5 animate-spin' />
                                ) : (
                                    <SkipForward className='h-5 w-5' />
                                )
                            }
                            onClick={onSkip}
                            disabled={!controlsEnabled}
                            aria-label={t('music.nextTrack')}
                        />
                        <ControlButton
                            icon={
                                busy && pendingAction === 'repeat' ? (
                                    <Loader2 className='h-5 w-5 animate-spin' />
                                ) : (
                                    getRepeatIcon(state.repeatMode)
                                )
                            }
                            onClick={onRepeatCycle}
                            active={state.repeatMode !== 'off'}
                            disabled={!controlsEnabled}
                            aria-label={t('music.repeatMode', {
                                mode: state.repeatMode,
                            })}
                        />
                    </div>
                    {guildId && state.currentTrack?.id ? (
                        <TrackVote
                            guildId={guildId}
                            trackId={state.currentTrack.id}
                        />
                    ) : null}
                    <div className='w-full sm:ml-auto sm:w-56'>
                        <VolumeControl
                            volume={state.volume ?? 50}
                            disabled={!controlsEnabled}
                            onChange={onVolumeChange}
                        />
                    </div>
                </div>

                <div>
                    <div
                        className={`h-1 overflow-hidden rounded-full bg-lucky-bg-active ${
                            isStale ? 'opacity-50' : ''
                        }`}
                    >
                        <div
                            className={`h-full rounded-full ${
                                isStale
                                    ? 'bg-lucky-warning'
                                    : 'bg-lucky-text-primary'
                            }`}
                            style={{ width: `${progress}%` }}
                        />
                    </div>
                    <div className='relative mt-2 flex justify-between type-body-sm tabular-nums text-lucky-text-tertiary'>
                        <span>{formatPlaybackTime(position)}</span>
                        {isStale ? (
                            <span
                                role='status'
                                className='pointer-events-none absolute left-1/2 -translate-x-1/2 text-lucky-warning'
                            >
                                {t('music.progressMayBeOutdated')}
                            </span>
                        ) : null}
                        <span>{formatPlaybackTime(duration)}</span>
                    </div>
                </div>

                {!controlsEnabled && (
                    <p className='type-meta text-lucky-text-tertiary'>
                        {busy
                            ? t('music.commandInProgress')
                            : t('music.notConnectedToVoiceChannel')}
                    </p>
                )}
            </div>
        </section>
    )
}

function ControlButton({
    icon,
    onClick,
    active = false,
    disabled = false,
    ...props
}: {
    icon: React.ReactNode
    onClick: () => void
    active?: boolean
    disabled?: boolean
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
    return (
        <button
            onClick={onClick}
            disabled={disabled}
            type='button'
            aria-pressed={active || undefined}
            className={`relative flex h-11 w-11 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                active
                    ? 'text-lucky-brand-text after:absolute after:bottom-1 after:h-1 after:w-1 after:rounded-full after:bg-lucky-brand-text'
                    : 'text-lucky-text-secondary hover:bg-lucky-bg-active hover:text-lucky-text-primary'
            } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus`}
            {...props}
        >
            {icon}
        </button>
    )
}

function getRepeatIcon(mode: 'off' | 'track' | 'queue' | 'autoplay') {
    switch (mode) {
        case 'track':
            return <Repeat1 className='h-5 w-5' />
        case 'queue':
            return <Repeat className='h-5 w-5' />
        case 'autoplay':
            return <Music2 className='h-5 w-5' />
        default:
            return <Repeat className='h-5 w-5' />
    }
}

function ConnectionBadge({ connected }: { connected: boolean }) {
    const { t } = useTranslation()
    return (
        <div
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full type-meta shrink-0 border transition-colors ${
                connected
                    ? 'bg-lucky-success/10 text-lucky-success border-lucky-success/20'
                    : 'bg-lucky-warning/10 text-lucky-warning border-lucky-warning/20'
            }`}
            role='status'
            aria-label={
                connected
                    ? t('music.connectedToLiveUpdates')
                    : t('music.reconnectingToLiveUpdates')
            }
        >
            {connected ? (
                <Wifi className='h-3 w-3' aria-hidden='true' />
            ) : (
                <WifiOff className='h-3 w-3' aria-hidden='true' />
            )}
            <span className='hidden sm:inline'>
                {connected ? t('music.connected') : t('music.reconnecting')}
            </span>
        </div>
    )
}
