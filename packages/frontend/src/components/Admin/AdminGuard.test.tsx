import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import AdminGuard from './AdminGuard'
import { useAuthStore } from '@/stores/authStore'
import type { AdminPageId } from './adminAccess'

vi.mock('@/stores/authStore')

function renderAs(state: Record<string, unknown>, page: AdminPageId) {
    vi.mocked(useAuthStore).mockImplementation((selector?: unknown) =>
        typeof selector === 'function' ? selector(state) : state,
    )
    return render(
        <AdminGuard page={page}>
            <p>page content</p>
        </AdminGuard>,
    )
}

describe('AdminGuard', () => {
    test.each(['flags', 'system', 'commands', 'acquisition'] as const)(
        'support is blocked from %s',
        (page) => {
            renderAs({ adminRole: 'support' }, page)
            expect(screen.queryByText('page content')).not.toBeInTheDocument()
            expect(
                screen.getByRole('heading', { name: 'Access Denied' }),
            ).toBeInTheDocument()
        },
    )

    test.each(['overview', 'live', 'servers', 'support'] as const)(
        'support opens %s',
        (page) => {
            renderAs({ adminRole: 'support' }, page)
            expect(screen.getByText('page content')).toBeInTheDocument()
        },
    )

    test.each(['flags', 'system'] as const)('maintainer opens %s', (page) => {
        renderAs({ adminRole: 'maintainer' }, page)
        expect(screen.getByText('page content')).toBeInTheDocument()
    })

    test('developer via the isDeveloper fallback opens system', () => {
        renderAs({ isDeveloper: true }, 'system')
        expect(screen.getByText('page content')).toBeInTheDocument()
    })
})
