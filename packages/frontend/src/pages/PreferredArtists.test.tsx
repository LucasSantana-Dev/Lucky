import { describe, test, expect, vi, beforeEach } from 'vitest'
import {
    render,
    screen,
    waitFor,
    fireEvent,
    act,
    within,
} from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import PreferredArtistsPage from './PreferredArtists'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { ApiError } from '@/services/ApiError'
import en from '@/locales/en.json'

vi.mock('@/hooks/useGuildSelection')
vi.mock('@/hooks/usePageMetadata', () => ({ usePageMetadata: vi.fn() }))

const strings = en.preferredArtists as Record<string, string>

// The real English strings, with {{var}} and _one/_other plurals.
vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, options?: Record<string, unknown>) => {
            let template = strings[key]
            if (typeof options?.count === 'number') {
                template =
                    strings[
                        `${key}_${options.count === 1 ? 'one' : 'other'}`
                    ] ?? template
            }
            if (!template) return key
            return template.replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
                String(options?.[name] ?? ''),
            )
        },
    }),
}))

const mockToast = vi.fn()
const mockToastError = vi.fn()
vi.mock('sonner', () => ({
    toast: Object.assign((...args: unknown[]) => mockToast(...args), {
        error: (...args: unknown[]) => mockToastError(...args),
    }),
}))

const mockGetPreferences = vi.fn()
const mockSearch = vi.fn()
const mockGetRelated = vi.fn()
const mockSavePreferencesBatch = vi.fn()
const mockDeletePreference = vi.fn()
const mockGetSuggestions = vi.fn()
const mockGetPhotos = vi.fn()
const mockGetTopArtists = vi.fn()
const mockPlay = vi.fn()

vi.mock('@/services/api', () => ({
    api: {
        artists: {
            getPreferences: (...a: unknown[]) => mockGetPreferences(...a),
            search: (...a: unknown[]) => mockSearch(...a),
            getRelated: (...a: unknown[]) => mockGetRelated(...a),
            savePreferencesBatch: (...a: unknown[]) =>
                mockSavePreferencesBatch(...a),
            deletePreference: (...a: unknown[]) => mockDeletePreference(...a),
            getSuggestions: (...a: unknown[]) => mockGetSuggestions(...a),
            getPhotos: (...a: unknown[]) => mockGetPhotos(...a),
        },
        trackHistory: {
            getTopArtists: (...a: unknown[]) => mockGetTopArtists(...a),
        },
        music: {
            play: (...a: unknown[]) => mockPlay(...a),
        },
    },
}))

const guild = { id: 'guild-1', name: 'Test Server' }

function artist(name: string) {
    return {
        id: `id-${name.toLowerCase().replace(/\W/g, '')}`,
        name,
        imageUrl: null,
        popularity: 50,
        genres: [],
    }
}

function pref(
    name: string,
    preference: 'prefer' | 'block',
    updatedAt = '2026-12-01T00:00:00.000Z',
) {
    const key = name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    return {
        id: `pref-${key}`,
        discordUserId: 'user-1',
        guildId: 'guild-1',
        artistKey: key,
        artistName: name,
        spotifyId: null,
        imageUrl: null,
        preference,
        createdAt: updatedAt,
        updatedAt,
    }
}

function renderPage(path = '/music/artists') {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <PreferredArtistsPage />
        </MemoryRouter>,
    )
}

const region = (name: string | RegExp) => screen.getByRole('region', { name })
const feed = () => region('Artists to discover')
/** Names in the "For you" grid, in order, with their "Like X" line. */
const feedCards = () =>
    within(feed())
        .queryAllByTestId('artist-card')
        .map((card) =>
            [...card.querySelectorAll('p')]
                .map((p) => p.textContent)
                .join(' | '),
        )

describe('PreferredArtistsPage', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: guild,
        } as any)
        mockGetPreferences.mockResolvedValue({ data: { preferences: [] } })
        mockSearch.mockResolvedValue({ data: { artists: [] } })
        mockGetRelated.mockResolvedValue({ data: { artists: [] } })
        mockGetSuggestions.mockResolvedValue({ data: { artists: [] } })
        mockGetTopArtists.mockResolvedValue({ data: { artists: [] } })
        mockGetPhotos.mockResolvedValue({ data: { photos: [] } })
        mockDeletePreference.mockResolvedValue({ data: { success: true } })
        mockSavePreferencesBatch.mockImplementation(
            async ({ items }: { items: any[] }) => ({
                data: {
                    preferences: items.map((i) =>
                        pref(
                            i.artistName,
                            i.preference,
                            '2026-12-07T00:00:00.000Z',
                        ),
                    ),
                },
            }),
        )
    })

    test('asks for a server when none is selected', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: null,
        } as any)
        renderPage()
        expect(
            screen.getByRole('heading', {
                level: 1,
                name: 'No server selected',
            }),
        ).toBeInTheDocument()
        expect(mockGetPreferences).not.toHaveBeenCalled()
    })

    test('shows liked artists newest first, with a see-all count', async () => {
        mockGetPreferences.mockResolvedValue({
            data: {
                preferences: [
                    pref('Older', 'prefer', '2026-11-01T00:00:00.000Z'),
                    pref('Newer', 'prefer', '2026-12-01T00:00:00.000Z'),
                ],
            },
        })
        renderPage()

        const liked = await waitFor(() => region('Artists you like'))
        await waitFor(() => {
            expect(
                within(liked)
                    .getAllByTestId('artist-card')
                    .map((c) => c.querySelector('p')?.textContent),
            ).toEqual(['Newer', 'Older'])
        })
        expect(
            within(liked).getByRole('button', { name: 'See all (2)' }),
        ).toBeInTheDocument()
    })

    test('fills in photos missing from saved artists', async () => {
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [pref('Slipknot', 'prefer')] },
        })
        mockGetPhotos.mockResolvedValue({
            data: {
                photos: [{ name: 'Slipknot', imageUrl: 'https://x/s.jpg' }],
            },
        })
        const { container } = renderPage()
        await waitFor(() =>
            expect(
                container.querySelector('img[src="https://x/s.jpg"]'),
            ).not.toBeNull(),
        )
        expect(mockGetPhotos).toHaveBeenCalledWith(['Slipknot'])
    })

    test('explains how to start when nothing is liked yet', async () => {
        renderPage()
        expect(
            await screen.findByText('No liked artists yet'),
        ).toBeInTheDocument()
    })

    test('mixes artists similar to each liked and played one in one grid', async () => {
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [pref('Radiohead', 'prefer')] },
        })
        mockGetTopArtists.mockResolvedValue({
            data: {
                artists: [
                    { artist: 'Kanye West', plays: 162 },
                    { artist: 'Radiohead', plays: 42 },
                ],
            },
        })
        mockGetRelated.mockImplementation(
            async (_id: string, name: string) => ({
                data: {
                    artists:
                        name === 'Radiohead'
                            ? [artist('Portishead'), artist('Radiohead')]
                            : [artist('Travis Scott')],
                },
            }),
        )
        renderPage()

        // Dealt one card per artist: the anchor itself is left out.
        await waitFor(() =>
            expect(feedCards()).toEqual([
                'Portishead | Like Radiohead',
                'Travis Scott | Like Kanye West',
            ]),
        )
        expect(
            within(feed()).getByRole('radio', { name: 'All' }),
        ).toHaveAttribute('aria-checked', 'true')
        fireEvent.click(
            within(feed()).getByRole('radio', { name: 'Like Kanye West' }),
        )
        expect(feedCards()).toEqual(['Travis Scott'])
        expect(mockGetRelated).toHaveBeenCalledTimes(2)
    })

    test('shows the server most played artists with their plays', async () => {
        mockGetTopArtists.mockResolvedValue({
            data: { artists: [{ artist: 'Kanye West', plays: 162 }] },
        })
        mockGetPhotos.mockResolvedValue({
            data: {
                photos: [{ name: 'Kanye West', imageUrl: 'https://x/k.jpg' }],
            },
        })
        renderPage()

        const played = await waitFor(() => region('Most played'))
        expect(within(played).getByText('162 plays')).toBeInTheDocument()
        expect(screen.getByText('On Test Server')).toBeInTheDocument()
        expect(mockGetTopArtists).toHaveBeenCalledWith('guild-1', 30)
    })

    test("one artist's list shows whole and retries on its own", async () => {
        mockGetPreferences.mockResolvedValue({
            data: {
                preferences: [
                    pref('Radiohead', 'prefer'),
                    pref('Muse', 'prefer'),
                ],
            },
        })
        mockGetRelated.mockImplementation(async (_id: string, name: string) =>
            name === 'Radiohead'
                ? { data: { artists: [artist('Portishead')] } }
                : Promise.reject(new Error('down')),
        )
        renderPage()
        await waitFor(() =>
            expect(feedCards()).toEqual(['Portishead | Like Radiohead']),
        )
        fireEvent.click(
            within(feed()).getByRole('radio', { name: 'Like Muse' }),
        )
        expect(
            await within(feed()).findByText("Couldn't load artists like Muse."),
        ).toBeInTheDocument()
        mockGetRelated.mockResolvedValue({
            data: { artists: [artist('Portishead'), artist('Placebo')] },
        })
        await act(async () => {
            fireEvent.click(
                within(feed()).getByRole('button', { name: 'Try again' }),
            )
        })
        // Not cut by the page-wide dedup: Portishead shows here too.
        await waitFor(() =>
            expect(feedCards()).toEqual(['Portishead', 'Placebo']),
        )
    })

    test('a like saves at once, opens its similar shelf and offers undo', async () => {
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [artist('Mitski')] },
        })
        mockGetRelated.mockResolvedValue({
            data: { artists: [artist('Phoebe Bridgers')] },
        })
        renderPage()

        const discover = await waitFor(() => region('Artists to discover'))
        const like = await within(discover).findByRole('button', {
            name: 'Like Mitski',
        })
        await act(async () => {
            fireEvent.click(like)
        })

        expect(mockSavePreferencesBatch).toHaveBeenCalledWith({
            guildId: 'guild-1',
            items: [
                expect.objectContaining({
                    artistKey: 'mitski',
                    artistName: 'Mitski',
                    preference: 'prefer',
                }),
            ],
        })
        expect(
            within(discover).getByRole('button', {
                name: 'Remove like from Mitski',
            }),
        ).toHaveAttribute('aria-pressed', 'true')
        await waitFor(() =>
            expect(feedCards()).toContain('Phoebe Bridgers | Like Mitski'),
        )
        expect(
            within(region('Artists you like')).getByText('Mitski'),
        ).toBeInTheDocument()

        await waitFor(() => expect(mockToast).toHaveBeenCalled())
        const [message, options] = mockToast.mock.calls[0]
        expect(message).toBe(
            'You like Mitski. Autoplay will bring more of them.',
        )
        await act(async () => {
            options.action.onClick()
        })
        expect(mockDeletePreference).toHaveBeenCalledWith('mitski', 'guild-1')
    })

    test('shows each artist once across the page', async () => {
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [pref('Radiohead', 'prefer')] },
        })
        mockGetTopArtists.mockResolvedValue({
            data: {
                artists: [
                    { artist: 'Radiohead', plays: 40 },
                    { artist: 'Kanye West', plays: 12 },
                ],
            },
        })
        mockGetSuggestions.mockResolvedValue({
            data: {
                artists: [
                    artist('Kanye West'),
                    artist('Mitski'),
                    artist('Radiohead'),
                    artist('Björk'),
                ],
            },
        })
        mockGetRelated.mockImplementation(
            async (_id: string, name: string) => ({
                data: {
                    artists:
                        name === 'Radiohead'
                            ? [
                                  artist('Kanye West'),
                                  artist('Thom Yorke'),
                                  artist('Mitski'),
                              ]
                            : [],
                },
            }),
        )
        renderPage()

        await waitFor(() =>
            expect(feedCards()).toEqual([
                'Thom Yorke | Like Radiohead',
                'Björk',
                'Mitski | Like Radiohead',
            ]),
        )
        const played = region('Most played')
        expect(within(played).getByText('Kanye West')).toBeInTheDocument()
        expect(within(played).queryByText('Radiohead')).toBeNull()
        expect(screen.getAllByText('Mitski')).toHaveLength(1)
        expect(screen.getAllByText('Kanye West')).toHaveLength(1)
    })

    test('the menu plays a song by the artist', async () => {
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [artist('Mitski')] },
        })
        mockPlay.mockResolvedValue({ data: { success: true } })
        renderPage()
        const discover = await waitFor(() => region('Artists to discover'))
        const more = await within(discover).findByRole('button', {
            name: 'More options for Mitski',
        })
        await act(async () => {
            fireEvent.keyDown(more, { key: 'Enter' })
        })
        const playNow = await screen.findByRole('menuitem', {
            name: 'Play now',
        })
        await act(async () => {
            fireEvent.click(playNow)
        })
        expect(mockPlay).toHaveBeenCalledWith(
            'guild-1',
            'Mitski',
            undefined,
            true,
        )
        await waitFor(() =>
            expect(mockToast).toHaveBeenCalledWith('Playing a song by Mitski'),
        )
    })

    test('"Show more" adds the next similar shelves', async () => {
        mockGetPreferences.mockResolvedValue({
            data: {
                preferences: ['Abba', 'Bjork', 'Cher', 'Drake'].map((n) =>
                    pref(n, 'prefer'),
                ),
            },
        })
        mockGetRelated.mockImplementation(
            async (_id: string, name: string) => ({
                data: { artists: [artist(`${name} Friend`)] },
            }),
        )
        renderPage()

        // The first three shelves must land before the click: while they
        // load the page ignores "Show more", and the button is already up.
        await waitFor(() =>
            expect(feedCards()).toEqual([
                'Abba Friend | Like Abba',
                'Bjork Friend | Like Bjork',
                'Cher Friend | Like Cher',
            ]),
        )
        expect(mockGetRelated).toHaveBeenCalledTimes(3)
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
        })
        await waitFor(() =>
            expect(feedCards()).toContain('Drake Friend | Like Drake'),
        )
        expect(mockGetRelated).toHaveBeenCalledWith('drake', 'Drake')
    })

    test('a like saved under another spelling still counts', async () => {
        mockGetPreferences.mockResolvedValue({
            data: {
                preferences: [pref('Bjork', 'prefer'), pref('Weeknd', 'block')],
            },
        })
        mockGetSuggestions.mockResolvedValue({
            data: {
                artists: [
                    artist('Björk'),
                    artist('The Weeknd'),
                    artist('Mitski'),
                ],
            },
        })
        renderPage()
        const discover = await waitFor(() => region('Artists to discover'))
        await within(discover).findByText('Mitski')
        expect(within(discover).queryByText('Björk')).toBeNull()
        expect(within(discover).queryByText('The Weeknd')).toBeNull()
    })

    test('liking an artist blocked under another spelling updates that row', async () => {
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [pref('Weeknd', 'block')] },
        })
        mockSearch.mockResolvedValue({
            data: { artists: [artist('The Weeknd')] },
        })
        renderPage()
        await waitFor(() => expect(mockGetPreferences).toHaveBeenCalled())
        fireEvent.change(screen.getByRole('searchbox'), {
            target: { value: 'weeknd' },
        })
        const like = await screen.findByRole(
            'button',
            { name: 'Like The Weeknd' },
            { timeout: 2000 },
        )
        await act(async () => {
            fireEvent.click(like)
        })
        expect(mockSavePreferencesBatch).toHaveBeenCalledWith({
            guildId: 'guild-1',
            items: [
                expect.objectContaining({
                    artistKey: 'weeknd',
                    artistName: 'Weeknd',
                    preference: 'prefer',
                }),
            ],
        })
    })

    test('"See all" searches, filters and sorts what you saved', async () => {
        mockGetPreferences.mockResolvedValue({
            data: {
                preferences: [
                    pref('Mitski', 'prefer', '2026-12-03T00:00:00.000Z'),
                    pref('Abba', 'prefer', '2026-12-01T00:00:00.000Z'),
                    pref('Radiohead', 'prefer', '2026-12-02T00:00:00.000Z'),
                    pref('Slipknot', 'block'),
                ],
            },
        })
        renderPage('/music/artists?view=liked')
        const names = () =>
            screen
                .getAllByTestId('artist-card')
                .map((card) => card.querySelector('p[title]')?.textContent)
        await waitFor(() =>
            expect(names()).toEqual(['Mitski', 'Radiohead', 'Abba']),
        )

        fireEvent.change(screen.getByRole('combobox'), {
            target: { value: 'az' },
        })
        expect(names()).toEqual(['Abba', 'Mitski', 'Radiohead'])

        fireEvent.change(
            screen.getByRole('searchbox', { name: 'Search your artists' }),
            { target: { value: 'radio' } },
        )
        expect(names()).toEqual(['Radiohead'])

        fireEvent.change(
            screen.getByRole('searchbox', { name: 'Search your artists' }),
            { target: { value: '' } },
        )
        fireEvent.click(screen.getByRole('radio', { name: "Don't recommend" }))
        expect(names()).toEqual(['Slipknot'])
    })

    test('"Edit" removes a liked artist in one tap', async () => {
        mockGetPreferences.mockResolvedValue({
            data: {
                preferences: [
                    pref('Radiohead', 'prefer'),
                    pref('Mitski', 'prefer'),
                ],
            },
        })
        renderPage()
        const liked = await waitFor(() => region('Artists you like'))
        const edit = await within(liked).findByRole('button', {
            name: 'Edit',
        })
        await act(async () => {
            fireEvent.click(edit)
        })
        await act(async () => {
            fireEvent.click(
                within(liked).getByRole('button', {
                    name: 'Remove Radiohead from your likes',
                }),
            )
        })
        expect(mockDeletePreference).toHaveBeenCalledWith(
            'radiohead',
            'guild-1',
        )
        await waitFor(() =>
            expect(within(liked).queryByText('Radiohead')).toBeNull(),
        )
        expect(
            within(liked).getByRole('button', {
                name: 'Remove Mitski from your likes',
            }),
        ).toBeInTheDocument()
        await waitFor(() => expect(mockToast).toHaveBeenCalled())
        expect(mockToast.mock.calls[0]?.[1]?.action?.label).toBe('Undo')
    })

    test('clicking the heart again removes the like', async () => {
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [pref('Radiohead', 'prefer')] },
        })
        renderPage()
        const liked = await waitFor(() => region('Artists you like'))
        const unlike = await within(liked).findByRole('button', {
            name: 'Remove like from Radiohead',
        })
        await act(async () => {
            fireEvent.click(unlike)
        })
        expect(mockDeletePreference).toHaveBeenCalledWith(
            'radiohead',
            'guild-1',
        )
        await waitFor(() =>
            expect(
                screen.getByText('No liked artists yet'),
            ).toBeInTheDocument(),
        )
    })

    test('a failed save rolls back and says so', async () => {
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [artist('Mitski')] },
        })
        mockSavePreferencesBatch.mockRejectedValue(new Error('down'))
        renderPage()
        const discover = await waitFor(() => region('Artists to discover'))
        const like = await within(discover).findByRole('button', {
            name: 'Like Mitski',
        })
        await act(async () => {
            fireEvent.click(like)
        })
        await waitFor(() =>
            expect(mockToastError).toHaveBeenCalledWith(
                "Couldn't save. Try again.",
            ),
        )
        expect(
            within(discover).getByRole('button', { name: 'Like Mitski' }),
        ).toHaveAttribute('aria-pressed', 'false')
    })

    test('blocked artists stay out of discovery and open from a link', async () => {
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [pref('Slipknot', 'block')] },
        })
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [artist('Slipknot'), artist('Mitski')] },
        })
        renderPage()

        await waitFor(() => expect(feedCards()).toEqual(['Mitski']))
        expect(
            screen.getByText(/You don't want to hear 1 artist/),
        ).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'See the list' }))
        expect(
            await screen.findByRole('heading', { name: "Don't recommend (1)" }),
        ).toBeInTheDocument()
        expect(
            screen.getByRole('radio', { name: "Don't recommend" }),
        ).toHaveAttribute('aria-checked', 'true')
        await act(async () => {
            fireEvent.click(
                screen.getByRole('button', {
                    name: 'Recommend Slipknot again',
                }),
            )
        })
        expect(mockDeletePreference).toHaveBeenCalledWith('slipknot', 'guild-1')
    })

    test('a block from a shelf saves at once and greys the card', async () => {
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [artist('Mitski')] },
        })
        renderPage()
        const discover = await waitFor(() => region('Artists to discover'))
        await act(async () => {
            fireEvent.click(
                await within(discover).findByRole('button', {
                    name: "Don't recommend Mitski",
                }),
            )
        })
        expect(mockSavePreferencesBatch).toHaveBeenCalledWith({
            guildId: 'guild-1',
            items: [expect.objectContaining({ preference: 'block' })],
        })
        expect(
            within(discover).getByRole('button', {
                name: 'Recommend Mitski again',
            }),
        ).toHaveAttribute('aria-pressed', 'true')
    })

    test('search replaces the shelves with results', async () => {
        mockSearch.mockResolvedValue({
            data: { artists: [artist('Thom Yorke')] },
        })
        renderPage()
        fireEvent.change(
            screen.getByRole('searchbox', { name: 'Search for an artist' }),
            {
                target: { value: 'thom' },
            },
        )
        await waitFor(() => expect(mockSearch).toHaveBeenCalledWith('thom'))
        expect(
            await screen.findByRole('heading', { name: 'Results for "thom"' }),
        ).toBeInTheDocument()
        expect(screen.getByText('Thom Yorke')).toBeInTheDocument()
        expect(
            screen.queryByRole('region', { name: 'Artists you like' }),
        ).toBeNull()
    })

    test('tells when search finds nothing or fails', async () => {
        mockSearch.mockResolvedValueOnce({ data: { artists: [] } })
        renderPage()
        const box = screen.getByRole('searchbox', {
            name: 'Search for an artist',
        })
        fireEvent.change(box, { target: { value: 'zzz' } })
        expect(
            await screen.findByText('No artist found for "zzz"'),
        ).toBeInTheDocument()

        mockSearch.mockRejectedValueOnce(new Error('down'))
        fireEvent.change(box, { target: { value: 'yyy' } })
        expect(
            await screen.findByText('Search failed. Try again in a moment.'),
        ).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
        expect(box).toHaveValue('')
    })

    test('see all lists every liked artist and goes back', async () => {
        mockGetPreferences.mockResolvedValue({
            data: {
                preferences: [
                    pref('Radiohead', 'prefer'),
                    pref('Muse', 'prefer'),
                ],
            },
        })
        renderPage('/music/artists?view=liked')
        expect(
            await screen.findByRole('heading', { name: '2 artists you like' }),
        ).toBeInTheDocument()
        expect(screen.getAllByTestId('artist-card')).toHaveLength(2)
        fireEvent.click(screen.getByRole('button', { name: 'Back' }))
        expect(
            await screen.findByRole('region', { name: 'Artists you like' }),
        ).toBeInTheDocument()
    })

    test('clicking an artist opens a similar shelf for it', async () => {
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [artist('Mitski')] },
        })
        mockGetRelated.mockResolvedValue({
            data: { artists: [artist('Japanese Breakfast')] },
        })
        renderPage()
        const discover = await waitFor(() => region('Artists to discover'))
        fireEvent.click(
            await within(discover).findByRole('button', {
                name: 'See artists similar to Mitski',
            }),
        )
        await waitFor(() => expect(feedCards()).toEqual(['Japanese Breakfast']))
        expect(
            within(feed()).getByRole('radio', { name: 'Like Mitski' }),
        ).toHaveAttribute('aria-checked', 'true')
        expect(mockGetRelated).toHaveBeenCalledWith('id-mitski', 'Mitski')
        expect(mockSavePreferencesBatch).not.toHaveBeenCalled()
    })

    test('drops answers for a server the user already left', async () => {
        let resolveOld: (v: unknown) => void = () => {}
        mockGetPreferences.mockImplementation((id: string) =>
            id === 'guild-1'
                ? new Promise((r) => {
                      resolveOld = r
                  })
                : Promise.resolve({
                      data: { preferences: [pref('Muse', 'prefer')] },
                  }),
        )
        const view = renderPage()
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: { id: 'guild-2', name: 'Other' },
        } as any)
        view.rerender(
            <MemoryRouter initialEntries={['/music/artists']}>
                <PreferredArtistsPage />
            </MemoryRouter>,
        )
        const liked = await waitFor(() => region('Artists you like'))
        await waitFor(() =>
            expect(within(liked).getByText('Muse')).toBeInTheDocument(),
        )
        await act(async () => {
            resolveOld({ data: { preferences: [pref('Radiohead', 'prefer')] } })
        })
        expect(within(liked).queryByText('Radiohead')).not.toBeInTheDocument()
        expect(within(liked).getByText('Muse')).toBeInTheDocument()
    })

    test('ignores a second click while the first save runs', async () => {
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [artist('Mitski')] },
        })
        let finish: (v: unknown) => void = () => {}
        mockSavePreferencesBatch.mockImplementationOnce(
            () =>
                new Promise((r) => {
                    finish = r
                }),
        )
        renderPage()
        const discover = await waitFor(() => region('Artists to discover'))
        fireEvent.click(
            await within(discover).findByRole('button', {
                name: 'Like Mitski',
            }),
        )
        fireEvent.click(
            within(discover).getByRole('button', {
                name: 'Remove like from Mitski',
            }),
        )
        expect(mockSavePreferencesBatch).toHaveBeenCalledTimes(1)
        expect(mockDeletePreference).not.toHaveBeenCalled()
        await act(async () => {
            finish({ data: { preferences: [pref('Mitski', 'prefer')] } })
        })
    })

    test('an artist unblocked comes back to discovery', async () => {
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [pref('Slipknot', 'block')] },
        })
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [artist('Slipknot')] },
        })
        renderPage('/music/artists?view=liked')
        fireEvent.click(
            await screen.findByRole('radio', { name: "Don't recommend" }),
        )
        await act(async () => {
            fireEvent.click(
                await screen.findByRole('button', {
                    name: 'Recommend Slipknot again',
                }),
            )
        })
        fireEvent.click(screen.getByRole('button', { name: 'Back' }))
        await waitFor(() => expect(feedCards()).toEqual(['Slipknot']))
    })

    test('retries a 503 quietly before showing suggestions', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        try {
            mockGetSuggestions
                .mockRejectedValueOnce(new ApiError(503, 'unavailable'))
                .mockResolvedValueOnce({
                    data: { artists: [artist('Mitski')] },
                })
            renderPage()
            await act(async () => {
                await vi.advanceTimersByTimeAsync(3_000)
            })
            await waitFor(() =>
                expect(screen.getByText('Mitski')).toBeInTheDocument(),
            )
            expect(mockGetSuggestions).toHaveBeenCalledTimes(2)
        } finally {
            vi.useRealTimers()
        }
    })

    test('shows Try again when suggestions fail, and retries', async () => {
        mockGetSuggestions
            .mockRejectedValueOnce(new Error('Network error'))
            .mockResolvedValueOnce({ data: { artists: [artist('Mitski')] } })
        renderPage()
        const retry = await screen.findByRole('button', { name: 'Try again' })
        await act(async () => {
            fireEvent.click(retry)
        })
        await waitFor(() =>
            expect(screen.getByText('Mitski')).toBeInTheDocument(),
        )
        expect(mockGetSuggestions).toHaveBeenCalledTimes(2)
    })
})
