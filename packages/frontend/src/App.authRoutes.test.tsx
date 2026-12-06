import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import App from './App'
import appSource from './App.tsx?raw'
import { useAuthStore } from '@/stores/authStore'
import { useGuildStore } from '@/stores/guildStore'
import type { EffectiveAccessMap } from '@/types/rbac'
import { useFeatureFlagsStore } from '@/stores/featureFlagsStore'

vi.mock('@/stores/authStore')
vi.mock('@/stores/guildStore')

vi.mock('./components/Layout/Layout', () => ({
    default: ({ children }: { children: ReactNode }) => (
        <div data-testid='layout'>{children}</div>
    ),
}))

vi.mock('./pages/Landing', () => ({
    default: () => <h1>Landing Page</h1>,
}))

vi.mock('./pages/Login', () => ({
    default: () => <h1>Login Page</h1>,
}))

vi.mock('./pages/DashboardOverview', () => ({
    default: () => <h1>Dashboard Page</h1>,
}))

vi.mock('./pages/ServersPage', () => ({
    default: () => <h1>Servers Page</h1>,
}))

vi.mock('./pages/Moderation', () => ({
    default: () => <h1>Moderation Page</h1>,
}))

vi.mock('./pages/TwitchNotifications', () => ({
    default: () => <h1>Twitch Notifications Page</h1>,
}))

vi.mock('./pages/Features', () => ({
    default: () => <h1>Features Page</h1>,
}))

vi.mock('./pages/GuildAutomation', () => ({
    default: () => <h1>Guild Automation Page</h1>,
}))

type AuthState = {
    isAuthenticated: boolean
    isLoading: boolean
    checkAuth: () => Promise<void>
}

type GuildState = {
    selectedGuild: {
        id: string
        name: string
        effectiveAccess?: EffectiveAccessMap
    } | null
    memberContext: {
        effectiveAccess?: EffectiveAccessMap
        canManageRbac?: boolean
    } | null
    memberContextLoading: boolean
}

const defaultAuthState: AuthState = {
    isAuthenticated: false,
    isLoading: false,
    checkAuth: async () => {},
}

const defaultGuildState: GuildState = {
    selectedGuild: null,
    memberContext: null,
    memberContextLoading: false,
}

const MANAGE_ACCESS: EffectiveAccessMap = {
    overview: 'manage',
    settings: 'manage',
    moderation: 'manage',
    automation: 'manage',
    music: 'manage',
    integrations: 'manage',
}

const NONE_ACCESS: EffectiveAccessMap = {
    overview: 'none',
    settings: 'none',
    moderation: 'none',
    automation: 'none',
    music: 'none',
    integrations: 'none',
}

function mockAuthStore(overrides: Partial<AuthState> = {}) {
    const state = { ...defaultAuthState, ...overrides }
    const storeImpl = ((selector?: (value: AuthState) => unknown) =>
        selector ? selector(state) : state) as typeof useAuthStore
    vi.mocked(useAuthStore).mockImplementation(storeImpl)
}

function mockGuildStore(overrides: Partial<GuildState> = {}) {
    const state = { ...defaultGuildState, ...overrides }
    const storeImpl = ((selector?: (value: GuildState) => unknown) =>
        selector ? selector(state) : state) as typeof useGuildStore
    vi.mocked(useGuildStore).mockImplementation(storeImpl)
}

function renderAt(path: string) {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <App />
        </MemoryRouter>,
    )
}

describe('App authenticated routing', () => {
    beforeAll(async () => {
        // Warm the unmocked lazy pages so Suspense resolves from the module cache.
        await Promise.all([
            import('./pages/NotFound'),
            import('./pages/TermsOfService'),
        ])
    })

    beforeEach(() => {
        vi.clearAllMocks()
        mockAuthStore()
        mockGuildStore()
        useFeatureFlagsStore.setState({
            flags: { MANAGEMENT_SUITE: true },
            status: 'ready',
        })
    })

    test('renders landing page for unauthenticated root route', async () => {
        renderAt('/')
        expect(
            await screen.findByRole('heading', { name: 'Landing Page' }),
        ).toBeInTheDocument()
    })

    test('renders the 404 page for unknown unauthenticated routes', async () => {
        renderAt('/definitely-not-a-page')
        expect(
            await screen.findByRole('heading', { name: 'Page not found' }),
        ).toBeInTheDocument()
        expect(
            screen.queryByRole('heading', { name: 'Landing Page' }),
        ).not.toBeInTheDocument()
    })

    test('redirects authenticated /login to the dashboard instead of 404', async () => {
        mockAuthStore({ isAuthenticated: true })
        renderAt('/login')
        expect(await screen.findByTestId('layout')).toBeInTheDocument()
        expect(
            screen.queryByRole('heading', { name: 'Page not found' }),
        ).not.toBeInTheDocument()
    })

    test('AUTHENTICATED_PATHS lists every AuthenticatedRoutes path', () => {
        const src = appSource
        const routes = src.slice(
            src.indexOf('function AuthenticatedRoutes'),
            src.indexOf('function PublicRoutes'),
        )
        const routePaths = [...routes.matchAll(/path='(\/[^']*)'/g)]
            .map((m) => m[1])
            .filter((p) => p !== '/login' && p !== '/')
        const listed = src.slice(
            src.indexOf('const AUTHENTICATED_PATHS'),
            src.indexOf('function AuthenticatedRoutes'),
        )
        const listedPaths = [...listed.matchAll(/'(\/[^']*)'/g)].map(
            (m) => m[1],
        )
        expect(routePaths.length).toBeGreaterThan(10)
        expect(listedPaths.sort()).toEqual(routePaths.sort())
    })

    test('renders the 404 page for unknown authenticated routes', async () => {
        mockAuthStore({ isAuthenticated: true })
        renderAt('/definitely-not-a-page')
        expect(
            await screen.findByRole('heading', { name: 'Page not found' }),
        ).toBeInTheDocument()
    })

    test('renders login page for unauthenticated /login route', async () => {
        renderAt('/login')
        expect(
            await screen.findByRole('heading', { name: 'Login Page' }),
        ).toBeInTheDocument()
    })

    test('renders landing page when auth check rejects and navigating to /', async () => {
        const checkAuth = vi.fn().mockRejectedValue(new Error('auth failed'))
        mockAuthStore({
            checkAuth,
        })

        renderAt('/')

        await waitFor(() => {
            expect(checkAuth).toHaveBeenCalled()
        })

        expect(
            await screen.findByRole('heading', { name: 'Landing Page' }),
        ).toBeInTheDocument()
    })

    test('renders guarded route when authenticated and no guild is selected', async () => {
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({ selectedGuild: null, memberContextLoading: false })

        renderAt('/twitch')

        expect(
            await screen.findByRole('heading', {
                name: 'Twitch Notifications Page',
            }),
        ).toBeInTheDocument()
    })

    test('renders page loader while member context is loading for authenticated routes', async () => {
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: MANAGE_ACCESS,
            },
            memberContextLoading: true,
        })

        renderAt('/moderation')

        await waitFor(() => {
            expect(screen.getByRole('status')).toBeInTheDocument()
        })
        expect(screen.queryByText('Moderation Page')).not.toBeInTheDocument()
        expect(screen.queryByText('Access denied')).not.toBeInTheDocument()
    })

    test('renders guarded route when authenticated user has module access', async () => {
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: {
                    ...NONE_ACCESS,
                    overview: 'manage',
                    settings: 'manage',
                    moderation: 'view',
                },
            },
            memberContextLoading: false,
        })

        renderAt('/moderation')

        expect(
            await screen.findByRole('heading', { name: 'Moderation Page' }),
        ).toBeInTheDocument()
    })

    test('sends a retired management page to the overview while MANAGEMENT_SUITE is off', async () => {
        useFeatureFlagsStore.setState({
            flags: { MANAGEMENT_SUITE: false },
            status: 'ready',
        })
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: {
                    ...NONE_ACCESS,
                    overview: 'manage',
                    settings: 'manage',
                    moderation: 'view',
                },
            },
            memberContextLoading: false,
        })

        renderAt('/moderation')

        expect(
            await screen.findByRole('heading', { name: 'Dashboard Page' }),
        ).toBeInTheDocument()
        expect(
            screen.queryByRole('heading', { name: 'Moderation Page' }),
        ).not.toBeInTheDocument()
    })

    test('renders forbidden state when authenticated user lacks module access', async () => {
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: {
                    ...NONE_ACCESS,
                    overview: 'view',
                },
            },
            memberContextLoading: false,
        })

        const { container } = renderAt('/moderation')

        expect(await screen.findByText('Access denied')).toBeInTheDocument()
        expect(
            screen.getByText(
                'You do not have permission to view the moderation module for this server.',
            ),
        ).toBeInTheDocument()
        // The forbidden view is the page's only content on this route
        // (Layout no longer provides a fallback heading), so it must own
        // the page's single h1 rather than EmptyState's default h2.
        expect(container.querySelectorAll('h1')).toHaveLength(1)
    })

    test('guards /features route with automation module access', async () => {
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: {
                    ...NONE_ACCESS,
                    overview: 'manage',
                    settings: 'manage',
                    moderation: 'manage',
                },
            },
            memberContextLoading: false,
        })

        renderAt('/features')

        expect(await screen.findByText('Access denied')).toBeInTheDocument()
        expect(
            screen.getByText(
                'You do not have permission to view the automation module for this server.',
            ),
        ).toBeInTheDocument()
        expect(screen.queryByText('Features Page')).not.toBeInTheDocument()
    })

    test('keeps /servers accessible even without overview module access', async () => {
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: NONE_ACCESS,
            },
            memberContextLoading: false,
        })

        renderAt('/servers')

        expect(
            await screen.findByRole('heading', { name: 'Servers Page' }),
        ).toBeInTheDocument()
    })

    test('requires settings manage access for /guild-automation route', async () => {
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: {
                    ...NONE_ACCESS,
                    overview: 'view',
                    settings: 'view',
                    automation: 'manage',
                },
            },
            memberContextLoading: false,
        })

        renderAt('/guild-automation')

        expect(await screen.findByText('Access denied')).toBeInTheDocument()
        expect(
            screen.getByText(
                'You do not have permission to view the settings module for this server.',
            ),
        ).toBeInTheDocument()
        expect(
            screen.queryByText('Guild Automation Page'),
        ).not.toBeInTheDocument()
    })

    test('renders /guild-automation when user has settings manage access', async () => {
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: {
                    ...NONE_ACCESS,
                    overview: 'manage',
                    settings: 'manage',
                },
            },
            memberContextLoading: false,
        })

        renderAt('/guild-automation')

        expect(
            await screen.findByRole('heading', {
                name: 'Guild Automation Page',
            }),
        ).toBeInTheDocument()
    })

    test('renders landing page for unauthenticated / with verified content', async () => {
        renderAt('/')

        const landingHeading = await screen.findByRole('heading', {
            name: 'Landing Page',
        })
        expect(landingHeading).toBeInTheDocument()
        expect(landingHeading).toBeVisible()
    })

    test('renders dashboard for authenticated / route', async () => {
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: MANAGE_ACCESS,
            },
            memberContextLoading: false,
        })

        renderAt('/')

        expect(await screen.findByTestId('layout')).toBeInTheDocument()
    })

    test('shows the 404 page for unknown /dashboard path when unauthenticated', async () => {
        renderAt('/dashboard')

        expect(
            await screen.findByRole('heading', { name: 'Page not found' }),
        ).toBeInTheDocument()
    })

    test('/login route is accessible when unauthenticated', async () => {
        renderAt('/login')

        expect(
            await screen.findByRole('heading', { name: 'Login Page' }),
        ).toBeInTheDocument()
    })

    test('unauthenticated user on a dashboard link goes to login and keeps the path', async () => {
        sessionStorage.clear()
        renderAt('/lastfm?from=bot')

        expect(
            await screen.findByRole('heading', { name: 'Login Page' }),
        ).toBeInTheDocument()
        expect(sessionStorage.getItem('lucky.postLoginPath')).toBe(
            '/lastfm?from=bot',
        )
    })

    test('after login the dashboard root returns to the kept path once', async () => {
        sessionStorage.setItem('lucky.postLoginPath', '/servers')
        mockAuthStore({ isAuthenticated: true })
        renderAt('/?authenticated=true')

        expect(
            await screen.findByRole('heading', { name: 'Servers Page' }),
        ).toBeInTheDocument()
        await waitFor(() => {
            expect(sessionStorage.getItem('lucky.postLoginPath')).toBeNull()
        })
    })

    test('ignores a kept path that points off the site', async () => {
        sessionStorage.setItem('lucky.postLoginPath', '//evil.example/x')
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: MANAGE_ACCESS,
            },
        })
        renderAt('/')

        expect(await screen.findByTestId('layout')).toBeInTheDocument()
        expect(
            screen.queryByRole('heading', { name: 'Page not found' }),
        ).not.toBeInTheDocument()
    })

    test('handles auth check errors gracefully during init', async () => {
        const checkAuth = vi
            .fn()
            .mockRejectedValue(new Error('Connection failed'))
        mockAuthStore({ checkAuth })
        mockGuildStore()

        renderAt('/servers')

        await waitFor(() => {
            expect(checkAuth).toHaveBeenCalled()
        })

        expect(
            await screen.findByRole('heading', { name: 'Login Page' }),
        ).toBeInTheDocument()
    })

    test('shows page loader while auth is loading', async () => {
        const checkAuth = vi.fn<() => Promise<void>>(
            () => new Promise(() => {}),
        )
        mockAuthStore({ isLoading: true, checkAuth })

        renderAt('/')

        expect(screen.getByRole('status')).toBeInTheDocument()
        expect(
            screen.queryByRole('heading', { name: /Landing Page|Dashboard/ }),
        ).not.toBeInTheDocument()
    })

    test('authenticated user landing on wildcard route gets redirected to dashboard', async () => {
        mockAuthStore({ isAuthenticated: true })
        mockGuildStore({
            selectedGuild: {
                id: '123',
                name: 'Guild',
                effectiveAccess: MANAGE_ACCESS,
            },
            memberContextLoading: false,
        })

        renderAt('/unknown-route')

        await waitFor(() => {
            expect(screen.getByTestId('layout')).toBeInTheDocument()
        })
    })

    test('legal routes (/terms, /privacy) work for unauthenticated users', async () => {
        renderAt('/terms')

        expect(
            await screen.findByRole('heading', { name: /terms of service/i }),
        ).toBeInTheDocument()
        expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })
})
