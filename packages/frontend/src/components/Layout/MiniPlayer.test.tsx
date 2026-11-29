import { describe, test, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import MiniPlayer from './MiniPlayer'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { useMusicPlayer } from '@/hooks/useMusicPlayer'
import type { Guild } from '@/types'

vi.mock('@/hooks/useGuildSelection')
vi.mock('@/hooks/useMusicPlayer')

const guild: Guild = {
    id: '987654321',
    name: 'Test Server',
    icon: null,
    owner: true,
    permissions: '8',
    features: [],
    botAdded: true,
}

const track = {
    id: 't1',
    title: 'All The Small Things',
    author: 'blink-182',
    url: 'https://example.com/t1',
    duration: 168,
    durationFormatted: '2:48',
    source: 'spotify' as const,
}

function mockPlayer(overrides: Record<string, unknown> = {}) {
    const player = {
        state: {
            currentTrack: track,
            isPlaying: true,
            isPaused: false,
        },
        isConnected: true,
        isLoading: false,
        pendingAction: null,
        pause: vi.fn(),
        resume: vi.fn(),
        skip: vi.fn(),
        ...overrides,
    }
    vi.mocked(useMusicPlayer).mockReturnValue(
        player as unknown as ReturnType<typeof useMusicPlayer>,
    )
    return player
}

const renderMini = () =>
    render(
        <MemoryRouter>
            <MiniPlayer />
        </MemoryRouter>,
    )

describe('MiniPlayer', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(useGuildSelection).mockReturnValue({
            guilds: [guild],
            selectedGuild: guild,
            selectGuild: vi.fn(),
        })
    })

    test('shows the current track and links to the player', () => {
        mockPlayer()
        renderMini()
        expect(screen.getByText('All The Small Things')).toBeInTheDocument()
        expect(screen.getByText('blink-182')).toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: 'Open the player' }),
        ).toHaveAttribute('href', '/music')
    })

    test('pauses while playing and skips', () => {
        const player = mockPlayer()
        renderMini()
        fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
        fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
        expect(player.pause).toHaveBeenCalled()
        expect(player.skip).toHaveBeenCalled()
    })

    test('resumes when paused', () => {
        const player = mockPlayer({
            state: { currentTrack: track, isPlaying: false, isPaused: true },
        })
        renderMini()
        fireEvent.click(screen.getByRole('button', { name: 'Play' }))
        expect(player.resume).toHaveBeenCalled()
    })

    test('disables controls while disconnected', () => {
        mockPlayer({ isConnected: false })
        renderMini()
        expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled()
    })

    test('renders nothing when nothing is playing', () => {
        mockPlayer({
            state: { currentTrack: null, isPlaying: false, isPaused: false },
        })
        renderMini()
        expect(screen.queryByRole('region')).not.toBeInTheDocument()
    })

    test('renders nothing without a selected server', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            guilds: [],
            selectedGuild: null,
            selectGuild: vi.fn(),
        })
        renderMini()
        expect(useMusicPlayer).not.toHaveBeenCalled()
        expect(screen.queryByRole('region')).not.toBeInTheDocument()
    })
})
