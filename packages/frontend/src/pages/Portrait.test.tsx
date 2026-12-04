import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import PortraitPage, { PORTRAIT_FILE_NAME } from './Portrait'

const mockGet = vi.fn()
const mockAchievements = vi.fn()

vi.mock('@/services/api', () => ({
    api: {
        portrait: { get: (...args: unknown[]) => mockGet(...args) },
        achievements: {
            get: (...args: unknown[]) => mockAchievements(...args),
        },
    },
}))

describe('PortraitPage', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        URL.createObjectURL = vi.fn(() => 'blob:portrait')
        URL.revokeObjectURL = vi.fn()
        mockAchievements.mockResolvedValue({ heading: 'A', achievements: [] })
    })

    test('shows earned badges even while the portrait is locked', async () => {
        mockGet.mockResolvedValue({
            kind: 'locked',
            voteUrl: 'https://top.gg/bot/1/vote',
        })
        mockAchievements.mockResolvedValue({
            heading: 'Achievements',
            achievements: [
                {
                    key: 'streak_7',
                    emoji: '🔥',
                    name: 'Seven days straight',
                    description: 'Requested music 7 days in a row.',
                    earnedAt: null,
                },
            ],
        })

        render(<PortraitPage />)

        expect(
            await screen.findByRole('heading', { name: 'Achievements' }),
        ).toBeInTheDocument()
        expect(screen.getByText('Seven days straight')).toBeInTheDocument()
        expect(
            await screen.findByRole('link', { name: /vote on top.gg/i }),
        ).toBeInTheDocument()
    })

    test('hides the shelf when there is no badge yet', async () => {
        mockGet.mockResolvedValue({ kind: 'not_enough', plays: 0, min: 5 })

        render(<PortraitPage />)

        await screen.findByText(/requests/i)
        expect(
            screen.queryByRole('heading', { name: 'A' }),
        ).not.toBeInTheDocument()
    })

    test('shows the card with a download link', async () => {
        mockGet.mockResolvedValue({
            kind: 'ready',
            image: new Blob(['jpeg']),
            unlockedUntil: new Date('2026-12-04T08:00:00.000Z'),
        })

        render(<PortraitPage />)

        const image = await screen.findByRole('img')
        expect(image).toHaveAttribute('src', 'blob:portrait')
        const link = screen.getByRole('link', { name: /download image/i })
        expect(link).toHaveAttribute('href', 'blob:portrait')
        expect(link).toHaveAttribute('download', PORTRAIT_FILE_NAME)
        expect(screen.getByText(/unlocked until/i)).toBeInTheDocument()
    })

    test('asks for a vote and checks again after it', async () => {
        mockGet.mockResolvedValueOnce({
            kind: 'locked',
            voteUrl: 'https://top.gg/bot/1/vote',
        })
        mockGet.mockResolvedValueOnce({
            kind: 'ready',
            image: new Blob(['jpeg']),
            unlockedUntil: null,
        })

        render(<PortraitPage />)

        const vote = await screen.findByRole('link', {
            name: /vote on top.gg/i,
        })
        expect(vote).toHaveAttribute('href', 'https://top.gg/bot/1/vote')
        fireEvent.click(screen.getByRole('button', { name: /i voted/i }))

        expect(await screen.findByRole('img')).toBeInTheDocument()
        expect(mockGet).toHaveBeenCalledTimes(2)
    })

    test('says how many requests are missing', async () => {
        mockGet.mockResolvedValue({ kind: 'not_enough', plays: 2, min: 5 })

        render(<PortraitPage />)

        expect(
            await screen.findByText(/requested 2 songs.*at least 5/i),
        ).toBeInTheDocument()
    })

    test('does not print a zero count', async () => {
        mockGet.mockResolvedValue({ kind: 'not_enough', plays: 0, min: 5 })

        render(<PortraitPage />)

        expect(
            await screen.findByText(/not requested any songs.*at least 5/i),
        ).toBeInTheDocument()
    })

    test('offers a retry when the renderer is down', async () => {
        mockGet.mockRejectedValueOnce(new Error('network'))
        mockGet.mockResolvedValueOnce({ kind: 'unavailable' })

        render(<PortraitPage />)

        fireEvent.click(
            await screen.findByRole('button', { name: /try again/i }),
        )

        expect(
            await screen.findByRole('button', { name: /try again/i }),
        ).toBeInTheDocument()
        expect(mockGet).toHaveBeenCalledTimes(2)
    })
})
