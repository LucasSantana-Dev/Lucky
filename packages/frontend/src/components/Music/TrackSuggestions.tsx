import {
    useCallback,
    useEffect,
    useId,
    useState,
    type KeyboardEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, Music2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useTrackSuggestions } from '@/hooks/useTrackSuggestions'
import type { TrackSuggestion } from '@/types'

export function formatSuggestionDuration(ms: number | null): string {
    if (!ms || ms <= 0) return ''
    const total = Math.round(ms / 1000)
    const hours = Math.floor(total / 3600)
    const minutes = Math.floor((total % 3600) / 60)
    const seconds = String(total % 60).padStart(2, '0')
    return hours > 0
        ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
        : `${minutes}:${seconds}`
}

/**
 * Keyboard and ARIA wiring for a search field that offers songs while the
 * person types: arrows move through the list, Enter picks the highlighted
 * song (or submits the typed text when none is), Escape closes the list.
 */
export function useTrackCombobox({
    query,
    onPick,
    disabled = false,
}: {
    query: string
    onPick: (track: TrackSuggestion) => void
    disabled?: boolean
}) {
    const listId = useId()
    const [open, setOpen] = useState(false)
    const [activeIndex, setActiveIndex] = useState(-1)
    const { tracks, isLoading } = useTrackSuggestions(query, open && !disabled)

    useEffect(() => setActiveIndex(-1), [tracks])

    const close = useCallback(() => {
        setOpen(false)
        setActiveIndex(-1)
    }, [])

    const pick = useCallback(
        (track: TrackSuggestion) => {
            close()
            onPick(track)
        },
        [close, onPick],
    )

    const expanded = open && !disabled && (tracks.length > 0 || isLoading)

    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            if (tracks.length)
                setActiveIndex((i) => Math.min(i + 1, tracks.length - 1))
        } else if (e.key === 'ArrowUp') {
            if (!expanded) return
            e.preventDefault()
            setActiveIndex((i) => Math.max(i - 1, -1))
        } else if (e.key === 'Enter') {
            const track = expanded ? tracks[activeIndex] : undefined
            if (!track) return
            e.preventDefault()
            pick(track)
        } else if (e.key === 'Escape' && expanded) {
            e.preventDefault()
            close()
        }
    }

    return {
        tracks,
        isLoading,
        expanded,
        activeIndex,
        setActiveIndex,
        pick,
        close,
        /** Call from the input's onChange so typing opens the list. */
        onType: () => setOpen(true),
        inputProps: {
            role: 'combobox' as const,
            'aria-autocomplete': 'list' as const,
            'aria-expanded': expanded,
            'aria-controls': listId,
            'aria-activedescendant':
                expanded && activeIndex >= 0
                    ? `${listId}-${activeIndex}`
                    : undefined,
            onKeyDown,
            onBlur: close,
        },
        listId,
    }
}

type Combobox = ReturnType<typeof useTrackCombobox>

/** The list of songs under a search field, driven by useTrackCombobox. */
export function TrackSuggestionList({
    combobox,
    className,
}: {
    combobox: Combobox
    className?: string
}) {
    const { t } = useTranslation()
    const { tracks, isLoading, expanded, activeIndex, listId } = combobox
    if (!expanded) return null

    return (
        <ul
            id={listId}
            role='listbox'
            aria-label={t('trackSuggestions.label')}
            className={cn(
                'absolute left-0 right-0 top-full z-50 mt-1 max-h-80 overflow-y-auto rounded-lg border border-lucky-border bg-lucky-bg-secondary py-1 shadow-lg',
                className,
            )}
            // Keeps focus in the field, so picking does not blur it first.
            onMouseDown={(e) => e.preventDefault()}
        >
            {tracks.length === 0 && isLoading ? (
                <li className='flex items-center gap-2 px-3 py-2 type-meta text-lucky-text-secondary'>
                    <Loader2
                        className='h-4 w-4 animate-spin'
                        aria-hidden='true'
                    />
                    {t('trackSuggestions.loading')}
                </li>
            ) : null}
            {tracks.map((track, index) => {
                const duration = formatSuggestionDuration(track.durationMs)
                return (
                    <li
                        key={track.url}
                        id={`${listId}-${index}`}
                        role='option'
                        aria-selected={index === activeIndex}
                        onMouseEnter={() => combobox.setActiveIndex(index)}
                        onClick={() => combobox.pick(track)}
                        className={cn(
                            'flex cursor-pointer items-center gap-3 px-3 py-2',
                            index === activeIndex && 'bg-lucky-bg-active',
                        )}
                    >
                        {track.imageUrl ? (
                            <img
                                src={track.imageUrl}
                                alt=''
                                loading='lazy'
                                decoding='async'
                                className='h-10 w-10 shrink-0 rounded object-cover'
                            />
                        ) : (
                            <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded bg-lucky-bg-tertiary'>
                                <Music2
                                    className='h-4 w-4 text-lucky-text-secondary'
                                    aria-hidden='true'
                                />
                            </span>
                        )}
                        <span className='min-w-0 flex-1'>
                            <span className='block truncate type-body text-lucky-text-primary'>
                                {track.title}
                            </span>
                            <span className='block truncate type-meta text-lucky-text-secondary'>
                                {track.album
                                    ? `${track.artist} · ${track.album}`
                                    : track.artist}
                            </span>
                        </span>
                        {duration ? (
                            <span className='shrink-0 type-meta tabular-nums text-lucky-text-secondary'>
                                {duration}
                            </span>
                        ) : null}
                    </li>
                )
            })}
        </ul>
    )
}
