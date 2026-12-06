import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AdminPage from './Admin'
import { useAuthStore } from '@/stores/authStore'

vi.mock('@/stores/authStore')
vi.mock('@/hooks/usePageMetadata', () => ({ usePageMetadata: vi.fn() }))
vi.mock('@/services/api', () => ({
    api: { auth: { getDiscordLoginUrl: vi.fn(() => '/api/auth/discord') } },
}))

function mockAuthStore(overrides: Record<string, unknown> = {}) {
    const state = {
        isDeveloper: false,
        isAuthenticated: false,
        login: vi.fn(),
        ...overrides,
    }
    vi.mocked(useAuthStore).mockImplementation((selector?: unknown) =>
        typeof selector === 'function' ? selector(state) : state,
    )
}

describe('AdminPage', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('shows sign-in prompt when not authenticated', () => {
        mockAuthStore({ isAuthenticated: false })
        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        )
        expect(screen.getByText('Admin Panel')).toBeInTheDocument()
        expect(
            screen.getByText('Sign in with Discord to access the admin panel.'),
        ).toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: 'Sign in with Discord' }),
        ).toBeInTheDocument()
    })

    test('triggers login action when sign-in button clicked', async () => {
        const user = userEvent.setup()
        const login = vi.fn()
        mockAuthStore({ isAuthenticated: false, login })
        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        )
        await user.click(
            screen.getByRole('button', { name: 'Sign in with Discord' }),
        )
        expect(login).toHaveBeenCalledTimes(1)
    })

    test('shows access denied when authenticated but not developer', () => {
        mockAuthStore({ isAuthenticated: true, isDeveloper: false })
        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        )
        expect(screen.getByText('Access Denied')).toBeInTheDocument()
        expect(
            screen.getByText('This page is restricted to bot administrators.'),
        ).toBeInTheDocument()
    })

    function renderAt(path: string) {
        return render(
            <MemoryRouter initialEntries={[path]}>
                <Routes>
                    <Route path='/admin' element={<AdminPage />}>
                        <Route
                            path='servers'
                            element={<div data-testid='servers-page' />}
                        />
                    </Route>
                </Routes>
            </MemoryRouter>,
        )
    }
    const navHrefs = () =>
        Array.from(
            screen
                .getByRole('navigation', { name: 'Admin sections' })
                .querySelectorAll('a'),
        ).map((a) => a.getAttribute('href'))

    test('developer sees every section, grouped, and the active one', () => {
        mockAuthStore({
            isAuthenticated: true,
            isDeveloper: true,
            adminRole: 'developer',
        })
        renderAt('/admin/servers')
        expect(screen.getByText('Admin Panel')).toBeInTheDocument()
        expect(navHrefs()).toEqual([
            '/admin/overview',
            '/admin/live',
            '/admin/servers',
            '/admin/commands',
            '/admin/acquisition',
            '/admin/support',
            '/admin/flags',
            '/admin/system',
        ])
        expect(screen.getByText('Monitor')).toBeInTheDocument()
        expect(screen.getByText('Analyze')).toBeInTheDocument()
        expect(screen.getByText('Manage')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Servers' })).toHaveAttribute(
            'aria-current',
            'page',
        )
        expect(screen.getByTestId('servers-page')).toBeInTheDocument()
        expect(
            screen.queryByTestId('admin-readonly-badge'),
        ).not.toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: 'Glossary' }),
        ).toBeInTheDocument()
    })

    test('nav links carry period and scope, not page filters', () => {
        mockAuthStore({ isAuthenticated: true, adminRole: 'developer' })
        renderAt('/admin/servers?period=30d&scope=all&health=left')
        expect(navHrefs()[0]).toBe('/admin/overview?period=30d&scope=all')
    })

    test('an old backend with only isDeveloper still gets the developer view', () => {
        mockAuthStore({ isAuthenticated: true, isDeveloper: true })
        renderAt('/admin/servers')
        expect(navHrefs()).toHaveLength(8)
        expect(
            screen.queryByTestId('admin-readonly-badge'),
        ).not.toBeInTheDocument()
    })

    test('maintainer sees every section with a read-only badge', () => {
        mockAuthStore({ isAuthenticated: true, adminRole: 'maintainer' })
        renderAt('/admin/servers')
        expect(navHrefs()).toHaveLength(8)
        expect(screen.getByTestId('admin-readonly-badge')).toHaveTextContent(
            'Maintainer (read only)',
        )
    })

    test('support sees overview, live, servers and support only', () => {
        mockAuthStore({ isAuthenticated: true, adminRole: 'support' })
        renderAt('/admin/servers')
        expect(navHrefs()).toEqual([
            '/admin/overview',
            '/admin/live',
            '/admin/servers',
            '/admin/support',
        ])
        expect(screen.getByTestId('admin-readonly-badge')).toHaveTextContent(
            'Support (read only)',
        )
    })
})
