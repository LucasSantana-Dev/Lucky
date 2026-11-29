import { describe, test, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import Layout from './Layout'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import type { Guild } from '@/types'

vi.mock('@/hooks/useGuildSelection')
vi.mock('./Sidebar', () => ({
    default: () => <aside data-testid='sidebar'>Sidebar</aside>,
}))
vi.mock('./MiniPlayer', () => ({
    default: () => <div data-testid='mini-player' />,
}))

const mockGuild: Guild = {
    id: '987654321',
    name: 'Test Server',
    icon: 'icon123',
    owner: true,
    permissions: '8',
    features: [],
    botAdded: true,
}

describe('Layout', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(useGuildSelection).mockReturnValue({
            guilds: [mockGuild],
            selectedGuild: mockGuild,
            selectGuild: vi.fn(),
        })
    })

    const renderLayout = (path = '/') =>
        render(
            <MemoryRouter initialEntries={[path]}>
                <Layout>
                    <div>Page content</div>
                </Layout>
            </MemoryRouter>,
        )

    test('opens a new page at its top', () => {
        const scrollTo = vi.fn()
        Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
            configurable: true,
            value: scrollTo,
        })
        renderLayout('/music')

        expect(scrollTo).toHaveBeenCalledWith({ top: 0 })
    })

    test('renders root route copy and active server panel', () => {
        renderLayout('/')

        expect(screen.getByTestId('sidebar')).toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: /skip to content/i }),
        ).toHaveAttribute('href', '#lucky-main-content')
        expect(screen.getByRole('main')).toHaveAttribute(
            'id',
            'lucky-main-content',
        )
        expect(screen.getByText('Overview')).toBeInTheDocument()
        // The page header owns the description; the top bar shows the title only.
        expect(
            screen.queryByText(
                'Listening activity and status for your server.',
            ),
        ).not.toBeInTheDocument()
        expect(
            screen.getByRole('search', { name: 'Search for a song' }),
        ).toBeInTheDocument()
        expect(screen.getByTestId('mini-player')).toBeInTheDocument()
        expect(
            screen.getByRole('button', {
                name: 'Active server: Test Server. Click to switch.',
            }),
        ).toBeInTheDocument()
        expect(screen.getByText('Test Server')).toBeInTheDocument()
    })

    test('skip link focuses the main content', () => {
        renderLayout('/')

        fireEvent.click(screen.getByRole('link', { name: /skip to content/i }))

        expect(screen.getByRole('main')).toHaveFocus()
    })

    test('renders music history route copy', () => {
        renderLayout('/music/history')

        expect(screen.getByText('Track History')).toBeInTheDocument()
        // The page header owns the description; the top bar shows the title only.
        expect(
            screen.queryByText(
                'Inspect recent playback and requester activity.',
            ),
        ).not.toBeInTheDocument()
    })

    test('renders music route copy', () => {
        renderLayout('/music/queue')

        expect(screen.getByText('Now playing')).toBeInTheDocument()
        // The page header owns the description; the top bar shows the title only.
        expect(
            screen.queryByText(
                'What is playing in your server, the queue and autoplay.',
            ),
        ).not.toBeInTheDocument()
    })

    test('the tab title follows the route after leaving a page with its own title', () => {
        function AdminPage() {
            const navigate = useNavigate()
            useEffect(() => {
                document.title = 'Admin - Lucky'
            }, [])
            return (
                <button
                    type='button'
                    onClick={() => navigate('/music/artists')}
                >
                    leave
                </button>
            )
        }
        render(
            <MemoryRouter initialEntries={['/admin']}>
                <Layout>
                    <Routes>
                        <Route path='/admin' element={<AdminPage />} />
                        <Route path='/music/artists' element={<div />} />
                    </Routes>
                </Layout>
            </MemoryRouter>,
        )
        expect(document.title).toBe('Admin - Lucky')

        fireEvent.click(screen.getByText('leave'))
        expect(document.title).toBe('Musical Taste - Lucky')
    })

    test('hides the mini player on the full player page only', () => {
        renderLayout('/music')
        expect(screen.queryByTestId('mini-player')).not.toBeInTheDocument()
    })

    test('renders fallback route copy without selected guild', () => {
        vi.mocked(useGuildSelection).mockReturnValue({
            guilds: [],
            selectedGuild: null,
            selectGuild: vi.fn(),
        })

        renderLayout('/unknown')

        expect(screen.getByText('Lucky Dashboard')).toBeInTheDocument()
        // The page header owns the description; the top bar shows the title only.
        expect(
            screen.queryByText(
                'Configure modules, moderation, and engagement workflows.',
            ),
        ).not.toBeInTheDocument()
        expect(
            screen.queryByRole('button', { name: /active server:/i }),
        ).not.toBeInTheDocument()
    })
})
