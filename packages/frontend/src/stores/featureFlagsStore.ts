import { create } from 'zustand'
import type { FeatureToggleName } from '@/types'
import { api } from '@/services/api'

/**
 * Flags that hide whole parts of the panel for everyone while they are off.
 * Until `/api/features` answers (or when it fails) these count as off, so a
 * switched-off integration never flashes on screen.
 */
export const HIDDEN_UNTIL_ENABLED: readonly FeatureToggleName[] = [
    'SPOTIFY_INTEGRATION',
    'MANAGEMENT_SUITE',
]

type FlagsStatus = 'idle' | 'loading' | 'ready' | 'error'

interface FeatureFlagsState {
    flags: Partial<Record<FeatureToggleName, boolean>>
    status: FlagsStatus
    load: () => Promise<void>
    setFlag: (name: FeatureToggleName, enabled: boolean) => void
}

export const useFeatureFlagsStore = create<FeatureFlagsState>((set, get) => ({
    flags: {},
    status: 'idle',
    load: async () => {
        if (get().status === 'loading') return
        set({ status: 'loading' })
        try {
            const response = await api.features.list()
            const flags: Partial<Record<FeatureToggleName, boolean>> = {}
            for (const feature of response.data.features) {
                if (typeof feature.enabled === 'boolean') {
                    flags[feature.name] = feature.enabled
                }
            }
            set({ flags, status: 'ready' })
        } catch {
            set({ status: 'error' })
        }
    },
    setFlag: (name, enabled) => {
        set((state) => ({ flags: { ...state.flags, [name]: enabled } }))
    },
}))

/** Whether a flag is on, as far as the panel knows right now. */
export function isFlagOn(
    flags: Partial<Record<FeatureToggleName, boolean>>,
    name: FeatureToggleName,
): boolean {
    const value = flags[name]
    if (value !== undefined) return value
    return !HIDDEN_UNTIL_ENABLED.includes(name)
}
