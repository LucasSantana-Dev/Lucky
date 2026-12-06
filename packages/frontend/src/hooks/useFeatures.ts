import i18n from '@/lib/i18n'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { useFeaturesStore } from '@/stores/featuresStore'
import { selectAdminRole } from '@/lib/adminRole'
import { canViewAdminPage } from '@/components/Admin/adminAccess'
import { useAuthStore } from '@/stores/authStore'
import type { FeatureToggleName } from '@/types'

export function useFeatures() {
    const isDeveloper = useAuthStore((state) => state.isDeveloper)
    // Maintainers read the global toggles too (read only, see adminAccess).
    const canReadFlags = canViewAdminPage(
        useAuthStore(selectAdminRole),
        'flags',
    )
    const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
    const isAuthLoading = useAuthStore((state) => state.isLoading)
    const globalToggles = useFeaturesStore((state) => state.globalToggles)
    const globalToggleProvider = useFeaturesStore(
        (state) => state.globalToggleProvider,
    )
    const globalTogglesWritable = useFeaturesStore(
        (state) => state.globalTogglesWritable,
    )
    const isLoading = useFeaturesStore((state) => state.isLoading)
    const features = useFeaturesStore((state) => state.features)
    const loadError = useFeaturesStore((state) => state.loadError)
    const fetchFeatures = useFeaturesStore((state) => state.fetchFeatures)
    const fetchGlobalToggles = useFeaturesStore(
        (state) => state.fetchGlobalToggles,
    )
    const globalToggleSources = useFeaturesStore(
        (state) => state.globalToggleSources,
    )
    const updateGlobalToggle = useFeaturesStore(
        (state) => state.updateGlobalToggle,
    )
    const clearLoadError = useFeaturesStore((state) => state.clearLoadError)

    useEffect(() => {
        if (isAuthLoading || !isAuthenticated) {
            return
        }

        fetchFeatures()
        if (canReadFlags) {
            fetchGlobalToggles()
        }
    }, [
        fetchFeatures,
        fetchGlobalToggles,
        canReadFlags,
        isAuthenticated,
        isAuthLoading,
    ])

    const handleGlobalToggle = (name: FeatureToggleName, enabled: boolean) => {
        updateGlobalToggle(name, enabled).catch(() => {
            toast.error(i18n.t('ui.features.toggleFailed'))
        })
    }

    const retryLoad = () => {
        clearLoadError()
        if (isAuthLoading || !isAuthenticated) {
            return
        }

        fetchFeatures()
        if (canReadFlags) {
            fetchGlobalToggles()
        }
    }

    return {
        globalToggles,
        globalToggleProvider,
        globalTogglesWritable,
        globalToggleSources,
        isLoading,
        features,
        loadError,
        isDeveloper,
        retryLoad,
        handleGlobalToggle,
    }
}
