import { describe, test, expect, vi, beforeEach } from 'vitest'
import { useFeaturesStore } from './featuresStore'
import { ApiError } from '@/services/ApiError'

vi.mock('@/services/api', () => ({
    api: {
        features: {
            list: vi.fn(),
            getGlobalToggles: vi.fn(),
            updateGlobalToggle: vi.fn(),
        },
    },
}))

import { api } from '@/services/api'

describe('featuresStore', () => {
    beforeEach(() => {
        useFeaturesStore.setState({
            features: [],
            globalToggles: {} as never,
            globalToggleProvider: 'environment',
            globalTogglesWritable: false,
            isLoading: false,
            loadError: null,
            loadingBy: { catalog: false, global: false },
            errorBy: { catalog: null, global: null },
        })
        vi.clearAllMocks()
    })

    describe('fetchFeatures', () => {
        test('should fetch and set features', async () => {
            vi.mocked(api.features.list).mockResolvedValue({
                data: {
                    features: [
                        {
                            name: 'COLLABORATIVE_PLAYLIST',
                            description: 'Auto play',
                        },
                    ],
                },
            } as never)

            await useFeaturesStore.getState().fetchFeatures()

            expect(useFeaturesStore.getState().features).toHaveLength(1)
            expect(useFeaturesStore.getState().features[0].isGlobal).toBe(false)
            expect(useFeaturesStore.getState().isLoading).toBe(false)
        })

        test('should reset on error', async () => {
            vi.mocked(api.features.list).mockRejectedValue(
                new ApiError(502, 'upstream unavailable'),
            )

            await useFeaturesStore.getState().fetchFeatures()

            expect(useFeaturesStore.getState().features).toEqual([])
            expect(useFeaturesStore.getState().isLoading).toBe(false)
            expect(useFeaturesStore.getState().loadError).toEqual({
                kind: 'upstream',
                message: 'upstream unavailable',
                scope: 'catalog',
                status: 502,
            })
        })
    })

    describe('fetchGlobalToggles', () => {
        test('should set global toggles', async () => {
            const toggles = { COLLABORATIVE_PLAYLIST: false, LYRICS: true }
            vi.mocked(api.features.getGlobalToggles).mockResolvedValue({
                data: {
                    toggles,
                    provider: 'database',
                    writable: false,
                },
            } as never)

            await useFeaturesStore.getState().fetchGlobalToggles()

            expect(useFeaturesStore.getState().globalToggles).toEqual(toggles)
            expect(useFeaturesStore.getState().globalToggleProvider).toBe(
                'database',
            )
            expect(useFeaturesStore.getState().globalTogglesWritable).toBe(
                false,
            )
            expect(useFeaturesStore.getState().loadError).toBeNull()
        })

        test('classifies auth failures for global toggles', async () => {
            vi.mocked(api.features.getGlobalToggles).mockRejectedValue(
                new ApiError(401, 'Session expired'),
            )

            await useFeaturesStore.getState().fetchGlobalToggles()

            expect(useFeaturesStore.getState().loadError).toEqual({
                kind: 'auth',
                message: 'Session expired',
                status: 401,
                scope: 'global',
            })
        })

        test('classifies forbidden failures for global toggles', async () => {
            vi.mocked(api.features.getGlobalToggles).mockRejectedValue(
                new ApiError(403, 'Access denied'),
            )

            await useFeaturesStore.getState().fetchGlobalToggles()

            expect(useFeaturesStore.getState().loadError).toEqual({
                kind: 'forbidden',
                message: 'Access denied',
                status: 403,
                scope: 'global',
            })
        })
    })

    describe('updateGlobalToggle', () => {
        test('should update toggle optimistically on success', async () => {
            vi.mocked(api.features.updateGlobalToggle).mockResolvedValue(
                undefined as never,
            )

            await useFeaturesStore
                .getState()
                .updateGlobalToggle('COLLABORATIVE_PLAYLIST', false)

            expect(
                useFeaturesStore.getState().globalToggles
                    .COLLABORATIVE_PLAYLIST,
            ).toBe(false)
        })

        test('should rollback toggle on API failure', async () => {
            useFeaturesStore.setState({
                globalToggles: { COLLABORATIVE_PLAYLIST: true } as never,
            })

            vi.mocked(api.features.updateGlobalToggle).mockRejectedValue(
                new ApiError(500, 'Server error'),
            )

            await expect(
                useFeaturesStore
                    .getState()
                    .updateGlobalToggle('COLLABORATIVE_PLAYLIST', false),
            ).rejects.toThrow('Server error')

            expect(
                useFeaturesStore.getState().globalToggles
                    .COLLABORATIVE_PLAYLIST,
            ).toBe(true)
        })
    })

    describe('catalog and global toggles load together', () => {
        test('a late catalog success keeps the global toggles error', async () => {
            let finishCatalog: (v: unknown) => void = () => undefined
            vi.mocked(api.features.list).mockReturnValue(
                new Promise((resolve) => {
                    finishCatalog = resolve
                }) as never,
            )
            vi.mocked(api.features.getGlobalToggles).mockRejectedValue(
                new Error('boom'),
            )
            const store = useFeaturesStore.getState()
            const catalog = store.fetchFeatures()
            await store.fetchGlobalToggles()
            // The catalog is still loading: the page keeps its spinner.
            expect(useFeaturesStore.getState().isLoading).toBe(true)
            finishCatalog({ data: { features: [] } })
            await catalog
            const state = useFeaturesStore.getState()
            expect(state.isLoading).toBe(false)
            expect(state.loadError?.scope).toBe('global')
        })
    })

    test('a retry wins over the request it replaced', async () => {
        let finishFirst: (v: unknown) => void = () => undefined
        vi.mocked(api.features.list)
            .mockReturnValueOnce(
                new Promise((resolve) => {
                    finishFirst = resolve
                }) as never,
            )
            .mockResolvedValueOnce({
                data: { features: [{ name: 'LYRICS', description: 'new' }] },
            } as never)
        const store = useFeaturesStore.getState()
        const first = store.fetchFeatures()
        await store.fetchFeatures()
        finishFirst({
            data: {
                features: [
                    { name: 'COLLABORATIVE_PLAYLIST', description: 'old' },
                ],
            },
        })
        await first
        const state = useFeaturesStore.getState()
        expect(state.features.map((f) => f.name)).toEqual(['LYRICS'])
        expect(state.isLoading).toBe(false)
    })

    describe('clearLoadError', () => {
        test('resets loadError to null', () => {
            useFeaturesStore.setState({
                loadError: {
                    kind: 'network',
                    message: 'offline',
                    scope: 'global',
                    status: 0,
                },
            })

            useFeaturesStore.getState().clearLoadError()

            expect(useFeaturesStore.getState().loadError).toBeNull()
        })
    })

    describe('error classification fallback', () => {
        test('uses generic upstream message for unknown errors', async () => {
            vi.mocked(api.features.list).mockRejectedValue('unparseable error')

            await useFeaturesStore.getState().fetchFeatures()

            expect(useFeaturesStore.getState().loadError).toEqual({
                kind: 'upstream',
                message: 'Feature data is currently unavailable',
                scope: 'catalog',
            })
        })
    })
})
