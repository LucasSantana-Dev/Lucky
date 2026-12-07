import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { UPDATES_FOLLOW_URL } from '@lucky/shared/constants'
import { ADMIN_PATHS } from './navConfig'
import Sidebar from './Sidebar'
import { useAuthStore } from '@/stores/authStore'
import { useGuildStore } from '@/stores/guildStore'
import { useFeatureFlagsStore } from '@/stores/featureFlagsStore'
import type { User, Guild } from '@/types'
import type { EffectiveAccessMap } from '@/types/rbac'

vi.mock('@/stores/authStore')
vi.mock('@/stores/guildStore')

const mockUser: User = {
    id: '123456789',
    username: 'TestUser',
    discriminator: '1234',
    avatar: 'avatar123',
}

const mockGuild: Guild = {
    id: '987654321',
    name: 'Test Server',
    icon: 'icon123',
    owner: true,
    permissions: '8',
    features: [],
    botAdded: true,
}

const mockGuild2: Guild = {
    id: '111222333',
    name: 'Another Server',
    icon: null,
    owner: false,
    permissions: '0',
    features: [],
    botAdded: true,
}

const ACCESS_NONE: EffectiveAccessMap = {
    overview: 'none',
    settings: 'none',
    moderation: 'none',
    automation: 'none',
    music: 'none',
    integrations: 'none',
}

describe('Sidebar', () => {
    const mockLogout = vi.fn()
    const mockSelectGuild = vi.fn()
    const mockFetchGuilds = vi.fn()
    const mockSetSelectedGuild = vi.fn()
    const mockUpdateServerSettings = vi.fn()

    function mockGuildStoreState(
        overrides: Partial<ReturnType<typeof useGuildStore>>,
    ) {
        vi.mocked(useGuildStore).mockReturnValue({
            guilds: [mockGuild, mockGuild2],
            selectedGuild: mockGuild,
            selectedGuildId: mockGuild.id,
            isLoading: false,
            guildLoadError: null,
            memberContext: null,
            memberContextLoading: false,
            serverSettings: null,
            fetchGuilds: mockFetchGuilds,
            selectGuild: mockSelectGuild,
            fetchMemberContext: vi.fn(),
            setSelectedGuild: mockSetSelectedGuild,
            getSelectedGuild: vi.fn(),
            updateServerSettings: mockUpdateServerSettings,
            ...overrides,
        })
    }

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(useAuthStore).mockReturnValue({
            user: mockUser,
            isAuthenticated: true,
            isLoading: false,
            isDeveloper: false,
            login: vi.fn(),
            logout: mockLogout,
            checkAuth: vi.fn(),
            checkDeveloperStatus: vi.fn(),
        })
        mockGuildStoreState({})
        useFeatureFlagsStore.setState({
            flags: { SPOTIFY_INTEGRATION: true, MANAGEMENT_SUITE: true },
            status: 'ready',
        })
    })

    const renderSidebar = (initialRoute = '/') => {
        return render(
            <MemoryRouter initialEntries={[initialRoute]}>
                <Sidebar />
            </MemoryRouter>,
        )
    }

    const openMoreTools = () =>
        userEvent
            .setup()
            .click(screen.getByRole('button', { name: /More tools/i }))

    test('renders the music-first navigation with listening links first', () => {
        renderSidebar()

        const links = screen.getAllByRole('link').map((a) => a.textContent)
        expect(links.indexOf('Now playing')).toBeLessThan(
            links.indexOf('Overview'),
        )
        expect(screen.getByText('Track History')).toBeInTheDocument()
        expect(screen.getByText('Server Settings')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Spotify' })).toHaveAttribute(
            'href',
            '/spotify',
        )
    })

    test('hides Spotify while SPOTIFY_INTEGRATION is off', () => {
        useFeatureFlagsStore.setState({
            flags: { SPOTIFY_INTEGRATION: false },
            status: 'ready',
        })
        renderSidebar()

        expect(
            screen.queryByRole('link', { name: 'Spotify' }),
        ).not.toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: 'Last.fm' }),
        ).toBeInTheDocument()
    })

    test('keeps Spotify hidden until the flags arrive', () => {
        useFeatureFlagsStore.setState({ flags: {}, status: 'loading' })
        renderSidebar()

        expect(
            screen.queryByRole('link', { name: 'Spotify' }),
        ).not.toBeInTheDocument()
    })

    test('links to the updates channel servers can follow', () => {
        renderSidebar()

        const link = screen.getByRole('link', { name: 'Follow updates' })
        expect(link).toHaveAttribute('href', UPDATES_FOLLOW_URL)
        expect(link).toHaveAttribute('target', '_blank')
    })

    test('keeps the older tools collapsed under More tools', async () => {
        renderSidebar()

        const toggle = screen.getByRole('button', { name: /More tools/i })
        expect(toggle).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByText('Features')).not.toBeInTheDocument()
        expect(screen.queryByText('Mod Cases')).not.toBeInTheDocument()

        await openMoreTools()

        expect(toggle).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByText('Features')).toBeInTheDocument()
    })

    test('hides the server management tools while MANAGEMENT_SUITE is off', async () => {
        useFeatureFlagsStore.setState({
            flags: { SPOTIFY_INTEGRATION: true, MANAGEMENT_SUITE: false },
            status: 'ready',
        })
        renderSidebar()
        await openMoreTools()

        for (const name of [
            'Mod Cases',
            'Auto-Moderation',
            'Server Logs',
            'Batch Jobs',
            'Reaction Roles',
            'Roles',
            'Level System',
            'Twitch',
        ]) {
            expect(screen.queryByRole('link', { name })).not.toBeInTheDocument()
        }
        expect(
            screen.getByRole('link', { name: 'Configuration' }),
        ).toHaveAttribute('href', '/config')
        expect(
            screen.getByRole('link', { name: 'Features' }),
        ).toBeInTheDocument()
    })

    test('links to config and batch jobs for everyone', async () => {
        renderSidebar()
        await openMoreTools()

        expect(
            screen.getByRole('link', { name: 'Configuration' }),
        ).toHaveAttribute('href', '/config')
        expect(
            screen.getByRole('link', { name: 'Batch Jobs' }),
        ).toHaveAttribute('href', '/batch-jobs')
    })

    test('ADMIN_PATHS covers the admin sidebar links', () => {
        expect(ADMIN_PATHS).toEqual(['/admin', '/admin/support'])
    })

    test('hides the admin support link from non-developers', () => {
        renderSidebar()

        expect(
            screen.queryByRole('link', { name: 'Support Reports' }),
        ).not.toBeInTheDocument()
    })

    test('shows the admin support link to developers', () => {
        vi.mocked(useAuthStore).mockReturnValue({
            user: mockUser,
            isAuthenticated: true,
            isLoading: false,
            isDeveloper: true,
            login: vi.fn(),
            logout: mockLogout,
            checkAuth: vi.fn(),
            checkDeveloperStatus: vi.fn(),
        })
        renderSidebar()

        expect(
            screen.getByRole('link', { name: 'Support Reports' }),
        ).toHaveAttribute('href', '/admin/support')
    })

    function mockAdmin(state: Record<string, unknown>) {
        const auth = {
            user: mockUser,
            isAuthenticated: true,
            isLoading: false,
            isDeveloper: false,
            login: vi.fn(),
            logout: mockLogout,
            checkAuth: vi.fn(),
            checkDeveloperStatus: vi.fn(),
            ...state,
        }
        vi.mocked(useAuthStore).mockImplementation(((selector?: unknown) =>
            typeof selector === 'function'
                ? selector(auth)
                : auth) as unknown as typeof useAuthStore)
    }

    test('under /admin the admin sidebar replaces the main one', async () => {
        mockAdmin({ adminRole: 'support' })
        renderSidebar('/admin/support')

        const nav = await screen.findByRole('navigation', {
            name: 'Admin sections',
        })
        expect(nav).toBeInTheDocument()
        expect(
            screen.queryByRole('navigation', { name: 'Main navigation' }),
        ).not.toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: 'Back to dashboard' }),
        ).toHaveAttribute('href', '/')
        // Support only sees its four pages, and the current one is active.
        expect(
            Array.from(nav.querySelectorAll('a')).map((a) => a.textContent),
        ).toEqual(['Overview', 'Live', 'Servers', 'Support'])
        expect(screen.getByRole('link', { name: 'Support' })).toHaveAttribute(
            'aria-current',
            'page',
        )
    })

    test('outside /admin an admin keeps the main sidebar', () => {
        mockAdmin({ adminRole: 'developer' })
        renderSidebar('/admin-notes')

        expect(
            screen.getByRole('navigation', { name: 'Main navigation' }),
        ).toBeInTheDocument()
        expect(
            screen.queryByRole('navigation', { name: 'Admin sections' }),
        ).not.toBeInTheDocument()
    })

    test('someone without an admin role keeps the main sidebar on /admin', () => {
        renderSidebar('/admin/overview')

        expect(
            screen.getByRole('navigation', { name: 'Main navigation' }),
        ).toBeInTheDocument()
        expect(
            screen.queryByRole('navigation', { name: 'Admin sections' }),
        ).not.toBeInTheDocument()
    })

    test('highlights active link based on current route', () => {
        renderSidebar('/features')

        const featuresLink = screen.getByText('Features').closest('a')
        const dashboardLink = screen.getByText('Overview').closest('a')

        expect(featuresLink).toHaveAttribute('aria-current', 'page')
        expect(featuresLink).toHaveAttribute('data-active', 'true')
        expect(dashboardLink).not.toHaveAttribute('aria-current')
        expect(dashboardLink).toHaveAttribute('data-active', 'false')
    })

    test('activates the exact-match child route, not its parent, on /music/history', () => {
        renderSidebar('/music/history')

        const musicLink = screen.getByText('Now playing').closest('a')
        const historyLink = screen.getByText('Track History').closest('a')
        expect(musicLink).toHaveAttribute('data-active', 'false')
        expect(musicLink).not.toHaveAttribute('aria-current')
        expect(historyLink).toHaveAttribute('data-active', 'true')
        expect(historyLink).toHaveAttribute('aria-current', 'page')
    })

    test('activates only Now playing on /music', () => {
        renderSidebar('/music')

        const musicLink = screen.getByText('Now playing').closest('a')
        const historyLink = screen.getByText('Track History').closest('a')
        const artistsLink = screen.getByText('Musical Taste').closest('a')
        expect(musicLink).toHaveAttribute('data-active', 'true')
        expect(historyLink).toHaveAttribute('data-active', 'false')
        expect(artistsLink).toHaveAttribute('data-active', 'false')
    })

    test('activates only Musical Taste on /music/artists', () => {
        renderSidebar('/music/artists')

        const musicLink = screen.getByText('Now playing').closest('a')
        const artistsLink = screen.getByText('Musical Taste').closest('a')
        expect(musicLink).toHaveAttribute('data-active', 'false')
        expect(artistsLink).toHaveAttribute('data-active', 'true')
        expect(artistsLink).toHaveAttribute('aria-current', 'page')
    })

    test('activates a non-music parent route via prefix on a nested sub-route (/settings/advanced)', () => {
        renderSidebar('/settings/advanced')

        const settingsLink = screen.getByText('Server Settings').closest('a')
        const dashboardLink = screen.getByText('Overview').closest('a')
        expect(settingsLink).toHaveAttribute('data-active', 'true')
        expect(settingsLink).toHaveAttribute('aria-current', 'page')
        expect(dashboardLink).toHaveAttribute('data-active', 'false')
    })

    test('hides Guild Automation nav item without settings manage access', async () => {
        mockGuildStoreState({
            memberContext: {
                guildId: mockGuild.id,
                nickname: null,
                username: 'TestUser',
                globalName: null,
                roleIds: [],
                effectiveAccess: {
                    ...ACCESS_NONE,
                    overview: 'view',
                    settings: 'view',
                    automation: 'manage',
                },
                canManageRbac: false,
            },
        })

        renderSidebar()
        await openMoreTools()

        expect(screen.queryByText('Guild Automation')).not.toBeInTheDocument()
    })

    test('shows Guild Automation nav item with settings manage access', async () => {
        mockGuildStoreState({
            memberContext: {
                guildId: mockGuild.id,
                nickname: null,
                username: 'TestUser',
                globalName: null,
                roleIds: [],
                effectiveAccess: {
                    ...ACCESS_NONE,
                    overview: 'view',
                    settings: 'manage',
                },
                canManageRbac: true,
            },
        })

        renderSidebar()
        await openMoreTools()

        expect(screen.getByText('Guild Automation')).toBeInTheDocument()
    })

    test('opens and closes mobile sidebar', async () => {
        const user = userEvent.setup()
        renderSidebar()

        const openButton = screen.getByRole('button', {
            name: /open navigation menu/i,
        })
        expect(openButton).toBeTruthy()

        await user.click(openButton)

        const mobileSidebar = document.getElementById('mobile-sidebar')
        expect(mobileSidebar).toBeTruthy()

        const overlay = document.querySelector('div[aria-hidden="true"].fixed')
        if (overlay) {
            await user.click(overlay as HTMLElement)
        }

        await waitFor(() => {
            const closedSidebar = document.getElementById('mobile-sidebar')
            expect(closedSidebar).not.toBeInTheDocument()
        })
    })
})
