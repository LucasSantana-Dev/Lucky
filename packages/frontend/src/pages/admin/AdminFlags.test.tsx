import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import AdminFlagsPage from './AdminFlags'
import { useFeatures } from '@/hooks/useFeatures'
import type { FeatureToggleState } from '@/types'

vi.mock('@/hooks/useFeatures')
vi.mock('@/components/Features/GlobalTogglesSection', () => ({
    default: () => <div data-testid='global-toggles' />,
}))

function mockFeatures(overrides: Record<string, unknown> = {}) {
    vi.mocked(useFeatures).mockReturnValue({
        globalToggles: {} as unknown as FeatureToggleState,
        globalToggleProvider: 'environment',
        globalTogglesWritable: false,
        isLoading: false,
        loadError: null,
        retryLoad: vi.fn(),
        handleGlobalToggle: vi.fn(),
        ...overrides,
    } as unknown as ReturnType<typeof useFeatures>)
}

describe('AdminFlagsPage', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('renders the global toggles', () => {
        mockFeatures()
        render(<AdminFlagsPage />, { wrapper: MemoryRouter })
        expect(
            screen.getByRole('heading', { name: 'Global Feature Toggles' }),
        ).toBeInTheDocument()
        expect(screen.getByTestId('global-toggles')).toBeInTheDocument()
    })

    test('shows loading skeletons instead of the toggles while loading', () => {
        mockFeatures({ isLoading: true })
        const { container } = render(<AdminFlagsPage />, {
            wrapper: MemoryRouter,
        })
        expect(
            container.querySelectorAll('.animate-pulse').length,
        ).toBeGreaterThan(0)
        expect(screen.queryByTestId('global-toggles')).not.toBeInTheDocument()
    })

    test('shows the error banner and retries from the header button', async () => {
        const user = userEvent.setup()
        const retryLoad = vi.fn()
        mockFeatures({
            loadError: {
                kind: 'upstream',
                message: 'Discord API error',
                scope: 'catalog',
                status: 502,
            },
            retryLoad,
        })
        render(<AdminFlagsPage />, { wrapper: MemoryRouter })
        expect(
            screen.getByText('Unable to load feature data'),
        ).toBeInTheDocument()
        expect(screen.getByText('Discord API error')).toBeInTheDocument()
        expect(screen.queryByText('Re-authenticate')).not.toBeInTheDocument()
        await user.click(
            screen.getByRole('button', { name: 'Retry loading features' }),
        )
        expect(retryLoad).toHaveBeenCalled()
    })

    test('offers re-authentication on an auth error', () => {
        mockFeatures({
            loadError: {
                kind: 'auth',
                message: 'Session expired',
                scope: 'global',
                status: 401,
            },
        })
        render(<AdminFlagsPage />, { wrapper: MemoryRouter })
        expect(screen.getByText('Re-authenticate')).toBeInTheDocument()
    })
})
