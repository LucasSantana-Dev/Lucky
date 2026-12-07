import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from './App'
import { useAuthStore } from '@/stores/authStore'

vi.mock('@/stores/authStore')

describe('App legal routes', () => {
    beforeAll(async () => {
        // Warm the lazy pages so Suspense resolves from the module cache
        // instead of racing the findBy timeout on a cold dynamic import.
        await Promise.all([
            import('./pages/TermsOfService'),
            import('./pages/PrivacyPolicy'),
            import('./pages/NotFound'),
        ])
    })

    beforeEach(() => {
        vi.clearAllMocks()

        vi.mocked(useAuthStore).mockImplementation((selector) => {
            const store = {
                user: null,
                isAuthenticated: false,
                isLoading: false,
                isDeveloper: false,
                adminRole: null,
                login: vi.fn(),
                logout: vi.fn(),
                checkAuth: vi.fn().mockResolvedValue(undefined),
                checkDeveloperStatus: vi.fn(),
            }

            return selector ? selector(store) : store
        })
    })

    function renderAt(path: string) {
        return render(
            <MemoryRouter initialEntries={[path]}>
                <App />
            </MemoryRouter>,
        )
    }

    test('renders terms page for canonical path while unauthenticated', async () => {
        renderAt('/terms-of-service')

        expect(
            await screen.findByRole('heading', { name: /terms of service/i }),
        ).toBeInTheDocument()
        expect(
            screen.queryByRole('button', { name: /login with discord/i }),
        ).not.toBeInTheDocument()
    })

    test('renders privacy page for canonical path while unauthenticated', async () => {
        renderAt('/privacy-policy')

        expect(
            await screen.findByRole('heading', { name: /privacy policy/i }),
        ).toBeInTheDocument()
        expect(
            screen.queryByRole('button', { name: /login with discord/i }),
        ).not.toBeInTheDocument()
    })

    test('renders the 404 page for unknown paths under a public prefix', async () => {
        renderAt('/docs/not-a-real-doc')

        expect(
            await screen.findByRole('heading', { name: 'Page not found' }),
        ).toBeInTheDocument()
    })

    test('renders terms page for alias path', async () => {
        renderAt('/terms')

        expect(
            await screen.findByRole('heading', { name: /terms of service/i }),
        ).toBeInTheDocument()
    })

    test('renders privacy page for alias path', async () => {
        renderAt('/privacy')

        expect(
            await screen.findByRole('heading', { name: /privacy policy/i }),
        ).toBeInTheDocument()
    })
})
