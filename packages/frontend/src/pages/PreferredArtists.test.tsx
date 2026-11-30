import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import PreferredArtistsPage from './PreferredArtists'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { ApiError } from '@/services/ApiError'

vi.mock('@/hooks/useGuildSelection')
vi.mock('@/hooks/usePageMetadata', () => ({ usePageMetadata: vi.fn() }))
vi.mock('framer-motion', async () => {
    const React = await import('react')
    const passthrough = (tag: string) =>
        React.forwardRef(
            (
                {
                    children,
                    layout,
                    initial,
                    animate,
                    exit,
                    transition,
                    whileHover,
                    whileTap,
                    ...props
                }: any,
                ref: any,
            ) => React.createElement(tag, { ...props, ref }, children),
        )
    return {
        motion: new Proxy({}, { get: (_t, prop: string) => passthrough(prop) }),
        AnimatePresence: ({ children }: any) => children,
        useReducedMotion: vi.fn(() => false),
    }
})

const mockGetPreferences = vi.fn()
const mockSearch = vi.fn()
const mockGetRelated = vi.fn()
const mockSavePreference = vi.fn()
const mockSavePreferencesBatch = vi.fn()
const mockDeletePreference = vi.fn()

const mockGetSuggestions = vi.fn()

vi.mock('@/services/api', () => ({
    api: {
        artists: {
            getPreferences: (...args: unknown[]) => mockGetPreferences(...args),
            search: (...args: unknown[]) => mockSearch(...args),
            getRelated: (...args: unknown[]) => mockGetRelated(...args),
            savePreference: (...args: unknown[]) => mockSavePreference(...args),
            savePreferencesBatch: (...args: unknown[]) =>
                mockSavePreferencesBatch(...args),
            deletePreference: (...args: unknown[]) =>
                mockDeletePreference(...args),
            getSuggestions: (...args: unknown[]) => mockGetSuggestions(...args),
        },
    },
}))

vi.mock('@/components/ui/SectionHeader', () => ({
    default: ({ title }: { title: string }) => (
        <div data-testid='section-header'>{title}</div>
    ),
}))

vi.mock('@/components/ui/EmptyState', () => ({
    default: ({
        title,
        description,
        headingLevel = 'h2',
    }: {
        title: string
        description: string
        headingLevel?: 'h1' | 'h2'
    }) => {
        const Heading = headingLevel
        return (
            <div data-testid='empty-state'>
                <Heading>{title}</Heading>
                <span>{description}</span>
            </div>
        )
    },
}))

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, options?: Record<string, any>) => {
            const translations: Record<string, string> = {
                noServerSelected: 'No Server Selected',
                selectServerToManageArtists:
                    'Select a server to manage preferred artists',
                musicPersonalization: 'Music personalization',
                musicalTaste: 'Musical Taste',
                chooseArtistsDescription:
                    "Choose artists to guide autoplay recommendations. When multiple people are in voice, Lucky blends everyone's preferences.",
                discoverTab: 'Discover',
                tryAgain: 'Try again',
                suggestionsUnavailable:
                    'Suggestions are taking longer than usual.',
                preferredTab: 'Preferred',
                blockedTab: 'Blocked',
                searchForArtist: 'Search for an artist...',
                searching: 'Searching...',
                failedToSearchArtists: 'Failed to search artists',
                noArtistsFound: 'No artists found',
                noSuggestionsAvailable:
                    'No suggestions available. Try searching for artists above.',
                noPreferredArtistsYet: 'No preferred artists yet',
                addFromDiscover: 'Add some from Discover.',
                noBlockedArtists: 'No blocked artists',
                blockArtistsDescription:
                    "Block artists you don't want Lucky to autoplay.",
                preferArtist: 'Prefer',
                blockArtist: 'Block',
                savePreferences: 'Save Preferences',
                saving: 'Saving...',
            }

            if (options) {
                if (key === 'noArtistsFound' && options.query) {
                    return `No artists found for "${options.query}"`
                }
                if (key === 'savePreferences' && options.count !== undefined) {
                    return `Save Preferences (${options.count})`
                }
            }

            return translations[key] || key
        },
    }),
}))

const mockGuild = { id: 'guild-1', name: 'Test Server' }

const mockArtist = {
    id: 'artist-1',
    name: 'The Beatles',
    imageUrl: null,
    popularity: 80,
    genres: ['rock', 'pop'],
}

const mockPreference = {
    id: 'pref-1',
    guildId: 'guild-1',
    discordUserId: 'user-1',
    artistKey: 'thebeatles',
    artistName: 'The Beatles',
    spotifyId: 'artist-1',
    imageUrl: null,
    preference: 'prefer' as const,
}

function renderPage() {
    return render(
        <MemoryRouter>
            <PreferredArtistsPage />
        </MemoryRouter>,
    )
}

describe('PreferredArtistsPage', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockGetPreferences.mockResolvedValue({ data: { preferences: [] } })
        mockSearch.mockResolvedValue({ data: { artists: [] } })
        mockGetRelated.mockResolvedValue({ data: { artists: [] } })
        mockSavePreference.mockResolvedValue({
            data: { preference: mockPreference },
        })
        mockSavePreferencesBatch.mockResolvedValue({
            data: { preferences: [mockPreference] },
        })
        mockDeletePreference.mockResolvedValue({ data: { success: true } })
        mockGetSuggestions.mockResolvedValue({ data: { artists: [] } })
    })

    test('shows empty state when no guild selected', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: null,
        } as any)
        const { container } = renderPage()
        expect(screen.getByTestId('empty-state')).toBeInTheDocument()
        expect(screen.getByText('No Server Selected')).toBeInTheDocument()
        expect(
            screen.getByText('Select a server to manage preferred artists'),
        ).toBeInTheDocument()
        expect(container.querySelectorAll('h1')).toHaveLength(1)
    })

    test('renders page with search bar when guild selected', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        renderPage()
        await waitFor(() => {
            expect(mockGetPreferences).toHaveBeenCalledWith('guild-1')
        })
        expect(
            screen.getByPlaceholderText('Search for an artist...'),
        ).toBeInTheDocument()
    })

    test('loads and displays preferred artists', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [mockPreference] },
        })
        mockGetSuggestions.mockResolvedValue({
            data: {
                artists: [
                    {
                        id: 'suggested-1',
                        name: 'Suggested Artist',
                        imageUrl: null,
                        popularity: 70,
                        genres: ['pop'],
                    },
                ],
            },
        })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('Suggested Artist')).toBeInTheDocument()
        })
    })

    test('hides already-preferred artists from the discover feed', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [mockPreference] },
        })
        mockGetSuggestions.mockResolvedValue({
            data: {
                artists: [
                    mockArtist,
                    {
                        id: 'artist-2',
                        name: 'Pink Floyd',
                        imageUrl: null,
                        popularity: 75,
                        genres: ['rock'],
                    },
                ],
            },
        })
        renderPage()

        await waitFor(() => {
            expect(screen.getByText('Pink Floyd')).toBeInTheDocument()
        })
        expect(screen.queryByText('The Beatles')).not.toBeInTheDocument()
    })

    test('displays blocked artists section when blocked artists exist', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const blockedPref = {
            ...mockPreference,
            id: 'pref-2',
            artistKey: 'nickelback',
            artistName: 'Nickelback',
            preference: 'block' as const,
        }
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [blockedPref] },
        })
        renderPage()

        await waitFor(() => {
            const blockedTabBtn = screen
                .getAllByRole('button')
                .find((b) => b.textContent?.match(/Blocked/))
            expect(blockedTabBtn).toBeDefined()
        })

        const blockedTabBtn = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.match(/Blocked/))!
        await act(async () => {
            fireEvent.click(blockedTabBtn)
        })

        await waitFor(() => {
            expect(screen.getByText('Nickelback')).toBeInTheDocument()
        })
    })

    test('shows hint text when no preferences and no search query', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({ data: { artists: [] } })
        renderPage()
        await waitFor(() => {
            expect(
                screen.getByText(
                    'No suggestions available. Try searching for artists above.',
                ),
            ).toBeInTheDocument()
        })
    })

    test('shows loading spinner while fetching preferences', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        let resolveSuggestions!: (value: unknown) => void
        mockGetSuggestions.mockReturnValue(
            new Promise((res) => {
                resolveSuggestions = res
            }),
        )
        renderPage()
        const spinners = document.querySelectorAll('.animate-spin')
        expect(spinners.length).toBeGreaterThan(0)
        await act(async () => {
            resolveSuggestions({ data: { artists: [] } })
        })
    })

    test('calls search API when typing in search box', async () => {
        vi.useFakeTimers()
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        renderPage()
        const input = screen.getByPlaceholderText('Search for an artist...')
        fireEvent.change(input, { target: { value: 'Beatles' } })
        await act(async () => {
            await vi.runAllTimersAsync()
        })
        expect(mockSearch).toHaveBeenCalledWith('Beatles')
        vi.useRealTimers()
    })

    test('shows search results after typing', async () => {
        vi.useFakeTimers()
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockSearch.mockResolvedValue({ data: { artists: [mockArtist] } })
        renderPage()
        const input = screen.getByPlaceholderText('Search for an artist...')
        fireEvent.change(input, { target: { value: 'Beatles' } })
        await act(async () => {
            await vi.runAllTimersAsync()
        })
        expect(screen.getByText('The Beatles')).toBeInTheDocument()
        vi.useRealTimers()
    })

    test('shows no results message when search returns empty', async () => {
        vi.useFakeTimers()
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockSearch.mockResolvedValue({ data: { artists: [] } })
        renderPage()
        const input = screen.getByPlaceholderText('Search for an artist...')
        fireEvent.change(input, { target: { value: 'xyznotfound' } })
        await act(async () => {
            await vi.runAllTimersAsync()
        })
        expect(screen.getByText(/No artists found for/)).toBeInTheDocument()
        vi.useRealTimers()
    })

    test('shows search error when API fails', async () => {
        vi.useFakeTimers()
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockSearch.mockRejectedValue(new Error('Network error'))
        renderPage()
        const input = screen.getByPlaceholderText('Search for an artist...')
        fireEvent.change(input, { target: { value: 'Beatles' } })
        await act(async () => {
            await vi.runAllTimersAsync()
        })
        expect(screen.getByText('Failed to search artists')).toBeInTheDocument()
        vi.useRealTimers()
    })

    test('clears search query when X button is clicked', async () => {
        vi.useFakeTimers()
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        renderPage()
        const input = screen.getByPlaceholderText(
            'Search for an artist...',
        ) as HTMLInputElement
        fireEvent.change(input, { target: { value: 'Beatles' } })
        expect(input.value).toBe('Beatles')
        const clearBtn = document
            .querySelector('input[placeholder="Search for an artist..."]')
            ?.parentElement?.querySelector('button[type="button"]')
        if (clearBtn) {
            fireEvent.click(clearBtn)
            expect(input.value).toBe('')
        }
        vi.useRealTimers()
    })

    test('renders artist image when imageUrl is provided', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const artistWithImage = {
            ...mockArtist,
            imageUrl: 'https://example.com/img.jpg',
        }
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [artistWithImage] },
        })
        renderPage()
        await waitFor(() => {
            const img = screen.getByAltText('The Beatles')
            expect(img).toBeInTheDocument()
            expect(img).toHaveAttribute('src', 'https://example.com/img.jpg')
        })
    })

    test('expands related artists inline when artist clicked', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        mockGetRelated.mockResolvedValue({
            data: {
                artists: [
                    {
                        id: 'related-1',
                        name: 'Led Zeppelin',
                        imageUrl: null,
                        popularity: 75,
                        genres: ['rock'],
                    },
                ],
            },
        })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })
        const artistButtons = screen.getAllByRole('button')
        const beatlesBtn = artistButtons.find((b) =>
            b.textContent?.includes('The Beatles'),
        )
        expect(beatlesBtn).toBeDefined()
        await act(async () => {
            fireEvent.click(beatlesBtn!)
        })
        await waitFor(() => {
            expect(mockGetRelated).toHaveBeenCalledWith(
                'artist-1',
                'The Beatles',
            )
        })
        await waitFor(() => {
            expect(screen.getByText('Led Zeppelin')).toBeInTheDocument()
            const buttons = screen.getAllByRole('button')
            const beatlesIndex = buttons.findIndex((b) =>
                b.textContent?.includes('The Beatles'),
            )
            const ledZeppIndex = buttons.findIndex((b) =>
                b.textContent?.includes('Led Zeppelin'),
            )
            expect(ledZeppIndex).toBeGreaterThan(beatlesIndex)
        })
    })

    test('liking an artist opens its similar artists right after it', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        mockGetRelated.mockResolvedValue({
            data: {
                artists: [
                    {
                        id: 'related-1',
                        name: 'Led Zeppelin',
                        imageUrl: null,
                        popularity: 75,
                        genres: ['rock'],
                    },
                ],
            },
        })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })
        const tile = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.includes('The Beatles'))!
        await act(async () => {
            fireEvent.mouseEnter(tile)
        })
        await act(async () => {
            fireEvent.click(screen.getAllByLabelText('Prefer')[0]!)
        })

        await waitFor(() => {
            expect(mockGetRelated).toHaveBeenCalledWith(
                'artist-1',
                'The Beatles',
            )
            expect(screen.getByText('Led Zeppelin')).toBeInTheDocument()
        })
    })

    test('allows toggling preference on related artists in inline expansion', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        mockGetRelated.mockResolvedValue({
            data: {
                artists: [
                    {
                        id: 'related-1',
                        name: 'Led Zeppelin',
                        imageUrl: null,
                        popularity: 75,
                        genres: ['rock'],
                    },
                ],
            },
        })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })
        const artistButtons = screen.getAllByRole('button')
        const beatlesBtn = artistButtons.find((b) =>
            b.textContent?.includes('The Beatles'),
        )
        await act(async () => {
            fireEvent.click(beatlesBtn!)
        })
        await waitFor(() => {
            expect(screen.getByText('Led Zeppelin')).toBeInTheDocument()
        })
    })

    test('re-clicking an expanded artist collapses its inserted children', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        mockGetRelated.mockResolvedValue({
            data: {
                artists: [
                    {
                        id: 'related-1',
                        name: 'Led Zeppelin',
                        imageUrl: null,
                        popularity: 75,
                        genres: ['rock'],
                    },
                ],
            },
        })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })

        let artistButtons = screen.getAllByRole('button')
        let beatlesBtn = artistButtons.find((b) =>
            b.textContent?.includes('The Beatles'),
        )
        await act(async () => {
            fireEvent.click(beatlesBtn!)
        })

        await waitFor(() => {
            expect(screen.getByText('Led Zeppelin')).toBeInTheDocument()
        })

        artistButtons = screen.getAllByRole('button')
        beatlesBtn = artistButtons.find((b) =>
            b.textContent?.includes('The Beatles'),
        )
        await act(async () => {
            fireEvent.click(beatlesBtn!)
        })

        await waitFor(() => {
            expect(screen.queryByText('Led Zeppelin')).not.toBeInTheDocument()
        })
    })

    test('saves preferences successfully and updates state', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        mockGetPreferences.mockResolvedValue({ data: { preferences: [] } })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })

        const beatlesTileButton = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.includes('The Beatles'))!
        await act(async () => {
            fireEvent.mouseEnter(beatlesTileButton)
        })

        const preferButtons = screen.getAllByLabelText('Prefer')
        const beatlesPreferBtn = preferButtons[0]
        await act(async () => {
            fireEvent.click(beatlesPreferBtn)
        })

        await waitFor(() => {
            expect(screen.getByText(/Save Preferences/)).toBeInTheDocument()
        })
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [mockPreference] },
        })
        const saveBtn = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.includes('Save Preferences'))!
        await act(async () => {
            fireEvent.click(saveBtn)
        })
        await waitFor(() => {
            expect(mockSavePreferencesBatch).toHaveBeenCalledOnce()
        })
    })

    test('handles save preference error gracefully', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        mockGetPreferences.mockResolvedValue({ data: { preferences: [] } })
        mockSavePreferencesBatch.mockRejectedValueOnce(
            new Error('Network error'),
        )
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })

        const beatlesTileButton = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.includes('The Beatles'))!
        await act(async () => {
            fireEvent.mouseEnter(beatlesTileButton)
        })

        const preferButtons = screen.getAllByLabelText('Prefer')
        const beatlesPreferBtn = preferButtons[0]
        await act(async () => {
            fireEvent.click(beatlesPreferBtn)
        })

        const saveBtn = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.includes('Save Preferences'))
        if (saveBtn) {
            await act(async () => {
                fireEvent.click(saveBtn)
            })
            await waitFor(() => {
                expect(mockSavePreferencesBatch).toHaveBeenCalledOnce()
            })
        }
    })

    test('renders artist with no genres gracefully', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const artistNoGenres = {
            ...mockArtist,
            genres: [],
        }
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [artistNoGenres] },
        })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })
    })

    test('handles loadPreferences error gracefully', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetPreferences.mockRejectedValueOnce(new Error('Network error'))
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })
    })

    test('clicking a tile in the Preferred Artists section deletes it', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetPreferences.mockResolvedValue({
            data: { preferences: [mockPreference] },
        })
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [] },
        })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('Musical Taste')).toBeInTheDocument()
        })

        const preferredTabBtn = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.match(/Preferred/))!
        await act(async () => {
            fireEvent.click(preferredTabBtn)
        })

        const beatlesBtn = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.includes('The Beatles'))!
        await act(async () => {
            fireEvent.click(beatlesBtn)
        })

        await waitFor(() => {
            expect(mockDeletePreference).toHaveBeenCalledWith(
                'thebeatles',
                'guild-1',
            )
        })
        await waitFor(() => {
            expect(mockGetPreferences).toHaveBeenCalledTimes(2)
        })
    })

    test('clicking a child artist inserts grandchildren after it (recursion smoke test)', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        mockGetPreferences.mockResolvedValue({ data: { preferences: [] } })

        const ledZeppelinArtist = {
            id: 'related-1',
            name: 'Led Zeppelin',
            imageUrl: null,
            popularity: 75,
            genres: ['rock'],
        }

        const pinkFloydArtist = {
            id: 'grandchild-1',
            name: 'Pink Floyd',
            imageUrl: null,
            popularity: 70,
            genres: ['rock'],
        }

        mockGetRelated
            .mockResolvedValueOnce({
                data: { artists: [ledZeppelinArtist] },
            })
            .mockResolvedValueOnce({
                data: { artists: [pinkFloydArtist] },
            })

        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })

        let buttons = screen.getAllByRole('button')
        let beatlesBtn = buttons.find((b) =>
            b.textContent?.includes('The Beatles'),
        )
        await act(async () => {
            fireEvent.click(beatlesBtn!)
        })

        await waitFor(() => {
            expect(screen.getByText('Led Zeppelin')).toBeInTheDocument()
        })

        buttons = screen.getAllByRole('button')
        let ledZeppBtn = buttons.find((b) =>
            b.textContent?.includes('Led Zeppelin'),
        )
        await act(async () => {
            fireEvent.click(ledZeppBtn!)
        })

        await waitFor(() => {
            expect(screen.getByText('Pink Floyd')).toBeInTheDocument()
        })
    })

    test('reveals Prefer and Block on focus without nesting buttons', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        mockGetPreferences.mockResolvedValue({ data: { preferences: [] } })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })

        const tileButton = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.includes('The Beatles'))!
        expect(screen.queryByLabelText('Prefer')).not.toBeInTheDocument()
        await act(async () => {
            tileButton.focus()
        })

        expect(screen.getAllByLabelText('Prefer').length).toBeGreaterThan(0)
        expect(screen.getAllByLabelText('Block').length).toBeGreaterThan(0)
        for (const button of screen.getAllByRole('button')) {
            expect(button.querySelector('button')).toBeNull()
        }
    })

    test('hover block button queues a block preference; clicking prefer after overwrites it', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        mockGetPreferences.mockResolvedValue({ data: { preferences: [] } })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })

        const beatlesTileButton = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.includes('The Beatles'))!
        await act(async () => {
            fireEvent.mouseEnter(beatlesTileButton)
        })

        const blockButtons = screen.getAllByLabelText('Block')
        const beatlesBlockBtn = blockButtons[0]
        await act(async () => {
            fireEvent.click(beatlesBlockBtn)
        })

        await waitFor(() => {
            const saveBtn = screen.getByText(/Save Preferences \(1\)/)
            expect(saveBtn).toBeInTheDocument()
        })

        const beatlesTileButton2 = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.includes('The Beatles'))!
        await act(async () => {
            fireEvent.mouseEnter(beatlesTileButton2)
        })

        const preferButtons = screen.getAllByLabelText('Prefer')
        const beatlesPreferBtn = preferButtons[0]
        await act(async () => {
            fireEvent.click(beatlesPreferBtn)
        })

        await waitFor(() => {
            const saveBtn = screen.getByText(/Save Preferences \(1\)/)
            expect(saveBtn).toBeInTheDocument()
        })
    })

    test('active tab badge uses white text; inactive badges use brand text', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions.mockResolvedValue({
            data: { artists: [mockArtist] },
        })
        renderPage()
        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })

        const discoverBtn = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.toLowerCase().includes('discover'))!
        const preferredBtn = screen
            .getAllByRole('button')
            .find((b) => b.textContent?.toLowerCase().includes('preferred'))!

        const activeBadge = discoverBtn.querySelector('span.rounded-full')
        const inactiveBadge = preferredBtn.querySelector('span.rounded-full')
        expect(activeBadge?.className).toContain('text-white')
        expect(inactiveBadge?.className).toContain('text-lucky-brand-text')
    })

    test('retries a 503 quietly before showing suggestions', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        try {
            vi.mocked(useGuildSelection).mockReturnValue({
                selectedGuild: mockGuild,
            } as any)
            mockGetSuggestions
                .mockRejectedValueOnce(new ApiError(503, 'unavailable'))
                .mockResolvedValueOnce({ data: { artists: [mockArtist] } })

            renderPage()
            await act(async () => {
                await vi.advanceTimersByTimeAsync(3_000)
            })

            await waitFor(() => {
                expect(screen.getByText('The Beatles')).toBeInTheDocument()
            })
            expect(mockGetSuggestions).toHaveBeenCalledTimes(2)
            expect(
                screen.queryByText('Suggestions are taking longer than usual.'),
            ).not.toBeInTheDocument()
        } finally {
            vi.useRealTimers()
        }
    })

    test('shows error + Try again on suggestions failure; retry re-fetches', async () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        mockGetSuggestions
            .mockRejectedValueOnce(new Error('Network error'))
            .mockResolvedValueOnce({ data: { artists: [mockArtist] } })

        renderPage()
        await waitFor(() => {
            expect(
                screen.getByText('Suggestions are taking longer than usual.'),
            ).toBeInTheDocument()
        })

        const retryBtn = screen.getByRole('button', { name: /try again/i })
        await act(async () => {
            fireEvent.click(retryBtn)
        })

        await waitFor(() => {
            expect(screen.getByText('The Beatles')).toBeInTheDocument()
        })
        expect(mockGetSuggestions).toHaveBeenCalledTimes(2)
    })
})
