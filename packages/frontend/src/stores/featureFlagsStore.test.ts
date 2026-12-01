import { beforeEach, describe, expect, test, vi } from 'vitest'
import { isFlagOn, useFeatureFlagsStore } from './featureFlagsStore'
import { api } from '@/services/api'

vi.mock('@/services/api', () => ({
    api: { features: { list: vi.fn() } },
}))

describe('featureFlagsStore', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        useFeatureFlagsStore.setState({ flags: {}, status: 'idle' })
    })

    test('reads the global state of each flag', async () => {
        vi.mocked(api.features.list).mockResolvedValue({
            data: {
                features: [
                    {
                        name: 'SPOTIFY_INTEGRATION',
                        description: '',
                        enabled: false,
                    },
                    {
                        name: 'LASTFM_INTEGRATION',
                        description: '',
                        enabled: true,
                    },
                ],
            },
        } as never)

        await useFeatureFlagsStore.getState().load()

        const { flags, status } = useFeatureFlagsStore.getState()
        expect(status).toBe('ready')
        expect(isFlagOn(flags, 'SPOTIFY_INTEGRATION')).toBe(false)
        expect(isFlagOn(flags, 'LASTFM_INTEGRATION')).toBe(true)
    })

    test('follows a toggle changed in the admin panel', () => {
        useFeatureFlagsStore.setState({
            flags: { SPOTIFY_INTEGRATION: false },
            status: 'ready',
        })
        useFeatureFlagsStore.getState().setFlag('SPOTIFY_INTEGRATION', true)
        expect(
            isFlagOn(
                useFeatureFlagsStore.getState().flags,
                'SPOTIFY_INTEGRATION',
            ),
        ).toBe(true)
    })

    test('keeps Spotify off when the flags cannot be loaded', async () => {
        vi.mocked(api.features.list).mockRejectedValue(new Error('offline'))

        await useFeatureFlagsStore.getState().load()

        const { flags, status } = useFeatureFlagsStore.getState()
        expect(status).toBe('error')
        expect(isFlagOn(flags, 'SPOTIFY_INTEGRATION')).toBe(false)
        expect(isFlagOn(flags, 'LASTFM_INTEGRATION')).toBe(true)
    })
})
