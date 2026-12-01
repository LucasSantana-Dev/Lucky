import { beforeEach, describe, expect, it, jest } from '@jest/globals'

const isEnabledGlobalMock = jest.fn<(name: string) => Promise<boolean>>()

jest.mock('../FeatureToggleService', () => ({
    featureToggleService: {
        isEnabledGlobalStrict: (name: string) => isEnabledGlobalMock(name),
    },
}))

jest.mock('../../utils/general/log', () => ({
    warnLog: jest.fn(),
}))

import {
    __resetSpotifyIntegrationCacheForTests,
    isSpotifyIntegrationEnabled,
} from './spotifyIntegration'

describe('isSpotifyIntegrationEnabled', () => {
    beforeEach(() => {
        isEnabledGlobalMock.mockReset()
        __resetSpotifyIntegrationCacheForTests()
    })

    it('follows the global SPOTIFY_INTEGRATION flag', async () => {
        isEnabledGlobalMock.mockResolvedValue(true)
        await expect(isSpotifyIntegrationEnabled()).resolves.toBe(true)
        expect(isEnabledGlobalMock).toHaveBeenCalledWith('SPOTIFY_INTEGRATION')

        __resetSpotifyIntegrationCacheForTests()
        isEnabledGlobalMock.mockResolvedValue(false)
        await expect(isSpotifyIntegrationEnabled()).resolves.toBe(false)
    })

    it('reuses a read for 30 seconds', async () => {
        isEnabledGlobalMock.mockResolvedValue(true)
        await isSpotifyIntegrationEnabled()
        await isSpotifyIntegrationEnabled()
        expect(isEnabledGlobalMock).toHaveBeenCalledTimes(1)
    })

    it('counts an unreadable flag as off', async () => {
        isEnabledGlobalMock.mockRejectedValue(new Error('db down'))
        await expect(isSpotifyIntegrationEnabled()).resolves.toBe(false)
    })
})
