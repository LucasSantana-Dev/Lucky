import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import OperationsSection from './OperationsSection'
import { api } from '@/services/api'

vi.mock('@/services/api', () => ({
    api: {
        admin: {
            getOperations: vi.fn(),
        },
    },
}))

const session = (overrides = {}) => ({
    guildId: '1',
    guildName: 'Game Room',
    external: true,
    status: 'playing',
    minutesActive: 80,
    listeners: 3,
    peakListeners: 4,
    tracks: 32,
    autoplayPct: 40,
    skips: 2,
    errors: 0,
    queued: 5,
    currentTrack: 'Song A',
    ...overrides,
})

const reading = (overrides: Record<string, unknown> = {}) => ({
    data: {
        live: {
            available: true,
            snapshot: {
                generatedAt: '2026-12-04T18:00:00.000Z',
                totalGuilds: 48,
                externalGuilds: 46,
                activeSessions: 2,
                externalSessions: 1,
                internalSessions: 1,
                listeners: 5,
                externalListeners: 3,
                sessions: [
                    session(),
                    session({
                        guildId: '2',
                        guildName: 'Job',
                        external: false,
                        status: 'paused',
                        minutesActive: 12,
                        listeners: 1,
                        skips: 0,
                        currentTrack: '',
                    }),
                ],
            },
        },
        errors: {
            source: 'sentry',
            available: true,
            issues: [
                {
                    id: '42',
                    shortId: 'LUCKY-7W',
                    title: 'YouTubeError: age gate',
                    culprit: '',
                    level: 'error',
                    count: 17,
                    userCount: 1,
                    firstSeen: '',
                    lastSeen: '2026-12-04T17:00:00Z',
                    permalink: 'https://sentry.io/issues/42/',
                },
            ],
        },
        ...overrides,
    },
})

describe('OperationsSection', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    test('shows totals, each live session and the recent errors', async () => {
        vi.mocked(api.admin.getOperations).mockResolvedValue(reading() as any)
        render(<OperationsSection />)

        await waitFor(() =>
            expect(screen.getByText('Game Room')).toBeInTheDocument(),
        )
        expect(screen.getByText('48')).toBeInTheDocument()
        expect(screen.getByText('46 external')).toBeInTheDocument()
        expect(screen.getByText('1 on an external server')).toBeInTheDocument()
        expect(screen.getByText('External')).toBeInTheDocument()
        expect(screen.getByText('Your server')).toBeInTheDocument()
        expect(screen.getByText('Paused')).toBeInTheDocument()
        expect(
            screen.getByText(
                'for 1 h 20 min · 3 listeners · 32 tracks · 40% autoplay · 2 skips',
            ),
        ).toBeInTheDocument()
        expect(screen.getByText('Now: Song A')).toBeInTheDocument()
        expect(screen.getByText('YouTubeError: age gate')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: /LUCKY-7W/ })).toHaveAttribute(
            'href',
            'https://sentry.io/issues/42/',
        )
        expect(
            screen.getByText(/^17 times · 1 user · last at/),
        ).toBeInTheDocument()
    })

    test('lists sessions with no listeners in their own group', async () => {
        const base = reading()
        base.data.live.snapshot!.sessions.push(
            session({
                guildId: '3',
                guildName: 'Night Owls',
                status: 'waiting',
                listeners: 0,
            }),
            session({ guildId: '4', guildName: 'Quiet Place', listeners: 0 }),
        )
        vi.mocked(api.admin.getOperations).mockResolvedValue(base as any)
        render(<OperationsSection />)

        const heard = within(
            await screen.findByRole('region', { name: 'With listeners (2)' }),
        )
        const unheard = within(
            screen.getByRole('region', { name: 'No listeners (2)' }),
        )
        expect(heard.getByText('Game Room')).toBeInTheDocument()
        expect(heard.queryByText('Quiet Place')).not.toBeInTheDocument()
        expect(unheard.getByText('Night Owls')).toBeInTheDocument()
        expect(unheard.getByText('Quiet Place')).toBeInTheDocument()
    })

    test('says when the bot reading is missing and no error source is set', async () => {
        vi.mocked(api.admin.getOperations).mockResolvedValue(
            reading({
                live: { available: false, reason: 'no_snapshot' },
                errors: {
                    source: 'none',
                    available: false,
                    reason: 'not_configured',
                },
            }) as any,
        )
        render(<OperationsSection />)

        await waitFor(() =>
            expect(
                screen.getByText(
                    /has not sent a reading in the last 3 minutes/,
                ),
            ).toBeInTheDocument(),
        )
        expect(screen.getByText(/Add SENTRY_API_TOKEN/)).toBeInTheDocument()
    })

    test('reports an empty Sentry issue list without ruling out command failures', async () => {
        const base = reading()
        base.data.live.snapshot!.sessions = []
        base.data.errors = { source: 'sentry', available: true, issues: [] }
        vi.mocked(api.admin.getOperations).mockResolvedValue(base as any)
        render(<OperationsSection />)

        await waitFor(() =>
            expect(
                screen.getByText('Nothing is playing right now.'),
            ).toBeInTheDocument(),
        )
        expect(
            screen.getByText('No open Sentry issues seen in the last 24 h.'),
        ).toBeInTheDocument()
    })

    test('distinguishes a failed Sentry read from an empty list', async () => {
        vi.mocked(api.admin.getOperations).mockResolvedValue(
            reading({
                errors: {
                    source: 'sentry',
                    available: false,
                    reason: 'request_failed',
                },
            }) as any,
        )
        render(<OperationsSection />)
        expect(
            await screen.findByText(/Sentry issue status unavailable/),
        ).toBeInTheDocument()
        expect(
            screen.queryByText(/No open Sentry issues/),
        ).not.toBeInTheDocument()
    })

    test('shows a load failure when the first request fails', async () => {
        vi.mocked(api.admin.getOperations).mockRejectedValue(new Error('500'))
        render(<OperationsSection />)
        await waitFor(() =>
            expect(
                screen.getByText('Could not load operations right now.'),
            ).toBeInTheDocument(),
        )
    })

    test('refreshes every minute and keeps the last reading on a failure', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        vi.mocked(api.admin.getOperations)
            .mockResolvedValueOnce(reading() as any)
            .mockRejectedValueOnce(new Error('500'))
        render(<OperationsSection />)
        await waitFor(() =>
            expect(screen.getByText('Game Room')).toBeInTheDocument(),
        )

        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000)
        })

        expect(api.admin.getOperations).toHaveBeenCalledTimes(2)
        expect(screen.getByText('Game Room')).toBeInTheDocument()
        expect(
            screen.getByText(
                'The last refresh failed. Showing the previous one.',
            ),
        ).toBeInTheDocument()
    })
})
