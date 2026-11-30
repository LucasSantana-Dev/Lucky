import { memo, useState, useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Play, Search } from 'lucide-react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import { TrackSuggestionList } from '@/components/Music/TrackSuggestions'
import { useTrackCombobox } from '@/hooks/useTrackCombobox'
import type { TrackSuggestion } from '@/types'

interface SearchBarProps {
    /** `now` skips what is playing instead of queueing. */
    onPlay: (query: string, now?: boolean) => Promise<void>
    disabled?: boolean
    /** Prefilled from the header search (?q=), focused so Enter queues it. */
    initialQuery?: string
    /**
     * Queue initialQuery as soon as the player is ready, for a song picked
     * from the header suggestions (?play=1). Called once it was sent.
     */
    autoPlay?: boolean
    /** With autoPlay, play it right away instead (?play=now). */
    autoPlayNow?: boolean
    onAutoPlayed?: () => void
}

export default memo(function SearchBar({
    onPlay,
    disabled = false,
    initialQuery = '',
    autoPlay = false,
    autoPlayNow = false,
    onAutoPlayed,
}: SearchBarProps) {
    const { t } = useTranslation()
    const [query, setQuery] = useState(initialQuery)
    const [isSearching, setIsSearching] = useState(false)

    const play = useCallback(
        async (playQuery: string, label?: string, now = false) => {
            if (!playQuery.trim() || disabled) return
            setIsSearching(true)
            try {
                if (now) await onPlay(playQuery.trim(), true)
                else await onPlay(playQuery.trim())
                toast.success(
                    now
                        ? label
                            ? t('trackSuggestions.playingNow', { title: label })
                            : t('trackSuggestions.playingNowPlain')
                        : label
                          ? t('trackSuggestions.queued', { title: label })
                          : t('ui.music.trackAdded'),
                )
                setQuery('')
            } catch {
                toast.error(t('ui.music.playFailed'))
            } finally {
                setIsSearching(false)
            }
        },
        [onPlay, disabled, t],
    )

    const onPick = useCallback(
        (track: TrackSuggestion, now: boolean) => {
            setQuery(`${track.title} ${track.artist}`)
            void play(track.url, `${track.title}, ${track.artist}`, now)
        },
        [play],
    )

    const combobox = useTrackCombobox({
        query,
        onPick,
        disabled: disabled || isSearching,
    })

    const autoPlayed = useRef(false)
    useEffect(() => {
        if (!autoPlay || disabled || autoPlayed.current || !initialQuery) return
        autoPlayed.current = true
        void play(initialQuery, undefined, autoPlayNow).finally(() =>
            onAutoPlayed?.(),
        )
    }, [autoPlay, autoPlayNow, disabled, initialQuery, play, onAutoPlayed])

    return (
        <Card className='p-4 sm:p-6'>
            <div className='flex items-center gap-2 mb-3 sm:mb-4'>
                <Search
                    className='h-5 w-5 text-primary shrink-0'
                    aria-hidden='true'
                />
                <h3 className='type-title text-lucky-text-primary'>
                    {t('ui.music.searchTitle')}
                </h3>
            </div>
            <p className='type-body-sm text-lucky-text-secondary mb-3 sm:mb-4'>
                {t('music.searchDescription')}
            </p>
            <form
                className='flex flex-col sm:flex-row gap-2'
                onSubmit={(e) => {
                    e.preventDefault()
                    combobox.close()
                    void play(query)
                }}
                role='search'
                aria-label={t('ui.music.searchFormLabel')}
            >
                <div className='relative flex-1'>
                    <Input
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value)
                            combobox.onType()
                        }}
                        placeholder={t('ui.music.searchPlaceholder')}
                        className='h-10 sm:h-9'
                        aria-label={t('ui.music.searchQueryLabel')}
                        autoComplete='off'
                        enterKeyHint='search'
                        {...combobox.inputProps}
                    />
                    <TrackSuggestionList combobox={combobox} />
                </div>
                <Button
                    type='submit'
                    disabled={disabled || !query.trim() || isSearching}
                    loading={isSearching}
                    className='h-10 sm:h-9 px-4 shrink-0'
                >
                    <Play className='h-4 w-4 mr-1.5' aria-hidden='true' />
                    {t('music.play')}
                </Button>
            </form>
        </Card>
    )
})
