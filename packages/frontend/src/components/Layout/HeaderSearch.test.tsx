import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import HeaderSearch from './HeaderSearch'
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

function Where() {
    const location = useLocation()
    return <p data-testid='where'>{location.pathname + location.search}</p>
}

const renderSearch = () =>
    render(
        <MemoryRouter initialEntries={['/overview']}>
            <HeaderSearch />
            <Routes>
                <Route path='*' element={<Where />} />
            </Routes>
        </MemoryRouter>,
    )

describe('HeaderSearch', () => {
    beforeEach(() => {
        resetTrackSuggestionCache()
        mockSearch.mockReset()
        mockSearch.mockResolvedValue({ data: { tracks: [] } })
    })
    afterEach(() => vi.useRealTimers())

    test('sends the query to the player page', () => {
        renderSearch()
        const input = screen.getByRole('combobox')
        fireEvent.change(input, { target: { value: ' blink 182 ' } })
        fireEvent.submit(screen.getByRole('search'))
        expect(screen.getByTestId('where')).toHaveTextContent(
            '/music?q=blink%20182',
        )
        expect(input).toHaveValue('')
    })

    test('ignores an empty query', () => {
        renderSearch()
        fireEvent.submit(screen.getByRole('search'))
        expect(screen.getByTestId('where')).toHaveTextContent('/overview')
    })

    test('picking a suggested song sends it to play right away', async () => {
        vi.useFakeTimers()
        mockSearch.mockResolvedValue({
            data: {
                tracks: [
                    {
                        title: 'All the Small Things',
                        artist: 'blink-182',
                        url: 'https://open.spotify.com/track/7',
                        durationMs: 168000,
                        imageUrl: null,
                        album: null,
                    },
                ],
            },
        })
        renderSearch()
        fireEvent.change(screen.getByRole('combobox'), {
            target: { value: 'small things' },
        })
        await act(async () => {
            vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS)
        })
        fireEvent.click(screen.getByRole('option'))
        expect(screen.getByTestId('where')).toHaveTextContent(
            '/music?q=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F7&play=1',
        )
    })

    test('the play now button opens the player with play=now', async () => {
        vi.useFakeTimers()
        mockSearch.mockResolvedValue({
            data: {
                tracks: [
                    {
                        title: 'All the Small Things',
                        artist: 'blink-182',
                        url: 'https://open.spotify.com/track/7',
                        durationMs: 168000,
                        imageUrl: null,
                        album: null,
                    },
                ],
            },
        })
        renderSearch()
        fireEvent.change(screen.getByRole('combobox'), {
            target: { value: 'small things' },
        })
        await act(async () => {
            vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS)
        })
        fireEvent.click(
            screen.getByRole('button', {
                name: 'Play now: All the Small Things',
            }),
        )
        expect(screen.getByTestId('where')).toHaveTextContent(
            '/music?q=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F7&play=now',
        )
    })
})
