import { useEffect } from 'react'
import { useAuthStore } from '@/stores/authStore'
import { isFlagOn, useFeatureFlagsStore } from '@/stores/featureFlagsStore'
import type { FeatureToggleName } from '@/types'

/**
 * Loads the global feature flags once per session for a signed-in person and
 * reads them. `settled` turns true when the answer is known (or the load
 * failed, which keeps hidden features hidden).
 */
export function useFeatureFlags() {
    const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
    const flags = useFeatureFlagsStore((state) => state.flags)
    const status = useFeatureFlagsStore((state) => state.status)
    const load = useFeatureFlagsStore((state) => state.load)

    useEffect(() => {
        if (isAuthenticated && status === 'idle') void load()
    }, [isAuthenticated, status, load])

    return {
        isOn: (name: FeatureToggleName) => isFlagOn(flags, name),
        settled: status === 'ready' || status === 'error',
    }
}
