import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import SearchBar from './SearchBar'
import {
    SUGGEST_DEBOUNCE_MS,
    resetTrackSuggestionCache,
} from '@/hooks/useTrackSuggestions'

const mockSearch = vi.fn()
vi.mock('@/services/api', () => ({
    api: {
        music: {
            searchTracks: (...args: unknown[]) => mockSearch(...args),
        },
    },
}))

const song = {
    title: 'Bohemian Rhapsody',
    artist: 'Queen',
    url: 'https://open.spotify.com/track/1',
    durationMs: 354320,
    imageUrl: null,
    album: null,
}

describe('SearchBar', () => {
    beforeEach(() => {
        resetTrackSuggestionCache()
        mockSearch.mockReset()
        mockSearch.mockResolvedValue({ data: { tracks: [song] } })
    })
    afterEach(() => vi.useRealTimers())

    test('picking a suggested song plays its link', async () => {
        vi.useFakeTimers()
        const onPlay = vi.fn().mockResolvedValue(undefined)
        render(<SearchBar onPlay={onPlay} />)
        fireEvent.change(screen.getByRole('combobox'), {
            target: { value: 'bohemian' },
        })
        await act(async () => {
            vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS)
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('option'))
        })
        expect(onPlay).toHaveBeenCalledWith(song.url)
        expect(screen.getByRole('combobox')).toHaveValue('')
    })

    test('the play now button skips to the song', async () => {
        vi.useFakeTimers()
        const onPlay = vi.fn().mockResolvedValue(undefined)
        render(<SearchBar onPlay={onPlay} />)
        fireEvent.change(screen.getByRole('combobox'), {
            target: { value: 'bohemian' },
        })
        await act(async () => {
            vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS)
        })
        await act(async () => {
            fireEvent.click(
                screen.getByRole('button', {
                    name: 'Play now: Bohemian Rhapsody',
                }),
            )
        })
        expect(onPlay).toHaveBeenCalledWith(song.url, true)
    })

    test('autoPlayNow plays the header pick right away', async () => {
        const onPlay = vi.fn().mockResolvedValue(undefined)
        render(
            <SearchBar
                onPlay={onPlay}
                initialQuery={song.url}
                autoPlay
                autoPlayNow
            />,
        )
        await waitFor(() => expect(onPlay).toHaveBeenCalledWith(song.url, true))
    })

    test('typed text without a pick still plays as typed', async () => {
        const onPlay = vi.fn().mockResolvedValue(undefined)
        render(<SearchBar onPlay={onPlay} />)
        fireEvent.change(screen.getByRole('combobox'), {
            target: { value: ' queen ' },
        })
        fireEvent.submit(screen.getByRole('search'))
        await waitFor(() => expect(onPlay).toHaveBeenCalledWith('queen'))
    })

    test('autoPlay waits for the player, then plays once', async () => {
        const onPlay = vi.fn().mockResolvedValue(undefined)
        const onAutoPlayed = vi.fn()
        const { rerender } = render(
            <SearchBar
                onPlay={onPlay}
                disabled
                initialQuery={song.url}
                autoPlay
                onAutoPlayed={onAutoPlayed}
            />,
        )
        expect(onPlay).not.toHaveBeenCalled()

        rerender(
            <SearchBar
                onPlay={onPlay}
                initialQuery={song.url}
                autoPlay
                onAutoPlayed={onAutoPlayed}
            />,
        )
        await waitFor(() => expect(onAutoPlayed).toHaveBeenCalledTimes(1))
        expect(onPlay).toHaveBeenCalledTimes(1)
        expect(onPlay).toHaveBeenCalledWith(song.url)
    })
})
