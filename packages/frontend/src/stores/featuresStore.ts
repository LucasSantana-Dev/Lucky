import { create } from 'zustand'
import type {
    Feature,
    FeatureToggleName,
    FeatureToggleState,
    GlobalFeatureToggleProvider,
} from '@/types'
import { api } from '@/services/api'
import { ApiError } from '@/services/ApiError'
import { useFeatureFlagsStore } from './featureFlagsStore'

export type FeatureLoadErrorKind = 'auth' | 'forbidden' | 'network' | 'upstream'

export interface FeatureLoadErrorState {
    kind: FeatureLoadErrorKind
    message: string
    status?: number
    scope: 'catalog' | 'global'
}

function classifyFeatureLoadError(
    error: unknown,
    scope: FeatureLoadErrorState['scope'],
): FeatureLoadErrorState {
    if (error instanceof ApiError) {
        if (error.status === 401) {
            return {
                kind: 'auth',
                message: error.message,
                status: error.status,
                scope,
            }
        }
        if (error.status === 403) {
            return {
                kind: 'forbidden',
                message: error.message,
                status: error.status,
                scope,
            }
        }
        if (error.status === 0) {
            return {
                kind: 'network',
                message: error.message,
                status: error.status,
                scope,
            }
        }
        return {
            kind: 'upstream',
            message: error.message,
            status: error.status,
            scope,
        }
    }

    if (error instanceof Error) {
        return {
            kind: 'upstream',
            message: error.message,
            scope,
        }
    }

    return {
        kind: 'upstream',
        message: 'Feature data is currently unavailable',
        scope,
    }
}

type LoadScope = FeatureLoadErrorState['scope']

/**
 * Latest request per scope. A retry bumps it, so an older request that
 * finishes later is ignored instead of overwriting newer data or ending the
 * loading state early.
 */
const latestRequest: Record<LoadScope, number> = { catalog: 0, global: 0 }

/** Records one request's state and derives the combined fields. */
function loadPatch(
    state: Pick<FeaturesState, 'loadingBy' | 'errorBy'>,
    scope: LoadScope,
    loading: boolean,
    error: FeatureLoadErrorState | null,
) {
    const loadingBy = { ...state.loadingBy, [scope]: loading }
    const errorBy = { ...state.errorBy, [scope]: error }
    return {
        loadingBy,
        errorBy,
        isLoading: loadingBy.catalog || loadingBy.global,
        loadError: errorBy.global ?? errorBy.catalog,
    }
}

interface FeaturesState {
    features: Feature[]
    globalToggles: FeatureToggleState
    globalToggleProvider: GlobalFeatureToggleProvider
    globalTogglesWritable: boolean
    /** Per flag: `database` when the panel saved a value, else the default. */
    globalToggleSources: GlobalToggleSources
    /** True while the catalog or the global toggles are loading. */
    isLoading: boolean
    /** The global toggles error first, else the catalog one. */
    loadError: FeatureLoadErrorState | null
    /** Each request on its own, so one finishing never hides the other. */
    loadingBy: Record<LoadScope, boolean>
    errorBy: Record<LoadScope, FeatureLoadErrorState | null>
    clearLoadError: () => void
    fetchFeatures: () => Promise<void>
    fetchGlobalToggles: () => Promise<void>
    updateGlobalToggle: (
        name: FeatureToggleName,
        enabled: boolean,
    ) => Promise<void>
}

const createDefaultToggles = (): FeatureToggleState => {
    const toggleNames: FeatureToggleName[] = [
        'AUTOPLAY',
        'LYRICS',
        'REACTION_ROLES',
        'ROLE_MANAGEMENT',
        'MODERATION',
        'AUTOMOD',
        'AUTO_MESSAGES',
        'SERVER_LOGS',
        'TWITCH_NOTIFICATIONS',
        'LASTFM_INTEGRATION',
        'SPOTIFY_INTEGRATION',
        'WELCOME_MESSAGES',
        'ARTIST_COMMAND',
        'ALBUM_COMMAND',
        'EMBED_BUILDER',
        'COLLABORATIVE_PLAYLIST',
        'RSS_BRIDGE',
        'SONG_DNA',
        'MANAGEMENT_SUITE',
    ]
    const disabledByDefault: FeatureToggleName[] = [
        'LYRICS',
        'SPOTIFY_INTEGRATION',
        'SERVER_LOGS',
        'SONG_DNA',
        'MANAGEMENT_SUITE',
    ]
    return toggleNames.reduce((acc, name) => {
        acc[name] = !disabledByDefault.includes(name)
        return acc
    }, {} as FeatureToggleState)
}

const defaultToggles = createDefaultToggles()

type GlobalToggleSources = Partial<
    Record<FeatureToggleName, GlobalFeatureToggleProvider>
>

export const useFeaturesStore = create<FeaturesState>((set) => ({
    features: [],
    globalToggles: defaultToggles,
    globalToggleProvider: 'environment',
    globalTogglesWritable: false,
    globalToggleSources: {},
    isLoading: false,
    loadError: null,
    loadingBy: { catalog: false, global: false },
    errorBy: { catalog: null, global: null },

    clearLoadError: () => {
        set({ loadError: null, errorBy: { catalog: null, global: null } })
    },

    fetchFeatures: async () => {
        const request = ++latestRequest.catalog
        const current = () => request === latestRequest.catalog
        set((state) => loadPatch(state, 'catalog', true, null))
        try {
            const response = await api.features.list()
            if (!current()) return
            const features = response.data.features.map((f) => ({
                ...f,
                isGlobal: false,
            }))
            set((state) => ({
                features,
                ...loadPatch(state, 'catalog', false, null),
            }))
        } catch (error) {
            if (!current()) return
            set((state) => ({
                features: [],
                ...loadPatch(
                    state,
                    'catalog',
                    false,
                    classifyFeatureLoadError(error, 'catalog'),
                ),
            }))
        }
    },

    fetchGlobalToggles: async () => {
        const request = ++latestRequest.global
        const current = () => request === latestRequest.global
        set((state) => loadPatch(state, 'global', true, null))
        try {
            const response = await api.features.getGlobalToggles()
            if (!current()) return
            set((state) => ({
                globalToggles: response.data.toggles,
                globalToggleProvider: response.data.provider ?? 'environment',
                globalTogglesWritable: response.data.writable ?? false,
                globalToggleSources: response.data.sources ?? {},
                ...loadPatch(state, 'global', false, null),
            }))
        } catch (error) {
            if (!current()) return
            set((state) => ({
                globalToggles: defaultToggles,
                globalToggleProvider: 'environment',
                globalTogglesWritable: false,
                globalToggleSources: {},
                ...loadPatch(
                    state,
                    'global',
                    false,
                    classifyFeatureLoadError(error, 'global'),
                ),
            }))
        }
    },

    updateGlobalToggle: async (name, enabled) => {
        const previousValue = useFeaturesStore.getState().globalToggles[name]

        set((state) => ({
            globalToggles: { ...state.globalToggles, [name]: enabled },
        }))

        try {
            await api.features.updateGlobalToggle(name, enabled)
            // The backend saved an override: the flag no longer follows its
            // default.
            set((state) => ({
                globalToggleSources: {
                    ...state.globalToggleSources,
                    [name]: 'database',
                },
            }))
            // The menu and route guards read featureFlagsStore: show or hide
            // the page right away, without a reload.
            useFeatureFlagsStore.getState().setFlag(name, enabled)
        } catch (error) {
            set((state) => ({
                globalToggles: {
                    ...state.globalToggles,
                    [name]: previousValue,
                },
            }))
            throw error
        }
    },
}))
