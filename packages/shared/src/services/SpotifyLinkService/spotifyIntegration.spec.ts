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

import { isSpotifyIntegrationEnabled } from './spotifyIntegration'

describe('isSpotifyIntegrationEnabled', () => {
    beforeEach(() => {
        isEnabledGlobalMock.mockReset()
    })

    it('follows the global SPOTIFY_INTEGRATION flag', async () => {
        isEnabledGlobalMock.mockResolvedValue(true)
        await expect(isSpotifyIntegrationEnabled()).resolves.toBe(true)
        expect(isEnabledGlobalMock).toHaveBeenCalledWith('SPOTIFY_INTEGRATION')

        isEnabledGlobalMock.mockResolvedValue(false)
        await expect(isSpotifyIntegrationEnabled()).resolves.toBe(false)
    })

    it('counts an unreadable flag as off', async () => {
        isEnabledGlobalMock.mockRejectedValue(new Error('db down'))
        await expect(isSpotifyIntegrationEnabled()).resolves.toBe(false)
    })
})
