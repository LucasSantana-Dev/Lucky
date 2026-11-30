import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { TrackSuggestionList } from './TrackSuggestions'
import {
    formatSuggestionDuration,
    useTrackCombobox,
} from '@/hooks/useTrackCombobox'
import {
    SUGGEST_DEBOUNCE_MS,
    resetTrackSuggestionCache,
} from '@/hooks/useTrackSuggestions'
import type { TrackSuggestion } from '@/types'

const mockSearch = vi.fn()
vi.mock('@/services/api', () => ({
    api: {
        music: {
            searchTracks: (...args: unknown[]) => mockSearch(...args),
        },
    },
}))

const tracks: TrackSuggestion[] = [
    {
        title: 'Bohemian Rhapsody',
        artist: 'Queen',
        url: 'https://open.spotify.com/track/1',
        durationMs: 354320,
        imageUrl: 'https://i.scdn.co/image/a',
        album: 'A Night at the Opera',
    },
    {
        title: 'Love of My Life',
        artist: 'Queen',
        url: 'https://open.spotify.com/track/2',
        durationMs: null,
        imageUrl: null,
        album: null,
    },
]

function Field({
    onPick,
}: {
    onPick: (t: TrackSuggestion, now: boolean) => void
}) {
    const [query, setQuery] = useState('')
    const combobox = useTrackCombobox({ query, onPick })
    return (
        <div>
            <input
                aria-label='search'
                value={query}
                onChange={(e) => {
                    setQuery(e.target.value)
                    combobox.onType()
                }}
                {...combobox.inputProps}
            />
            <TrackSuggestionList combobox={combobox} />
        </div>
    )
}

async function typeAndWait(value: string) {
    fireEvent.change(screen.getByRole('combobox'), { target: { value } })
    await act(async () => {
        vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS)
    })
}

describe('track suggestions', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        resetTrackSuggestionCache()
        mockSearch.mockReset()
        mockSearch.mockResolvedValue({ data: { tracks } })
    })
    afterEach(() => vi.useRealTimers())

    test('formats durations', () => {
        expect(formatSuggestionDuration(354320)).toBe('5:54')
        expect(formatSuggestionDuration(3_725_000)).toBe('1:02:05')
        expect(formatSuggestionDuration(null)).toBe('')
    })

    test('asks once typing pauses and lists cover, artist and length', async () => {
        render(<Field onPick={vi.fn()} />)
        fireEvent.change(screen.getByRole('combobox'), {
            target: { value: 'boh' },
        })
        fireEvent.change(screen.getByRole('combobox'), {
            target: { value: 'bohemian' },
        })
        expect(mockSearch).not.toHaveBeenCalled()
        await act(async () => {
            vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS)
        })

        expect(mockSearch).toHaveBeenCalledTimes(1)
        expect(mockSearch.mock.calls[0]?.[0]).toBe('bohemian')
        const options = screen.getAllByRole('option')
        expect(options).toHaveLength(2)
        expect(options[0]).toHaveTextContent('Bohemian Rhapsody')
        expect(options[0]).toHaveTextContent('Queen · A Night at the Opera')
        expect(options[0]).toHaveTextContent('5:54')
        expect(screen.getByRole('combobox')).toHaveAttribute(
            'aria-expanded',
            'true',
        )
    })

    test('arrows move the highlight and Enter picks it', async () => {
        const onPick = vi.fn()
        render(<Field onPick={onPick} />)
        await typeAndWait('queen')
        const input = screen.getByRole('combobox')

        fireEvent.keyDown(input, { key: 'ArrowDown' })
        fireEvent.keyDown(input, { key: 'ArrowDown' })
        fireEvent.keyDown(input, { key: 'ArrowUp' })
        const [first] = screen.getAllByRole('option')
        expect(first).toHaveAttribute('aria-selected', 'true')
        expect(input).toHaveAttribute('aria-activedescendant', first.id)

        fireEvent.keyDown(input, { key: 'Enter' })
        expect(onPick).toHaveBeenCalledWith(tracks[0], false)
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })

    test('Shift+Enter picks the highlighted song to play now', async () => {
        const onPick = vi.fn()
        render(<Field onPick={onPick} />)
        await typeAndWait('queen')
        const input = screen.getByRole('combobox')
        fireEvent.keyDown(input, { key: 'ArrowDown' })
        fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
        expect(onPick).toHaveBeenCalledWith(tracks[0], true)
    })

    test('the play button on a row plays it now, not queued', async () => {
        const onPick = vi.fn()
        render(<Field onPick={onPick} />)
        await typeAndWait('queen')
        fireEvent.click(
            screen.getByRole('button', {
                name: 'Play now: Love of My Life',
            }),
        )
        expect(onPick).toHaveBeenCalledTimes(1)
        expect(onPick).toHaveBeenCalledWith(tracks[1], true)
    })

    test('Enter with nothing highlighted is left to the form', async () => {
        const onPick = vi.fn()
        render(<Field onPick={onPick} />)
        await typeAndWait('queen')
        fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
        expect(onPick).not.toHaveBeenCalled()
    })

    test('clicking a song picks it and Escape closes the list', async () => {
        const onPick = vi.fn()
        render(<Field onPick={onPick} />)
        await typeAndWait('queen')
        fireEvent.click(screen.getAllByRole('option')[1])
        expect(onPick).toHaveBeenCalledWith(tracks[1], false)

        await typeAndWait('queen ii')
        fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' })
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })

    test('a link or a single letter asks nothing', async () => {
        render(<Field onPick={vi.fn()} />)
        await typeAndWait('q')
        await typeAndWait('https://youtu.be/abc')
        expect(mockSearch).not.toHaveBeenCalled()
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })

    test('a failed lookup shows no list', async () => {
        mockSearch.mockRejectedValue(new Error('down'))
        render(<Field onPick={vi.fn()} />)
        await typeAndWait('queen')
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })
})
