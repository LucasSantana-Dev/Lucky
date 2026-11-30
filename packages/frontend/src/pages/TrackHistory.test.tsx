import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import TrackHistoryPage from './TrackHistory'
import { api } from '@/services/api'
import i18n from '@/lib/i18n'
import en from '@/locales/en.json'

vi.mock('@/services/api')
vi.mock('@/hooks/useGuildSelection')

type AccessValue = 'none' | 'view' | 'manage'
type AccessMap = Record<
    | 'overview'
    | 'settings'
    | 'moderation'
    | 'automation'
    | 'music'
    | 'integrations',
    AccessValue
>

const fullAccess: AccessMap = {
    overview: 'manage',
    settings: 'manage',
    moderation: 'manage',
    automation: 'manage',
    music: 'manage',
    integrations: 'manage',
}

const mockGuild = {
    id: '123',
    name: 'Test Server',
    botAdded: true,
    effectiveAccess: fullAccess,
}

const mockHistory = [
    {
        trackId: 't1',
        title: 'Never Gonna Give You Up',
        author: 'Rick Astley',
        duration: '3:32',
        url: 'https://example.com/t1',
        timestamp: Date.now() - 120000,
    },
    {
        trackId: 't2',
        title: 'Bohemian Rhapsody',
        author: 'Queen',
        duration: '5:55',
        url: 'https://example.com/t2',
        timestamp: Date.now() - 3600000,
    },
]

const mockStats = {
    totalTracks: 42,
    totalPlayTime: 7200,
    topArtists: [
        { artist: 'Queen', plays: 15 },
        { artist: 'Rick Astley', plays: 10 },
    ],
    topTracks: [
        { trackId: 't2', title: 'Bohemian Rhapsody', plays: 8 },
        { trackId: 't1', title: 'Never Gonna Give You Up', plays: 5 },
    ],
    lastUpdated: new Date().toISOString(),
}

import { useGuildSelection } from '@/hooks/useGuildSelection'

function mockGuildSelection(guild: typeof mockGuild | null) {
    vi.mocked(useGuildSelection).mockReturnValue({
        guilds: guild
            ? [
                  {
                      ...guild,
                      icon: null,
                      owner: true,
                      permissions: '8',
                      features: [],
                  },
              ]
            : [],
        selectedGuild: guild
            ? ({
                  ...guild,
                  icon: null,
                  owner: true,
                  permissions: '8',
                  features: [],
              } as any)
            : null,
        selectGuild: vi.fn(),
    })
}

function renderPage() {
    return render(
        <MemoryRouter>
            <TrackHistoryPage />
        </MemoryRouter>,
    )
}

describe('TrackHistoryPage', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    afterEach(() => {
        i18n.addResourceBundle(
            'en',
            'translation',
            { trackHistory: { playedBy: en.trackHistory.playedBy } },
            true,
            true,
        )
    })

    test('shows select server message when no guild selected', () => {
        mockGuildSelection(null)
        const { container } = renderPage()

        expect(
            screen.getByText('Select a server to view track history'),
        ).toBeInTheDocument()
        expect(container.querySelectorAll('h1')).toHaveLength(1)
    })

    test('shows loading skeletons while fetching', () => {
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockReturnValue(
            new Promise(() => {}),
        )
        vi.mocked(api.trackHistory.getStats).mockReturnValue(
            new Promise(() => {}),
        )

        renderPage()

        const skeletons = document.querySelectorAll('.animate-pulse')
        expect(skeletons.length).toBeGreaterThan(0)
    })

    test('renders stats cards and track list on success', async () => {
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: { history: mockHistory },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: mockStats },
        } as any)

        renderPage()

        await waitFor(() => {
            expect(screen.getByText('Track History')).toBeInTheDocument()
            expect(screen.getByText('42')).toBeInTheDocument()
            expect(screen.getAllByText('Queen').length).toBeGreaterThanOrEqual(
                1,
            )
        })

        expect(screen.getByText('Tracks Played')).toBeInTheDocument()
        expect(screen.getByText('2h 0m')).toBeInTheDocument()
        expect(
            screen.getAllByText('Never Gonna Give You Up').length,
        ).toBeGreaterThanOrEqual(1)
        expect(
            screen.getAllByText('Rick Astley').length,
        ).toBeGreaterThanOrEqual(1)
        expect(screen.getAllByText('3:32').length).toBeGreaterThanOrEqual(1)
    })

    test('shows artist photos in the top artists ranking', async () => {
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: { history: mockHistory },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: mockStats },
        } as any)
        vi.mocked(api.artists.getPhotos).mockResolvedValue({
            data: {
                photos: [
                    { name: 'Queen', imageUrl: 'https://i.scdn.co/queen.jpg' },
                    { name: 'Rick Astley', imageUrl: null },
                ],
            },
        } as any)

        renderPage()

        await waitFor(() => {
            expect(
                document.querySelector(
                    'img[src="https://i.scdn.co/queen.jpg"]',
                ),
            ).not.toBeNull()
        })
        expect(api.artists.getPhotos).toHaveBeenCalledWith([
            'Queen',
            'Rick Astley',
        ])
        expect(
            screen
                .getAllByTestId('artist-avatar-fallback')
                .some((el) => el.textContent === 'RA'),
        ).toBe(true)
    })

    test('renders exactly one h1', async () => {
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: { history: mockHistory },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: mockStats },
        } as any)

        renderPage()

        await waitFor(() => {
            expect(document.querySelectorAll('h1')).toHaveLength(1)
        })
    })

    test('renders ranking cards for top tracks and artists', async () => {
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: { history: mockHistory },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: mockStats },
        } as any)

        renderPage()

        await waitFor(() => {
            expect(screen.getByText('Top Tracks')).toBeInTheDocument()
        })

        expect(screen.getByText('Top Artists')).toBeInTheDocument()
    })

    test('shows error message on fetch failure', async () => {
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockRejectedValue(
            new Error('Network error'),
        )
        vi.mocked(api.trackHistory.getStats).mockRejectedValue(
            new Error('Network error'),
        )

        renderPage()

        await waitFor(() => {
            expect(
                screen.getByText('Failed to load track history'),
            ).toBeInTheDocument()
        })
    })

    test('shows empty state when no tracks played', async () => {
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: { history: [] },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: null },
        } as any)

        renderPage()

        await waitFor(() => {
            expect(screen.getByText('No tracks played yet')).toBeInTheDocument()
        })
    })

    describe('clear confirmation', () => {
        async function openClearDialog() {
            const user = userEvent.setup()
            mockGuildSelection(mockGuild)
            vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
                data: { history: mockHistory },
            } as any)
            vi.mocked(api.trackHistory.getStats).mockResolvedValue({
                data: { stats: mockStats },
            } as any)
            vi.mocked(api.trackHistory.clearHistory).mockResolvedValue({
                data: { success: true },
            } as any)

            renderPage()

            await waitFor(() => {
                expect(screen.getByText('Clear')).toBeInTheDocument()
            })
            await user.click(screen.getByText('Clear'))
            await screen.findByRole('dialog')
            return user
        }

        test('clicking Clear asks for confirmation without clearing', async () => {
            await openClearDialog()

            expect(screen.getByText('Clear track history?')).toBeInTheDocument()
            expect(api.trackHistory.clearHistory).not.toHaveBeenCalled()
        })

        test('cancel leaves history intact', async () => {
            const user = await openClearDialog()

            await user.click(screen.getByRole('button', { name: 'Cancel' }))

            await waitFor(() => {
                expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
            })
            expect(api.trackHistory.clearHistory).not.toHaveBeenCalled()
            expect(
                screen.getAllByText('Never Gonna Give You Up').length,
            ).toBeGreaterThan(0)
        })

        test('escape dismisses the dialog without clearing', async () => {
            const user = await openClearDialog()

            await user.keyboard('{Escape}')

            await waitFor(() => {
                expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
            })
            expect(api.trackHistory.clearHistory).not.toHaveBeenCalled()
        })

        test('double click on confirm clears only once', async () => {
            const user = await openClearDialog()
            vi.mocked(api.trackHistory.clearHistory).mockImplementation(
                () =>
                    new Promise((resolve) =>
                        setTimeout(
                            () => resolve({ data: { success: true } } as any),
                            50,
                        ),
                    ),
            )

            await user.dblClick(
                within(screen.getByRole('dialog')).getByRole('button', {
                    name: 'Clear',
                }),
            )

            await waitFor(() => {
                expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
            })
            expect(api.trackHistory.clearHistory).toHaveBeenCalledTimes(1)
        })

        test('confirm calls clearHistory and resets state', async () => {
            const user = await openClearDialog()

            await user.click(
                within(screen.getByRole('dialog')).getByRole('button', {
                    name: 'Clear',
                }),
            )

            await waitFor(() => {
                expect(api.trackHistory.clearHistory).toHaveBeenCalledWith(
                    '123',
                )
            })
            await waitFor(() => {
                expect(
                    screen.queryByText('Never Gonna Give You Up'),
                ).not.toBeInTheDocument()
            })
        })
    })

    test('track links open in new tab', async () => {
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: { history: mockHistory },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: mockStats },
        } as any)

        renderPage()

        await waitFor(() => {
            expect(screen.getByText('Recent Tracks')).toBeInTheDocument()
        })

        const links = screen.getAllByText('Never Gonna Give You Up')
        const trackLink = links.find((el) => el.closest('a'))
        expect(trackLink).toBeDefined()
        expect(trackLink!.closest('a')).toHaveAttribute('target', '_blank')
        expect(trackLink!.closest('a')).toHaveAttribute(
            'rel',
            'noopener noreferrer',
        )
    })

    test('shows load-more button and track count when more tracks available', async () => {
        const user = userEvent.setup()
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory)
            .mockResolvedValueOnce({
                data: { history: mockHistory, total: 10 },
            } as any)
            .mockResolvedValueOnce({
                data: { history: [], total: 10 },
            } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: mockStats },
        } as any)

        renderPage()

        await waitFor(() => {
            expect(
                screen.getByRole('button', { name: /Load More/ }),
            ).toBeInTheDocument()
        })

        expect(screen.getByText(/Showing 2 of 10/)).toBeInTheDocument()

        await user.click(screen.getByRole('button', { name: /Load More/ }))

        expect(api.trackHistory.getHistory).toHaveBeenCalledTimes(2)
    })

    test('hides load-more button when all tracks are loaded', async () => {
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: { history: mockHistory, total: 2 },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: mockStats },
        } as any)

        renderPage()

        await waitFor(() => {
            expect(screen.getByText('Recent Tracks')).toBeInTheDocument()
        })

        expect(
            screen.queryByRole('button', { name: /Load More/ }),
        ).not.toBeInTheDocument()
    })

    test('hides clear button when user lacks music manage access', async () => {
        mockGuildSelection({
            ...mockGuild,
            effectiveAccess: { ...fullAccess, music: 'view' },
        })
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: { history: mockHistory },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: mockStats },
        } as any)

        renderPage()

        await waitFor(() => {
            expect(screen.getByText('Recent Tracks')).toBeInTheDocument()
        })

        expect(screen.queryByText('Clear')).not.toBeInTheDocument()
    })

    test('renders playedBy label through i18n instead of a hardcoded string', async () => {
        i18n.addResourceBundle(
            'en',
            'translation',
            {
                trackHistory: {
                    playedBy: 'Requested by <bold>{{user}}</bold>',
                },
            },
            true,
            true,
        )
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: {
                history: [
                    {
                        ...mockHistory[0],
                        playedBy: '111111111111111111',
                        playedByName: 'Alice',
                    },
                ],
            },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: null },
        } as any)

        renderPage()

        const playedByName = await screen.findByText('Alice')
        expect(playedByName.closest('p')?.textContent).toBe(
            'Requested by Alice',
        )
    })

    test('hides the requester when no display name resolved', async () => {
        mockGuildSelection(mockGuild)
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: {
                history: [
                    {
                        ...mockHistory[0],
                        playedBy: '111111111111111111',
                        playedByName: null,
                    },
                ],
            },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: null },
        } as any)

        renderPage()

        await screen.findByText(mockHistory[0].title)
        expect(
            screen.queryByText('111111111111111111', { exact: false }),
        ).not.toBeInTheDocument()
    })

    test('formats relative times for every range', async () => {
        mockGuildSelection(mockGuild)
        const now = Date.now()
        const at = (id: string, ms: number) => ({
            ...mockHistory[0],
            trackId: id,
            title: `Song ${id}`,
            timestamp: now - ms,
        })
        vi.mocked(api.trackHistory.getHistory).mockResolvedValue({
            data: {
                history: [
                    at('a', 1000),
                    at('b', 5 * 60000),
                    at('c', 3 * 3600000),
                    at('d', 2 * 86400000),
                ],
            },
        } as any)
        vi.mocked(api.trackHistory.getStats).mockResolvedValue({
            data: { stats: mockStats },
        } as any)

        renderPage()

        expect((await screen.findAllByText('Just now')).length).toBeGreaterThan(
            0,
        )
        expect(screen.getAllByText('5m ago').length).toBeGreaterThan(0)
        expect(screen.getAllByText('3h ago').length).toBeGreaterThan(0)
        expect(screen.getAllByText('2d ago').length).toBeGreaterThan(0)
    })
})
