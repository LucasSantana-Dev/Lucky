import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { PublicLiveStats } from '@lucky/shared/constants'
import StatsPage from './Stats'
import { api } from '@/services/api'

vi.mock('@/hooks/usePageMetadata')
vi.mock('@/services/api', () => ({
    api: { stats: { getLive: vi.fn() } },
}))

const STATS: PublicLiveStats = {
    generatedAt: '2026-12-16T22:30:00.000Z',
    live: true,
    servers: 123,
    sessionsNow: 4,
    listenersNow: 11,
    topSessions: [5, 3, 2, 1],
    peopleThisWeek: 87,
    tracks24h: 640,
    autoplayPct24h: 38,
    history: [
        { t: '2026-12-16T21:00:00.000Z', sessions: 2, listeners: 6 },
        { t: '2026-12-16T22:30:00.000Z', sessions: 4, listeners: 11 },
    ],
    tracksPerHour: Array.from({ length: 24 }, (_, i) => ({
        t: new Date(Date.UTC(2026, 11, 15, 23 + i)).toISOString(),
        count: i,
    })),
}

function renderPage() {
    return render(
        <MemoryRouter>
            <StatsPage />
        </MemoryRouter>,
    )
}

describe('StatsPage', () => {
    beforeEach(() => {
        vi.mocked(api.stats.getLive).mockReset()
    })

    test('shows the live numbers and the biggest calls', async () => {
        vi.mocked(api.stats.getLive).mockResolvedValue({
            data: STATS,
        } as unknown as Awaited<ReturnType<typeof api.stats.getLive>>)
        renderPage()

        expect(await screen.findByText('123')).toBeInTheDocument()
        expect(screen.getByText('640')).toBeInTheDocument()
        expect(screen.getByText('38%')).toBeInTheDocument()
        expect(screen.getByText('5 listeners')).toBeInTheDocument()
        expect(screen.getByText('1 listener')).toBeInTheDocument()
        expect(screen.getByRole('img', { name: /peak 11/ })).toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: 'Add Lucky to your server' }),
        ).toHaveAttribute('href', '/add')
    })

    test('says when the live reading is missing', async () => {
        vi.mocked(api.stats.getLive).mockResolvedValue({
            data: { ...STATS, live: false, topSessions: [], history: [] },
        } as unknown as Awaited<ReturnType<typeof api.stats.getLive>>)
        renderPage()

        expect(
            await screen.findByText(/live reading is unavailable/),
        ).toBeInTheDocument()
        expect(
            screen.getByText('Nobody is listening right now.'),
        ).toBeInTheDocument()
        expect(screen.getAllByText(/Collecting data/)).toHaveLength(2)
    })

    test('shows an error when the first load fails', async () => {
        vi.mocked(api.stats.getLive).mockRejectedValue(new Error('down'))
        renderPage()

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Could not load the numbers',
        )
    })
})
