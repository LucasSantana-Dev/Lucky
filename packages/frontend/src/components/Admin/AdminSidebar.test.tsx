import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AdminSidebar from './AdminSidebar'
import { useAuthStore } from '@/stores/authStore'

vi.mock('@/stores/authStore')

function mockRole(state: Record<string, unknown>) {
    vi.mocked(useAuthStore).mockImplementation((selector?: unknown) =>
        typeof selector === 'function'
            ? selector({ isAuthenticated: true, ...state })
            : state,
    )
}

function renderAt(path: string) {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <AdminSidebar />
        </MemoryRouter>,
    )
}

const navHrefs = () =>
    Array.from(
        screen
            .getByRole('navigation', { name: 'Admin sections' })
            .querySelectorAll('a'),
    ).map((a) => a.getAttribute('href'))

describe('AdminSidebar', () => {
    beforeEach(() => vi.clearAllMocks())

    test('developer sees every section, grouped, and the active one', () => {
        mockRole({ adminRole: 'developer' })
        renderAt('/admin/servers')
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
    })

    test('a server detail page keeps Servers active', () => {
        mockRole({ adminRole: 'developer' })
        renderAt('/admin/servers/123')
        expect(screen.getByRole('link', { name: 'Servers' })).toHaveAttribute(
            'aria-current',
            'page',
        )
    })

    test('has the Lucky mark and a link back to the dashboard', () => {
        mockRole({ adminRole: 'developer' })
        renderAt('/admin/overview')
        expect(screen.getByRole('img', { name: 'Lucky' })).toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: 'Back to dashboard' }),
        ).toHaveAttribute('href', '/')
    })

    test('links carry period and scope, not page filters', () => {
        mockRole({ adminRole: 'developer' })
        renderAt('/admin/servers?period=30d&scope=all&health=left')
        expect(navHrefs()[0]).toBe('/admin/overview?period=30d&scope=all')
    })

    test('an old backend with only isDeveloper still gets every section', () => {
        mockRole({ isDeveloper: true })
        renderAt('/admin/servers')
        expect(navHrefs()).toHaveLength(8)
    })

    test('maintainer sees every section', () => {
        mockRole({ adminRole: 'maintainer' })
        renderAt('/admin/servers')
        expect(navHrefs()).toHaveLength(8)
    })

    test('support sees overview, live, servers and support only', () => {
        mockRole({ adminRole: 'support' })
        renderAt('/admin/servers')
        expect(navHrefs()).toEqual([
            '/admin/overview',
            '/admin/live',
            '/admin/servers',
            '/admin/support',
        ])
    })
})
