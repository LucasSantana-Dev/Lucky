import { describe, test, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ServerWeekPage from './ServerWeek'
import { api, type GuildRecap } from '@/services/api'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import type { Guild } from '@/types'
import { toast } from 'sonner'
import { ApiError } from '@/services/ApiError'

vi.mock('@/services/api')
vi.mock('@/hooks/useGuildSelection')
vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: vi.fn() },
}))

const guild: Guild = {
    id: '987654321',
    name: 'Test Server',
    icon: null,
    owner: true,
    permissions: '8',
    features: [],
    botAdded: true,
}

const baseRecap: GuildRecap = {
    channelId: '555',
    lastPostedAt: '2026-11-22T18:00:05.000Z',
    nextPostAt: '2026-12-06T18:00:00.000Z',
    yearPostedFor: null,
    stayConnected: true,
    week: {
        from: '2026-11-29T18:00:00.000Z',
        to: '2026-11-30T12:00:00.000Z',
        closesAt: '2026-12-06T18:00:00.000Z',
        plays: 14,
        listenedSeconds: 3900,
        topTracks: [{ title: 'Dammit', author: 'blink-182', plays: 4 }],
        topArtists: [{ name: 'blink-182', plays: 6 }],
        covers: [
            {
                title: 'Dammit',
                author: 'blink-182',
                plays: 4,
                thumbnail: 'https://img/dammit.jpg',
            },
        ],
        hourly: [3, ...new Array(167).fill(0)],
        newArtists: [{ name: 'Pitty', plays: 2 }],
        requesters: [
            {
                userId: '1',
                name: 'Luk',
                avatarUrl: null,
                plays: 7,
            },
            { userId: '2', name: null, avatarUrl: null, plays: 1 },
        ],
    },
    previous: { plays: 10, listenedSeconds: 3900 },
}

function mockRecap(recap: GuildRecap) {
    vi.mocked(api.recap.get).mockResolvedValue({ data: recap } as never)
}

const renderPage = () =>
    render(
        <MemoryRouter>
            <ServerWeekPage />
        </MemoryRouter>,
    )

describe('ServerWeekPage', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(useGuildSelection).mockReturnValue({
            guilds: [guild],
            selectedGuild: guild,
            selectGuild: vi.fn(),
        })
        vi.mocked(api.guilds.getChannels).mockResolvedValue({
            data: { channels: [{ id: '555', name: 'musica', type: 0 }] },
        } as never)
    })

    test('shows the week so far, the recap channel and 24/7', async () => {
        mockRecap(baseRecap)
        renderPage()
        expect(await screen.findByText('14')).toBeInTheDocument()
        expect(screen.getByText('1h 5m')).toBeInTheDocument()
        expect(screen.getAllByText('blink-182').length).toBeGreaterThan(0)
        expect(screen.getByText('Dammit')).toBeInTheDocument()
        expect(await screen.findByText('Posts in #musica')).toBeInTheDocument()
        expect(screen.getByText(/^Next recap:/)).toBeInTheDocument()
        expect(
            screen.getByText(/Lucky stays in the voice channel/),
        ).toBeInTheDocument()
        expect(api.recap.get).toHaveBeenCalledWith('987654321')
    })

    test('shows artist photos in the top and new artists lists', async () => {
        vi.mocked(api.artists.getPhotos).mockResolvedValue({
            data: {
                photos: [
                    { name: 'blink-182', imageUrl: 'https://i.scdn.co/b.jpg' },
                    { name: 'Pitty', imageUrl: null },
                ],
            },
        } as never)
        mockRecap(baseRecap)
        renderPage()
        await waitFor(() =>
            expect(
                document.querySelector('img[src="https://i.scdn.co/b.jpg"]'),
            ).not.toBeNull(),
        )
        expect(api.artists.getPhotos).toHaveBeenCalledWith([
            'blink-182',
            'Pitty',
        ])
        expect(
            screen
                .getAllByTestId('artist-avatar-fallback')
                .some((el) => el.textContent === 'PI'),
        ).toBe(true)
    })

    test('compares with last week and shows the mosaic', async () => {
        mockRecap(baseRecap)
        renderPage()
        expect(await screen.findByText('40%')).toBeInTheDocument()
        expect(
            screen.getByText('Compared with the same days last week.'),
        ).toBeInTheDocument()
        expect(
            screen.getByRole('list', {
                name: "Covers of this week's most played songs",
            }),
        ).toBeInTheDocument()
        expect(screen.getByAltText('Dammit, blink-182')).toHaveAttribute(
            'src',
            'https://img/dammit.jpg',
        )
    })

    test('shows the clock, discoveries and who queued the most', async () => {
        mockRecap(baseRecap)
        renderPage()
        expect(await screen.findByText('Pitty')).toBeInTheDocument()
        expect(screen.getByText('Luk')).toBeInTheDocument()
        expect(screen.getByText('A member')).toBeInTheDocument()
        expect(screen.getByText(/^Busiest hour:/)).toBeInTheDocument()
        expect(
            screen.getByRole('list', { name: 'New this week' }),
        ).toBeInTheDocument()
    })

    test('hides the change when last week had no music', async () => {
        mockRecap({ ...baseRecap, previous: { plays: 0, listenedSeconds: 0 } })
        renderPage()
        expect(
            await screen.findByText(
                'Nothing played in the same days last week.',
            ),
        ).toBeInTheDocument()
        expect(screen.queryByText(/%$/)).not.toBeInTheDocument()
    })

    test('still shows the recap when the channel list is not allowed', async () => {
        vi.mocked(api.guilds.getChannels).mockRejectedValue(new Error('403'))
        mockRecap(baseRecap)
        renderPage()
        expect(
            await screen.findByText('Posts in the chosen channel'),
        ).toBeInTheDocument()
    })

    test('explains how to turn the recap on when it is off', async () => {
        mockRecap({
            ...baseRecap,
            channelId: null,
            nextPostAt: null,
            stayConnected: false,
            week: {
                ...baseRecap.week,
                plays: 0,
                topTracks: [],
                topArtists: [],
            },
        })
        renderPage()
        expect(
            await screen.findByText(/Turn it on with \/recap channel/),
        ).toBeInTheDocument()
        expect(
            screen.getByText(/Nothing played yet this week/),
        ).toBeInTheDocument()
        expect(screen.getByText(/Keep it in the call/)).toBeInTheDocument()
        expect(api.guilds.getChannels).not.toHaveBeenCalled()
    })

    test('says when this year retrospective was posted', async () => {
        mockRecap({ ...baseRecap, yearPostedFor: new Date().getFullYear() })
        renderPage()
        expect(
            await screen.findByText(/retrospective has been posted/),
        ).toBeInTheDocument()
    })

    test('offers a retry when loading fails', async () => {
        vi.mocked(api.recap.get).mockRejectedValueOnce(new Error('boom'))
        renderPage()
        const retry = await screen.findByRole('button', { name: 'Try again' })
        mockRecap(baseRecap)
        fireEvent.click(retry)
        await waitFor(() => expect(screen.getByText('14')).toBeInTheDocument())
    })

    test('asks for a server when none is selected', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            guilds: [],
            selectedGuild: null,
            selectGuild: vi.fn(),
        })
        renderPage()
        expect(screen.getByText('No server selected')).toBeInTheDocument()
        expect(api.recap.get).not.toHaveBeenCalled()
    })
    describe('controls for members who manage the server', () => {
        const manager: Guild = {
            ...guild,
            effectiveAccess: {
                overview: 'manage',
                settings: 'manage',
                moderation: 'manage',
                automation: 'manage',
                music: 'manage',
                integrations: 'manage',
            },
        }

        beforeEach(() => {
            vi.mocked(useGuildSelection).mockReturnValue({
                guilds: [manager],
                selectedGuild: manager,
                selectGuild: vi.fn(),
            })
        })

        test('turns 24/7 off from the page and the queue follows', async () => {
            mockRecap(baseRecap)
            vi.mocked(api.recap.setStayConnected).mockResolvedValue({
                data: { stayConnected: false, liveQueue: true, playing: true },
            } as never)
            renderPage()
            const toggle = await screen.findByRole('switch', {
                name: 'Turn 24/7 mode on or off',
            })
            expect(toggle).toHaveAttribute('aria-checked', 'true')
            fireEvent.click(toggle)
            await waitFor(() =>
                expect(toggle).toHaveAttribute('aria-checked', 'false'),
            )
            expect(api.recap.setStayConnected).toHaveBeenCalledWith(
                '987654321',
                false,
            )
            expect(toast.success).toHaveBeenCalledWith('24/7 mode off')
            expect(screen.queryByText(/\/247 enabled/)).not.toBeInTheDocument()
        })

        test('says how to start when 24/7 goes on with nothing playing', async () => {
            mockRecap({ ...baseRecap, stayConnected: false })
            vi.mocked(api.recap.setStayConnected).mockResolvedValue({
                data: { stayConnected: true, liveQueue: false, playing: false },
            } as never)
            renderPage()
            fireEvent.click(await screen.findByRole('switch'))
            expect(
                await screen.findByText(/24\/7 alone does not join a channel/),
            ).toBeInTheDocument()
        })

        test('keeps 24/7 as it was when the bot does not answer', async () => {
            mockRecap(baseRecap)
            vi.mocked(api.recap.setStayConnected).mockRejectedValue(
                new ApiError(503, 'Bot unavailable'),
            )
            renderPage()
            const toggle = await screen.findByRole('switch')
            fireEvent.click(toggle)
            await waitFor(() =>
                expect(toast.error).toHaveBeenCalledWith(
                    "Lucky didn't answer just now. Try again in a moment.",
                ),
            )
            expect(toggle).toHaveAttribute('aria-checked', 'true')
        })

        test('turns the recap off and reloads the page', async () => {
            mockRecap(baseRecap)
            vi.mocked(api.recap.disable).mockResolvedValue({
                data: { wasOn: true },
            } as never)
            renderPage()
            fireEvent.click(
                await screen.findByRole('button', { name: 'Turn off' }),
            )
            await waitFor(() =>
                expect(api.recap.disable).toHaveBeenCalledWith('987654321'),
            )
            await waitFor(() => expect(api.recap.get).toHaveBeenCalledTimes(2))
            expect(toast.success).toHaveBeenCalledWith('Weekly recap off')
        })

        test('needs a channel before the recap can go on', async () => {
            mockRecap({ ...baseRecap, channelId: null, nextPostAt: null })
            renderPage()
            expect(
                await screen.findByRole('button', { name: 'Turn recap on' }),
            ).toBeDisabled()
            expect(
                screen.getByText(/Pick a channel and turn it on/),
            ).toBeInTheDocument()
        })

        test('falls back to the commands when the channel list is not allowed', async () => {
            mockRecap({ ...baseRecap, channelId: null, nextPostAt: null })
            vi.mocked(api.guilds.getChannels).mockRejectedValue(
                new Error('403'),
            )
            renderPage()
            expect(
                await screen.findByText(/\/recap channel/),
            ).toBeInTheDocument()
            expect(
                screen.queryByRole('button', { name: 'Turn recap on' }),
            ).not.toBeInTheDocument()
        })
    })
})
