import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import FeatureFlagGuard from './FeatureFlagGuard'
import { useFeatureFlagsStore } from '@/stores/featureFlagsStore'

vi.mock('@/stores/authStore', () => ({
    useAuthStore: (select: (s: { isAuthenticated: boolean }) => unknown) =>
        select({ isAuthenticated: true }),
}))

function renderAt(path: string) {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path='/overview' element={<p>Overview page</p>} />
                <Route
                    path='/spotify'
                    element={
                        <FeatureFlagGuard flag='SPOTIFY_INTEGRATION'>
                            <p>Spotify page</p>
                        </FeatureFlagGuard>
                    }
                />
            </Routes>
        </MemoryRouter>,
    )
}

describe('FeatureFlagGuard', () => {
    beforeEach(() => {
        useFeatureFlagsStore.setState({ flags: {}, status: 'ready' })
    })

    test('sends /spotify back to the overview while the flag is off', () => {
        useFeatureFlagsStore.setState({
            flags: { SPOTIFY_INTEGRATION: false },
            status: 'ready',
        })
        renderAt('/spotify')
        expect(screen.getByText('Overview page')).toBeInTheDocument()
        expect(screen.queryByText('Spotify page')).not.toBeInTheDocument()
    })

    test('shows the page while the flag is on', () => {
        useFeatureFlagsStore.setState({
            flags: { SPOTIFY_INTEGRATION: true },
            status: 'ready',
        })
        renderAt('/spotify')
        expect(screen.getByText('Spotify page')).toBeInTheDocument()
    })

    test('waits for the flags before deciding', () => {
        useFeatureFlagsStore.setState({ flags: {}, status: 'loading' })
        renderAt('/spotify')
        expect(screen.getByRole('status')).toBeInTheDocument()
        expect(screen.queryByText('Spotify page')).not.toBeInTheDocument()
        expect(screen.queryByText('Overview page')).not.toBeInTheDocument()
    })
})
