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

    test('draws one tab per admin page and renders the active one', () => {
        mockAuthStore({ isAuthenticated: true, isDeveloper: true })
        render(
            <MemoryRouter initialEntries={['/admin/servers']}>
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
        expect(screen.getByText('Admin Panel')).toBeInTheDocument()
        const tabs = screen.getByRole('navigation', { name: 'Admin sections' })
        expect(
            Array.from(tabs.querySelectorAll('a')).map((a) =>
                a.getAttribute('href'),
            ),
        ).toEqual([
            '/admin/operations',
            '/admin/servers',
            '/admin/flags',
            '/admin/support',
        ])
        expect(screen.getByRole('link', { name: 'Servers' })).toHaveAttribute(
            'aria-current',
            'page',
        )
        expect(
            screen.getByRole('link', { name: 'Operations' }),
        ).not.toHaveAttribute('aria-current')
        expect(screen.getByTestId('servers-page')).toBeInTheDocument()
    })
})
