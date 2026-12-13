import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import MusicPage from './Music'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { useMusicPlayer } from '@/hooks/useMusicPlayer'

vi.mock('@/hooks/useGuildSelection')
vi.mock('@/hooks/useMusicPlayer')
const childProps = vi.hoisted(() => ({
    search: null as null | {
        onPlay: (q: string, now?: boolean) => Promise<void>
    },
    importer: null as null | { onImport: (url: string) => Promise<void> },
}))
vi.mock('@/components/Music/SearchBar', () => ({
    default: (props: {
        onPlay: (q: string, now?: boolean) => Promise<void>
    }) => {
        childProps.search = props
        return <div data-testid='search-bar'>SearchBar</div>
    },
}))
vi.mock('@/components/Music/ImportPlaylist', () => ({
    default: (props: { onImport: (url: string) => Promise<void> }) => {
        childProps.importer = props
        return <div data-testid='import-playlist'>ImportPlaylist</div>
    },
}))
vi.mock('@/components/Music/QueueList', () => ({
    // `disabled` is deliberately NOT wired to the native `disabled` attribute:
    // Music.tsx's own `if (!controlsEnabled) return` guard (not QueueList's)
    // is what these tests exercise, so the buttons must stay clickable
    // regardless of `disabled` to prove the guard itself blocks the call.
    default: ({
        isLoading,
        disabled,
        onRemove,
        onMove,
        onClear,
    }: {
        isLoading?: boolean
        disabled?: boolean
        onRemove: (i: number) => void
        onMove: (from: number, to: number) => void
        onClear: () => void
    }) => (
        <div
            data-testid='queue-list'
            data-loading={String(Boolean(isLoading))}
            data-disabled={String(Boolean(disabled))}
        >
            QueueList
            <button onClick={() => onRemove(0)}>remove-track</button>
            <button onClick={() => onMove(0, 1)}>move-track</button>
            <button onClick={onClear}>clear-queue</button>
        </div>
    ),
}))
vi.mock('@/components/Music/AutoplayGenres', () => ({
    default: () => <div data-testid='autoplay-genres'>AutoplayGenres</div>,
}))
vi.mock('@/components/Music/AutoplayTelemetry', () => ({
    default: () => (
        <div data-testid='autoplay-telemetry'>AutoplayTelemetry</div>
    ),
}))

const mockGuild = { id: '123', name: 'Test Guild' }

const mockTrack = {
    id: '1',
    title: 'Test Song',
    author: 'Test Artist',
    url: 'https://youtube.com/watch?v=test',
    thumbnail: 'https://example.com/thumb.jpg',
    // The bot sends durationMS: milliseconds, like the position.
    duration: 180_000,
    durationFormatted: '3:00',
    requestedBy: 'User',
    source: 'youtube' as const,
}

const mockPlayer = {
    state: {
        isPlaying: false,
        isPaused: false,
        repeatMode: 'off' as const,
        voiceChannelName: null,
        tracks: [],
        position: 0,
        volume: 50,
        shuffled: false,
        guildId: '123',
        currentTrack: null,
        voiceChannelId: null,
        timestamp: Date.now(),
    },
    isConnected: true,
    isLoading: false,
    pendingAction: null,
    error: null,
    clearError: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    skip: vi.fn(),
    previous: vi.fn(),
    stop: vi.fn(),
    shuffle: vi.fn(),
    seek: vi.fn(),
    setVolume: vi.fn(),
    setRepeatMode: vi.fn(),
    removeTrack: vi.fn(),
    clearQueue: vi.fn(),
    importPlaylist: vi.fn(),
    moveTrack: vi.fn(),
}

describe('MusicPage', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(useMusicPlayer).mockReturnValue(mockPlayer as any)
    })

    test('shows no server message when no guild', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: null,
        } as any)
        const { container } = render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(
            screen.getByText('Select a server to control music playback'),
        ).toBeInTheDocument()
        // This EmptyState is the page's only content when no guild is
        // selected (Layout no longer provides a fallback heading), so it
        // must render an h1, not its default h2.
        expect(container.querySelectorAll('h1')).toHaveLength(1)
    })

    test('renders music player components when guild selected', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByText('Music Player')).toBeInTheDocument()
        expect(screen.getByText('Nothing playing')).toBeInTheDocument()
        expect(screen.getByTestId('search-bar')).toBeInTheDocument()
        expect(screen.getByTestId('import-playlist')).toBeInTheDocument()
        expect(screen.getByTestId('queue-list')).toBeInTheDocument()
        expect(screen.getByTestId('autoplay-genres')).toBeInTheDocument()
        expect(screen.getByTestId('autoplay-telemetry')).toBeInTheDocument()
    })

    test("renders exactly one H1 (Layout's header is a non-heading label)", () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const { container } = render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(container.querySelectorAll('h1')).toHaveLength(1)
    })

    test('passes isLoading to QueueList only before the first state arrives', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            lastStateUpdate: null,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByTestId('queue-list')).toHaveAttribute(
            'data-loading',
            'true',
        )
    })

    test('shows a loading skeleton before the first player state arrives', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            lastStateUpdate: null,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByTestId('now-playing-skeleton')).toBeInTheDocument()
        expect(screen.queryByText('Nothing playing')).not.toBeInTheDocument()
    })

    test('shows not connected message when no voice channel', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(
            screen.getByText('Not connected to a voice channel'),
        ).toBeInTheDocument()
    })

    test('shows connected channel name', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: { ...mockPlayer.state, voiceChannelName: 'General' },
            isConnected: true,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByText(/Connected to General/)).toBeInTheDocument()
    })

    test('shows reconnecting badge when disconnected', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            isConnected: false,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(
            screen.getByRole('status', { name: /Reconnecting/ }),
        ).toBeInTheDocument()
    })

    test('shows live badge when connected', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            isConnected: true,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(
            screen.getByRole('status', { name: /Connected/ }),
        ).toBeInTheDocument()
    })

    test('shows error message when player has error', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            error: 'Connection failed',
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByText('Connection failed')).toBeInTheDocument()
    })

    test('renders now playing hero when track is in queue', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: { ...mockPlayer.state, tracks: [mockTrack] },
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByText('Test Song')).toBeInTheDocument()
        expect(screen.getByText('Test Artist')).toBeInTheDocument()
        expect(screen.getByText('Now Playing')).toBeInTheDocument()
    })

    test('shows track thumbnail when available', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: { ...mockPlayer.state, tracks: [mockTrack] },
        } as any)
        const { container } = render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        const img = container.querySelector('img')
        expect(img).toHaveAttribute('src', mockTrack.thumbnail)
    })

    test('falls back to the YouTube frame, then a note, when the cover fails', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: {
                ...mockPlayer.state,
                tracks: [
                    {
                        ...mockTrack,
                        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
                    },
                ],
            },
        } as any)
        const { container } = render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        fireEvent.error(container.querySelector('img')!)
        expect(container.querySelector('img')).toHaveAttribute(
            'src',
            'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
        )
        fireEvent.error(container.querySelector('img')!)
        expect(container.querySelector('img')).toBeNull()
        expect(screen.getByTestId('track-cover-fallback')).toBeInTheDocument()
    })

    test('shows pause button when track is playing', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: {
                ...mockPlayer.state,
                tracks: [mockTrack],
                isPlaying: true,
            },
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(
            screen.getByRole('button', { name: 'Pause' }),
        ).toBeInTheDocument()
    })

    test('shows play button when track is paused', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: {
                ...mockPlayer.state,
                tracks: [mockTrack],
                isPlaying: false,
            },
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
    })

    test('calls resume when play button clicked while paused', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockResume = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: {
                ...mockPlayer.state,
                tracks: [mockTrack],
                isPlaying: false,
            },
            resume: mockResume,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        fireEvent.click(screen.getByRole('button', { name: 'Play' }))
        expect(mockResume).toHaveBeenCalledOnce()
    })

    test('calls pause when pause button clicked while playing', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockPause = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: {
                ...mockPlayer.state,
                tracks: [mockTrack],
                isPlaying: true,
            },
            pause: mockPause,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
        expect(mockPause).toHaveBeenCalledOnce()
    })

    test('wires queue remove/move/clear to the player when controls are enabled', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockRemoveTrack = vi.fn()
        const mockMoveTrack = vi.fn()
        const mockClearQueue = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            isConnected: true,
            isLoading: false,
            removeTrack: mockRemoveTrack,
            moveTrack: mockMoveTrack,
            clearQueue: mockClearQueue,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByTestId('queue-list')).toHaveAttribute(
            'data-disabled',
            'false',
        )
        fireEvent.click(screen.getByText('remove-track'))
        fireEvent.click(screen.getByText('move-track'))
        fireEvent.click(screen.getByText('clear-queue'))
        expect(mockRemoveTrack).toHaveBeenCalledWith(0)
        expect(mockMoveTrack).toHaveBeenCalledWith(0, 1)
        expect(mockClearQueue).toHaveBeenCalledOnce()
    })

    test('blocks queue remove/move/clear when controls are disabled (SSE disconnected)', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockRemoveTrack = vi.fn()
        const mockMoveTrack = vi.fn()
        const mockClearQueue = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            isConnected: false,
            removeTrack: mockRemoveTrack,
            moveTrack: mockMoveTrack,
            clearQueue: mockClearQueue,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByTestId('queue-list')).toHaveAttribute(
            'data-disabled',
            'true',
        )
        fireEvent.click(screen.getByText('remove-track'))
        fireEvent.click(screen.getByText('move-track'))
        fireEvent.click(screen.getByText('clear-queue'))
        expect(mockRemoveTrack).not.toHaveBeenCalled()
        expect(mockMoveTrack).not.toHaveBeenCalled()
        expect(mockClearQueue).not.toHaveBeenCalled()
    })

    test('calls previous when previous track button clicked', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockPrevious = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: { ...mockPlayer.state, tracks: [mockTrack] },
            previous: mockPrevious,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        fireEvent.click(screen.getByRole('button', { name: 'Previous track' }))
        expect(mockPrevious).toHaveBeenCalledOnce()
    })

    test('calls skip when next track button clicked', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockSkip = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: { ...mockPlayer.state, tracks: [mockTrack] },
            skip: mockSkip,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        fireEvent.click(screen.getByRole('button', { name: 'Next track' }))
        expect(mockSkip).toHaveBeenCalledOnce()
    })

    test('calls shuffle when shuffle button clicked', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockShuffle = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: { ...mockPlayer.state, tracks: [mockTrack] },
            shuffle: mockShuffle,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        fireEvent.click(screen.getByRole('button', { name: 'Shuffle' }))
        expect(mockShuffle).toHaveBeenCalledOnce()
    })

    test('calls setRepeatMode when repeat button clicked', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockSetRepeatMode = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: {
                ...mockPlayer.state,
                tracks: [mockTrack],
                repeatMode: 'off',
            },
            setRepeatMode: mockSetRepeatMode,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        fireEvent.click(screen.getByRole('button', { name: /Repeat: off/ }))
        expect(mockSetRepeatMode).toHaveBeenCalledWith('track')
    })

    test('cycles repeat mode from track to queue', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockSetRepeatMode = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: {
                ...mockPlayer.state,
                tracks: [mockTrack],
                repeatMode: 'track',
            },
            setRepeatMode: mockSetRepeatMode,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        fireEvent.click(screen.getByRole('button', { name: /Repeat: track/ }))
        expect(mockSetRepeatMode).toHaveBeenCalledWith('queue')
    })

    test('calls setVolume when volume slider changes', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockSetVolume = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: { ...mockPlayer.state, tracks: [mockTrack], volume: 50 },
            setVolume: mockSetVolume,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        const slider = screen.getByRole('slider', { name: 'Volume' })
        fireEvent.change(slider, { target: { value: '70' } })
        fireEvent.change(slider, { target: { value: '80' } })
        // Dragging only moves the thumb: one command when the drag ends.
        expect(mockSetVolume).not.toHaveBeenCalled()
        expect(slider).toHaveValue('80')
        fireEvent.pointerUp(slider)
        expect(mockSetVolume).toHaveBeenCalledTimes(1)
        expect(mockSetVolume).toHaveBeenCalledWith(80)
    })

    test('formats track position and duration', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: {
                ...mockPlayer.state,
                tracks: [mockTrack],
                // Milliseconds, as the bot sends them (streamTime).
                position: 65_000,
            },
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByText('1:05')).toBeInTheDocument()
        expect(screen.getByText('3:00')).toBeInTheDocument()
    })

    test('disables hero controls when SSE is disconnected', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockSkip = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: {
                ...mockPlayer.state,
                tracks: [mockTrack],
                isPlaying: true,
            },
            isConnected: false,
            skip: mockSkip,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        const pause = screen.getByRole('button', { name: 'Pause' })
        const next = screen.getByRole('button', { name: 'Next track' })
        const shuffle = screen.getByRole('button', { name: 'Shuffle' })
        expect(pause).toBeDisabled()
        expect(next).toBeDisabled()
        expect(shuffle).toBeDisabled()
        fireEvent.click(next)
        expect(mockSkip).not.toHaveBeenCalled()
    })

    test('disables hero controls and shows busy label while a command is pending', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const mockSkip = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            state: {
                ...mockPlayer.state,
                tracks: [mockTrack],
                isPlaying: true,
            },
            isLoading: true,
            pendingAction: 'volume',
            skip: mockSkip,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled()
        expect(
            screen.getByRole('button', { name: 'Next track' }),
        ).toBeDisabled()
        expect(screen.getByText('Working on that command…')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Next track' }))
        expect(mockSkip).not.toHaveBeenCalled()
    })

    test('dismisses the error alert', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            selectedGuild: mockGuild,
        } as any)
        const clearError = vi.fn()
        vi.mocked(useMusicPlayer).mockReturnValue({
            ...mockPlayer,
            error: 'volume: Command failed',
            clearError,
        } as any)
        render(
            <MemoryRouter>
                <MusicPage />
            </MemoryRouter>,
        )
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
        expect(clearError).toHaveBeenCalledOnce()
    })

    describe('streaming layout wiring', () => {
        function renderWith(overrides: Record<string, unknown> = {}) {
            vi.mocked(useGuildSelection).mockReturnValue({
                selectedGuild: mockGuild,
            } as any)
            vi.mocked(useMusicPlayer).mockReturnValue({
                ...mockPlayer,
                ...overrides,
            } as any)
            return render(
                <MemoryRouter>
                    <MusicPage />
                </MemoryRouter>,
            )
        }

        test('space toggles play and pause outside text fields', () => {
            const pause = vi.fn()
            const resume = vi.fn()
            renderWith({
                pause,
                resume,
                state: {
                    ...mockPlayer.state,
                    isPlaying: true,
                    tracks: [mockTrack],
                },
            })
            fireEvent.keyDown(window, { key: ' ' })
            expect(pause).toHaveBeenCalledOnce()
            fireEvent.keyDown(window, { key: ' ', ctrlKey: true })
            expect(pause).toHaveBeenCalledOnce()
            expect(resume).not.toHaveBeenCalled()
        })

        test('space resumes when paused and ignores inputs', () => {
            const resume = vi.fn()
            renderWith({ resume })
            const input = document.createElement('input')
            document.body.appendChild(input)
            fireEvent.keyDown(input, { key: ' ' })
            expect(resume).not.toHaveBeenCalled()
            fireEvent.keyDown(window, { key: ' ' })
            expect(resume).toHaveBeenCalledOnce()
            input.remove()
        })

        test('space does nothing while the player is not connected', () => {
            const resume = vi.fn()
            renderWith({ resume, isConnected: false })
            fireEvent.keyDown(window, { key: ' ' })
            expect(resume).not.toHaveBeenCalled()
        })

        test.each(['queue', 'autoplay'] as const)(
            'shows the repeat button for %s mode',
            (mode) => {
                renderWith({
                    state: {
                        ...mockPlayer.state,
                        tracks: [mockTrack],
                        repeatMode: mode,
                    },
                })
                const button = screen.getByRole('button', {
                    name: new RegExp(`Repeat`, 'i'),
                })
                expect(button.querySelector('svg')).not.toBeNull()
            },
        )

        test('search and import call the player and surface failures', async () => {
            const play = vi
                .fn()
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(false)
            const importPlaylist = vi
                .fn()
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(false)
            renderWith({ play, importPlaylist })
            await expect(
                childProps.search?.onPlay('song', true),
            ).resolves.toBeUndefined()
            expect(play).toHaveBeenCalledWith('song', undefined, true)
            await expect(childProps.search?.onPlay('song')).rejects.toThrow(
                'command failed',
            )
            await expect(
                childProps.importer?.onImport('https://x'),
            ).resolves.toBeUndefined()
            await expect(
                childProps.importer?.onImport('https://x'),
            ).rejects.toThrow('command failed')
        })

        test('search and import refuse while the player is not connected', async () => {
            const play = vi.fn()
            const importPlaylist = vi.fn()
            renderWith({ play, importPlaylist, isConnected: false })
            await expect(childProps.search?.onPlay('song')).rejects.toThrow(
                'Player is not connected',
            )
            await expect(
                childProps.importer?.onImport('https://x'),
            ).rejects.toThrow('Player is not connected')
            expect(play).not.toHaveBeenCalled()
            expect(importPlaylist).not.toHaveBeenCalled()
        })
    })
})
