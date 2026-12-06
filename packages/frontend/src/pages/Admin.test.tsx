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

    // The sections live in the admin sidebar now (AdminSidebar.test.tsx):
    // the page itself has no tab strip, so the content gets the full width.
    test('developer gets the page, the glossary and no section tabs', () => {
        mockAuthStore({
            isAuthenticated: true,
            isDeveloper: true,
            adminRole: 'developer',
        })
        renderAt('/admin/servers')
        expect(
            screen.getByRole('heading', { level: 1, name: 'Admin Panel' }),
        ).toBeInTheDocument()
        expect(screen.getByTestId('servers-page')).toBeInTheDocument()
        expect(
            screen.queryByRole('navigation', { name: 'Admin sections' }),
        ).not.toBeInTheDocument()
        expect(
            screen.queryByTestId('admin-readonly-badge'),
        ).not.toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: 'Glossary' }),
        ).toBeInTheDocument()
    })

    test('an old backend with only isDeveloper still gets the developer view', () => {
        mockAuthStore({ isAuthenticated: true, isDeveloper: true })
        renderAt('/admin/servers')
        expect(screen.getByTestId('servers-page')).toBeInTheDocument()
        expect(
            screen.queryByTestId('admin-readonly-badge'),
        ).not.toBeInTheDocument()
    })

    test('maintainer sees a read-only badge', () => {
        mockAuthStore({ isAuthenticated: true, adminRole: 'maintainer' })
        renderAt('/admin/servers')
        expect(screen.getByTestId('admin-readonly-badge')).toHaveTextContent(
            'Maintainer (read only)',
        )
    })

    test('support sees a read-only badge', () => {
        mockAuthStore({ isAuthenticated: true, adminRole: 'support' })
        renderAt('/admin/servers')
        expect(screen.getByTestId('admin-readonly-badge')).toHaveTextContent(
            'Support (read only)',
        )
    })
})
