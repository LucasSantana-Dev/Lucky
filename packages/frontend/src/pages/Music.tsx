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
    Volume2,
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
import ForumThreadCta from '@/components/Music/ForumThreadCta'
import EmptyState from '@/components/ui/EmptyState'
import Skeleton from '@/components/ui/Skeleton'
import type { QueueState } from '@/types'
import { whyPlayedText } from '@/components/Music/whyPlayed'
import TrackVote from '@/components/Music/TrackVote'
import TasteTipCard from '@/components/Music/TasteTipCard'
import type { MusicActionKey } from '@/hooks/useMusicPlayer'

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

    return (
        <div className='space-y-8 px-1 sm:px-0 pb-8'>
            <header className='flex items-center justify-between gap-3'>
                <div className='flex items-center gap-3 min-w-0'>
                    <Music2
                        className='h-6 w-6 sm:h-7 sm:w-7 text-lucky-brand-text shrink-0'
                        aria-hidden='true'
                    />
                    <div className='min-w-0'>
                        <h1 className='type-h1 text-lucky-text-primary truncate'>
                            {t('music.musicPlayer')}
                        </h1>
                        <p className='type-body-sm text-lucky-text-secondary truncate'>
                            {player.state.voiceChannelName
                                ? t('music.connectedToVoiceChannel', {
                                      channel: player.state.voiceChannelName,
                                  })
                                : t('music.notConnectedToVoiceChannel')}
                        </p>
                    </div>
                </div>
                <div className='flex items-center gap-3 shrink-0'>
                    {guildId && (
                        <ForumThreadCta guildId={guildId} slug='music' />
                    )}
                    <ConnectionBadge connected={player.isConnected} />
                </div>
            </header>

            {guildId && <TasteTipCard guildId={guildId} />}

            <div className='grid grid-cols-1 lg:grid-cols-5 gap-4 sm:gap-6 items-start'>
                <div className='lg:col-span-3'>
                    <NowPlayingHero
                        guildId={guildId}
                        state={player.state}
                        lastStateUpdate={player.lastStateUpdate}
                        controlsEnabled={controlsEnabled}
                        pendingAction={player.pendingAction}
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
                </div>
                <div className='lg:col-span-2'>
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
                </div>
            </div>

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

            <div className='grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6'>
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

    useEffect(() => {
        if (!state.isPlaying) return
        const id = window.setInterval(() => setNow(Date.now()), 1000)
        return () => window.clearInterval(id)
    }, [state.isPlaying])

    const isStale =
        state.isPlaying &&
        lastStateUpdate !== null &&
        now - lastStateUpdate > STALE_AFTER_MS

    // No SSE/REST payload has arrived yet for this guild: render a skeleton
    // instead of "nothing playing" so a real track loading in doesn't flash
    // as an empty player first.
    if (lastStateUpdate === null) {
        return (
            <div
                data-testid='now-playing-skeleton'
                className='surface-panel rounded-xl p-4 sm:p-6 border border-lucky-border'
            >
                <div className='grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 items-start'>
                    <Skeleton className='sm:col-span-1 aspect-square w-full rounded-lg' />
                    <div className='sm:col-span-2 space-y-3'>
                        <Skeleton className='h-3 w-24' />
                        <Skeleton className='h-6 w-3/4' />
                        <Skeleton className='h-4 w-1/2' />
                        <Skeleton className='h-1 w-full mt-4' />
                    </div>
                </div>
            </div>
        )
    }

    if (!currentTrack) {
        return (
            <div className='surface-panel rounded-xl border border-lucky-border overflow-hidden'>
                <EmptyState
                    bare
                    icon={<Music2 className='h-10 w-10' aria-hidden='true' />}
                    title={t('music.nothingPlaying')}
                    description={t('music.searchOrImportToGetStarted')}
                />
            </div>
        )
    }

    const duration = currentTrack.duration || 0
    const position = state.position || 0
    const progress = duration > 0 ? (position / duration) * 100 : 0

    return (
        <div className='surface-panel rounded-xl overflow-hidden border border-lucky-border'>
            <div className='p-4 sm:p-6'>
                <div className='grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 items-start'>
                    <div className='sm:col-span-1'>
                        <div className='w-full aspect-square rounded-lg bg-lucky-bg-active border border-lucky-border overflow-hidden flex items-center justify-center'>
                            {currentTrack.thumbnail ? (
                                <img
                                    src={currentTrack.thumbnail}
                                    alt={currentTrack.title}
                                    className='w-full h-full object-cover'
                                />
                            ) : (
                                <Music2 className='h-12 w-12 text-lucky-text-tertiary' />
                            )}
                        </div>
                    </div>

                    <div className='sm:col-span-2 flex flex-col justify-between'>
                        <div>
                            <div className='flex items-center justify-between gap-2 mb-2'>
                                <p className='type-meta text-lucky-text-tertiary uppercase tracking-wide font-semibold'>
                                    {t('music.nowPlaying')}
                                </p>
                                {guildId && state.currentTrack?.id ? (
                                    <TrackVote
                                        guildId={guildId}
                                        trackId={state.currentTrack.id}
                                    />
                                ) : null}
                            </div>
                            <h2 className='type-h2 text-lucky-text-primary mb-1 line-clamp-2'>
                                {currentTrack.title || t('music.unknown')}
                            </h2>
                            <p className='type-body text-lucky-text-secondary mb-1'>
                                {currentTrack.author || t('music.unknown')}
                            </p>
                            {currentWhy ? (
                                <p className='type-body-sm text-lucky-text-tertiary mb-4 line-clamp-2'>
                                    {currentWhy}
                                </p>
                            ) : (
                                <div className='mb-4' />
                            )}
                        </div>

                        <div>
                            <div className='flex items-center gap-2 mb-3'>
                                <div
                                    className={`flex-1 h-1 bg-lucky-bg-active rounded-full overflow-hidden ${
                                        isStale ? 'opacity-50' : ''
                                    }`}
                                >
                                    <div
                                        className={`h-full rounded-full ${
                                            isStale
                                                ? 'bg-lucky-warning'
                                                : 'bg-lucky-brand'
                                        }`}
                                        style={{ width: `${progress}%` }}
                                    />
                                </div>
                            </div>
                            {}
                            <div className='relative flex justify-between type-body-sm text-lucky-text-tertiary'>
                                <span>{formatSeconds(position)}</span>
                                {isStale ? (
                                    <span
                                        role='status'
                                        className='pointer-events-none absolute left-1/2 -translate-x-1/2 text-lucky-warning'
                                    >
                                        {t('music.progressMayBeOutdated')}
                                    </span>
                                ) : null}
                                <span>{formatSeconds(duration)}</span>
                            </div>
                        </div>
                    </div>
                </div>

                <div className='mt-6 space-y-4'>
                    <div className='flex items-center gap-2'>
                        <Volume2
                            className='h-4 w-4 text-lucky-text-tertiary flex-shrink-0'
                            aria-hidden='true'
                        />
                        <input
                            type='range'
                            min='0'
                            max='100'
                            value={state.volume ?? 50}
                            onChange={(e) =>
                                onVolumeChange(parseInt(e.target.value, 10))
                            }
                            disabled={!controlsEnabled}
                            className='flex-1 h-1 bg-lucky-bg-active rounded-full appearance-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed'
                            aria-label={t('music.volume')}
                        />
                    </div>

                    <div
                        className='flex justify-center gap-2'
                        role='toolbar'
                        aria-label={t('music.musicPlayer')}
                        aria-disabled={!controlsEnabled}
                    >
                        <ControlButton
                            icon={
                                busy && pendingAction === 'shuffle' ? (
                                    <Loader2 className='h-4 w-4 animate-spin' />
                                ) : (
                                    <Shuffle className='h-4 w-4' />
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
                        <button
                            onClick={onPlayPause}
                            disabled={!controlsEnabled}
                            className='h-12 w-12 rounded-full bg-lucky-brand text-lucky-bg-primary flex items-center justify-center hover:bg-lucky-brand-strong transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus focus-visible:ring-offset-2 focus-visible:ring-offset-lucky-surface-panel disabled:opacity-40 disabled:cursor-not-allowed'
                            aria-label={
                                state.isPlaying
                                    ? t('music.pause')
                                    : t('music.play')
                            }
                            aria-busy={
                                pendingAction === 'pause' ||
                                pendingAction === 'resume'
                            }
                        >
                            {pendingAction === 'pause' ||
                            pendingAction === 'resume' ? (
                                <Loader2 className='h-5 w-5 animate-spin' />
                            ) : state.isPlaying ? (
                                <Pause className='h-5 w-5' />
                            ) : (
                                <Play className='h-5 w-5' />
                            )}
                        </button>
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
                                    <Loader2 className='h-4 w-4 animate-spin' />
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
                    {!controlsEnabled && (
                        <p className='type-meta text-center text-lucky-text-tertiary'>
                            {busy
                                ? t('music.commandInProgress')
                                : t('music.notConnectedToVoiceChannel')}
                        </p>
                    )}
                </div>
            </div>
        </div>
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
            className={`h-10 w-10 rounded-lg flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                active
                    ? 'bg-lucky-brand text-lucky-bg-primary'
                    : 'bg-lucky-bg-active text-lucky-text-secondary hover:bg-lucky-bg-active hover:text-lucky-text-primary'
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
            return <Repeat1 className='h-4 w-4' />
        case 'queue':
            return <Repeat className='h-4 w-4' />
        case 'autoplay':
            return <Music2 className='h-4 w-4' />
        default:
            return <Repeat className='h-4 w-4 opacity-50' />
    }
}

function formatSeconds(seconds: number): string {
    const mins = Math.floor(seconds / 60)
    const secs = Math.floor(seconds % 60)
    return `${mins}:${secs.toString().padStart(2, '0')}`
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
