import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import TasteTipCard, { TASTE_TIP_MIN_PLAYS } from './TasteTipCard'

const getHistory = vi.fn()

vi.mock('@/services/api', () => ({
    api: {
        trackHistory: {
            getHistory: (...a: unknown[]) => getHistory(...a),
        },
    },
}))

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}))

function renderCard(guildId = 'g1') {
    return render(
        <MemoryRouter>
            <TasteTipCard guildId={guildId} />
        </MemoryRouter>,
    )
}

describe('TasteTipCard', () => {
    beforeEach(() => {
        getHistory.mockReset()
        window.localStorage.clear()
    })

    it('shows the tip once the server has played 50 songs', async () => {
        getHistory.mockResolvedValue({
            data: { history: [], total: TASTE_TIP_MIN_PLAYS },
        })
        renderCard()

        expect(
            await screen.findByText('music.tasteTip.title'),
        ).toBeInTheDocument()
        expect(getHistory).toHaveBeenCalledWith('g1', 1, 0)
        expect(
            screen.getByRole('link', { name: 'music.tasteTip.artists' }),
        ).toHaveAttribute('href', '/music/artists')
    })

    it('stays hidden below 50 songs', async () => {
        getHistory.mockResolvedValue({
            data: { history: [], total: TASTE_TIP_MIN_PLAYS - 1 },
        })
        renderCard()

        await waitFor(() => expect(getHistory).toHaveBeenCalled())
        expect(
            screen.queryByText('music.tasteTip.title'),
        ).not.toBeInTheDocument()
    })

    it('stays hidden when the count cannot be read', async () => {
        getHistory.mockRejectedValue(new Error('401'))
        renderCard()

        await waitFor(() => expect(getHistory).toHaveBeenCalled())
        expect(
            screen.queryByText('music.tasteTip.title'),
        ).not.toBeInTheDocument()
    })

    it('does not come back after the viewer closes it', async () => {
        getHistory.mockResolvedValue({ data: { history: [], total: 80 } })
        const { unmount } = renderCard()

        await userEvent.click(
            await screen.findByRole('button', { name: 'music.tasteTip.gotIt' }),
        )
        expect(
            screen.queryByText('music.tasteTip.title'),
        ).not.toBeInTheDocument()
        unmount()

        renderCard()
        await new Promise((r) => setTimeout(r, 0))
        expect(getHistory).toHaveBeenCalledTimes(1)
        expect(
            screen.queryByText('music.tasteTip.title'),
        ).not.toBeInTheDocument()
    })

    it('closes from the corner button too, per server', async () => {
        getHistory.mockResolvedValue({ data: { history: [], total: 80 } })
        renderCard('g1')

        await userEvent.click(
            await screen.findByRole('button', {
                name: 'music.tasteTip.dismiss',
            }),
        )
        expect(window.localStorage.getItem('lucky.tasteTip.dismissed.g1')).toBe(
            '1',
        )
        cleanup()

        renderCard('g2')
        expect(
            await screen.findByText('music.tasteTip.title'),
        ).toBeInTheDocument()
    })

    it('never shows the previous server while the next one loads', async () => {
        getHistory.mockResolvedValueOnce({ data: { history: [], total: 80 } })
        getHistory.mockReturnValueOnce(new Promise(() => {}))
        const { rerender } = renderCard('g1')
        await screen.findByText('music.tasteTip.title')

        rerender(
            <MemoryRouter>
                <TasteTipCard guildId='g2' />
            </MemoryRouter>,
        )
        expect(
            screen.queryByText('music.tasteTip.title'),
        ).not.toBeInTheDocument()
    })
})
