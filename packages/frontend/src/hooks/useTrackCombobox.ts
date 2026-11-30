import {
    useCallback,
    useEffect,
    useId,
    useState,
    type KeyboardEvent,
} from 'react'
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
 * song (or submits the typed text when none is), Shift+Enter picks it to
 * play right away, Escape closes the list.
 */
export function useTrackCombobox({
    query,
    onPick,
    disabled = false,
}: {
    query: string
    /** `now` asks to skip what is playing, like `/play now:true`. */
    onPick: (track: TrackSuggestion, now: boolean) => void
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
        (track: TrackSuggestion, now = false) => {
            close()
            onPick(track, now)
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
            pick(track, e.shiftKey)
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

export type TrackCombobox = ReturnType<typeof useTrackCombobox>
