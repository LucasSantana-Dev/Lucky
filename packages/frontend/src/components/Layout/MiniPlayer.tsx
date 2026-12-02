import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Loader2, Music2, Pause, Play, SkipForward } from 'lucide-react'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { useMusicPlayer } from '@/hooks/useMusicPlayer'
import TrackVote from '@/components/Music/TrackVote'

/**
 * Player bar pinned to the bottom of every dashboard page except /music,
 * which has the full player. Shows what is playing in the selected server
 * and the two controls people reach for most: play/pause and skip.
 */
export default function MiniPlayer() {
    const { selectedGuild } = useGuildSelection()
    if (!selectedGuild) return null
    return <MiniPlayerBar guildId={selectedGuild.id} />
}

function MiniPlayerBar({ guildId }: { guildId: string }) {
    const { t } = useTranslation()
    const player = useMusicPlayer(guildId)
    const track = player.state.currentTrack
    if (!track) return null

    const enabled = player.isConnected && !player.isLoading
    const busy = player.pendingAction !== null
    const playing = player.state.isPlaying && !player.state.isPaused

    return (
        <div
            role='region'
            aria-label={t('miniPlayer.label')}
            className='sticky bottom-0 z-20 border-t border-lucky-border bg-lucky-bg-secondary'
        >
            <div className='mx-auto flex w-full max-w-[1400px] items-center gap-3 px-4 py-2.5 md:px-6'>
                <Link
                    to='/music'
                    className='lucky-focus-visible flex min-w-0 flex-1 items-center gap-3 rounded-md'
                    aria-label={t('miniPlayer.open')}
                >
                    {track.thumbnail ? (
                        <img
                            src={track.thumbnail}
                            alt=''
                            width='40'
                            height='40'
                            className='h-10 w-10 shrink-0 rounded object-cover'
                        />
                    ) : (
                        <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded bg-lucky-bg-active text-lucky-brand-text'>
                            <Music2 className='h-4 w-4' aria-hidden='true' />
                        </span>
                    )}
                    <span className='min-w-0'>
                        <span className='type-body-sm block truncate font-semibold text-lucky-text-primary'>
                            {track.title}
                        </span>
                        <span className='type-body-sm block truncate text-lucky-text-tertiary'>
                            {track.author}
                        </span>
                    </span>
                </Link>
                <div className='flex shrink-0 items-center gap-1.5'>
                    {track.id ? (
                        <TrackVote
                            guildId={guildId}
                            trackId={track.id}
                            size='sm'
                        />
                    ) : null}
                    <button
                        type='button'
                        onClick={() =>
                            playing ? player.pause() : player.resume()
                        }
                        disabled={!enabled || busy}
                        aria-label={
                            playing
                                ? t('miniPlayer.pause')
                                : t('miniPlayer.play')
                        }
                        className='lucky-focus-visible flex h-9 w-9 items-center justify-center rounded-full bg-lucky-text-primary text-lucky-bg-primary transition-opacity hover:opacity-90 disabled:opacity-40'
                    >
                        {busy ? (
                            <Loader2
                                className='h-4 w-4 animate-spin'
                                aria-hidden='true'
                            />
                        ) : playing ? (
                            <Pause className='h-4 w-4' aria-hidden='true' />
                        ) : (
                            <Play className='h-4 w-4' aria-hidden='true' />
                        )}
                    </button>
                    <button
                        type='button'
                        onClick={() => player.skip()}
                        disabled={!enabled || busy}
                        aria-label={t('miniPlayer.skip')}
                        className='lucky-focus-visible flex h-9 w-9 items-center justify-center rounded-full text-lucky-text-secondary transition-colors hover:bg-lucky-bg-tertiary hover:text-lucky-text-primary disabled:opacity-40'
                    >
                        <SkipForward className='h-4 w-4' aria-hidden='true' />
                    </button>
                </div>
            </div>
        </div>
    )
}
