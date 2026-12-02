import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/services/api'

type Vote = 'like' | 'dislike'

function readVote(data: Record<string, unknown> | undefined): Vote | null {
    const vote = data?.vote
    return vote === 'like' || vote === 'dislike' ? vote : null
}

function readArtist(data: Record<string, unknown> | undefined): string | null {
    const artist = data?.artist
    return typeof artist === 'string' && artist ? artist : null
}

/**
 * The viewer's 👍/👎 on one track, kept in step with the bot. Same rows as
 * the thumbs on the Discord panel: autoplay reads them when this person
 * queues music or is in the call.
 */
function useTrackVote(guildId: string, trackId: string) {
    const { t } = useTranslation()
    const [vote, setVote] = useState<Vote | null>(null)
    const [saving, setSaving] = useState(false)
    const artistRef = useRef<string | null>(null)
    // The server and track the latest answer must belong to, and whether the
    // viewer voted before the first read came back (then that read is stale).
    const identity = `${guildId}:${trackId}`
    const currentRef = useRef(identity)
    const touchedRef = useRef(false)
    // The vote on screen, for a toast action clicked after it changed.
    const voteRef = useRef<Vote | null>(null)
    voteRef.current = vote

    const failToast = useCallback(
        (error: unknown) => {
            const refused = error instanceof Error ? error.message : ''
            toast.error(
                t(
                    refused === 'not_listening'
                        ? 'music.vote.notListening'
                        : 'music.vote.failed',
                ),
            )
        },
        [t],
    )

    useEffect(() => {
        currentRef.current = `${guildId}:${trackId}`
        touchedRef.current = false
        artistRef.current = null
        setVote(null)
        setSaving(false)
        let cancelled = false
        api.music
            .getTrackVote(guildId, trackId)
            .then((res) => {
                if (cancelled || touchedRef.current) return
                if (res.data?.success === false) return
                setVote(readVote(res.data?.data))
                artistRef.current = readArtist(res.data?.data)
            })
            .catch(() => {
                /* no vote shown; voting still works */
            })
        return () => {
            cancelled = true
        }
    }, [guildId, trackId])

    const voteOnArtist = useCallback(
        async (forTrack: string, value: Vote, artist: string) => {
            // The vote changed or the song moved on since the toast showed.
            if (
                currentRef.current !== `${guildId}:${forTrack}` ||
                voteRef.current !== value
            ) {
                return
            }
            try {
                const res = await api.music.setTrackVote(
                    guildId,
                    forTrack,
                    value,
                    true,
                )
                if (res.data?.success === false) {
                    throw new Error(res.data.error ?? 'refused')
                }
                toast.success(
                    t(
                        value === 'like'
                            ? 'music.vote.moreDone'
                            : 'music.vote.lessDone',
                        { artist },
                    ),
                )
            } catch (error) {
                failToast(error)
            }
        },
        [guildId, t, failToast],
    )

    const toggle = useCallback(
        async (pressed: Vote) => {
            if (saving) return
            const forTrack = trackId
            const forIdentity = identity
            const previous = vote
            const next = vote === pressed ? null : pressed
            touchedRef.current = true
            setVote(next)
            setSaving(true)
            try {
                const res = await api.music.setTrackVote(
                    guildId,
                    forTrack,
                    next,
                )
                if (res.data?.success === false) {
                    throw new Error(res.data.error ?? 'refused')
                }
                if (currentRef.current !== forIdentity) return
                const artist = readArtist(res.data?.data) ?? artistRef.current
                artistRef.current = artist
                if (next === null) {
                    toast(t('music.vote.cleared'))
                    return
                }
                // The Discord reply's "More of / Less of {artist}" follow-up.
                toast.success(
                    t(
                        next === 'like'
                            ? 'music.vote.liked'
                            : 'music.vote.disliked',
                    ),
                    artist
                        ? {
                              action: {
                                  label: t(
                                      next === 'like'
                                          ? 'music.vote.moreOf'
                                          : 'music.vote.lessOf',
                                      { artist },
                                  ),
                                  onClick: () => {
                                      void voteOnArtist(forTrack, next, artist)
                                  },
                              },
                          }
                        : undefined,
                )
            } catch (error) {
                if (currentRef.current !== forIdentity) return
                setVote(previous)
                failToast(error)
            } finally {
                if (currentRef.current === forIdentity) setSaving(false)
            }
        },
        [guildId, trackId, identity, vote, saving, t, voteOnArtist, failToast],
    )

    return { vote, saving, toggle }
}

/** 👍/👎 buttons for the track that is playing. */
export default function TrackVote({
    guildId,
    trackId,
    size = 'md',
}: {
    guildId: string
    trackId: string
    size?: 'sm' | 'md'
}) {
    const { t } = useTranslation()
    const { vote, saving, toggle } = useTrackVote(guildId, trackId)
    const box = size === 'sm' ? 'h-9 w-9' : 'h-10 w-10'
    const icon = 'h-4 w-4'

    const base = `lucky-focus-visible ${box} flex shrink-0 items-center justify-center rounded-full transition-colors disabled:cursor-wait`
    const idle =
        'text-lucky-text-secondary hover:bg-lucky-bg-tertiary hover:text-lucky-text-primary'

    return (
        <div
            role='group'
            aria-label={t('music.vote.group')}
            className='flex shrink-0 items-center gap-1'
        >
            <button
                type='button'
                onClick={() => void toggle('like')}
                disabled={saving}
                aria-pressed={vote === 'like'}
                aria-label={t('music.vote.like')}
                title={t('music.vote.like')}
                className={`${base} ${
                    vote === 'like'
                        ? 'bg-lucky-brand/20 text-lucky-brand-text ring-1 ring-lucky-brand/40'
                        : idle
                }`}
            >
                <ThumbsUp
                    className={`${icon} ${vote === 'like' ? 'fill-current' : ''}`}
                    aria-hidden='true'
                />
            </button>
            <button
                type='button'
                onClick={() => void toggle('dislike')}
                disabled={saving}
                aria-pressed={vote === 'dislike'}
                aria-label={t('music.vote.dislike')}
                title={t('music.vote.dislike')}
                className={`${base} ${
                    vote === 'dislike'
                        ? 'bg-lucky-error/10 text-lucky-error-text ring-1 ring-lucky-error/30'
                        : idle
                }`}
            >
                <ThumbsDown
                    className={`${icon} ${vote === 'dislike' ? 'fill-current' : ''}`}
                    aria-hidden='true'
                />
            </button>
        </div>
    )
}
