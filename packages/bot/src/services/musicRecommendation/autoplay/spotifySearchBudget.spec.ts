const isSpotifyBlockedMock = jest.fn<boolean, []>()
const infoLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => infoLogMock(...args),
}))
jest.mock('../../../handlers/player/spotifyApiFailureLog', () => ({
    isSpotifyBlocked: () => isSpotifyBlockedMock(),
}))

import {
    DEFAULT_AUTOPLAY_SPOTIFY_HOURLY_CAP,
    autoplaySpotifyHourlyCap,
    autoplaySpotifySearchesLastHour,
    claimSpotifySearch,
    resetAutoplaySpotifyWindowForTests,
} from './spotifySearchBudget'

const HOUR_MS = 60 * 60 * 1000
const T0 = 1_000_000_000

describe('autoplay Spotify hourly cap', () => {
    const originalCap = process.env.AUTOPLAY_SPOTIFY_HOURLY_CAP

    beforeEach(() => {
        resetAutoplaySpotifyWindowForTests()
        isSpotifyBlockedMock.mockReturnValue(false)
        infoLogMock.mockClear()
        delete process.env.AUTOPLAY_SPOTIFY_HOURLY_CAP
    })

    afterAll(() => {
        if (originalCap === undefined) {
            delete process.env.AUTOPLAY_SPOTIFY_HOURLY_CAP
        } else {
            process.env.AUTOPLAY_SPOTIFY_HOURLY_CAP = originalCap
        }
    })

    it('allows the default share and then refuses until the hour rolls', () => {
        for (let i = 0; i < DEFAULT_AUTOPLAY_SPOTIFY_HOURLY_CAP; i++) {
            expect(claimSpotifySearch(undefined, T0 + i)).toBe(true)
        }
        expect(claimSpotifySearch(undefined, T0 + 100)).toBe(false)
        expect(claimSpotifySearch(undefined, T0 + 200)).toBe(false)
        expect(infoLogMock).toHaveBeenCalledTimes(1)

        // The first claim leaves the window: one more is allowed.
        expect(claimSpotifySearch(undefined, T0 + HOUR_MS)).toBe(true)
        expect(claimSpotifySearch(undefined, T0 + HOUR_MS)).toBe(false)
    })

    it('does not spend the pass budget when the hourly share is gone', () => {
        process.env.AUTOPLAY_SPOTIFY_HOURLY_CAP = '1'
        const budget = { remaining: 3 }
        expect(claimSpotifySearch(budget, T0)).toBe(true)
        expect(claimSpotifySearch(budget, T0 + 1)).toBe(false)
        expect(budget.remaining).toBe(2)
    })

    it('does not spend the hourly share when the pass budget is empty', () => {
        expect(claimSpotifySearch({ remaining: 0 }, T0)).toBe(false)
        expect(autoplaySpotifySearchesLastHour(T0)).toBe(0)
    })

    it('spends nothing while Spotify is blocked', () => {
        isSpotifyBlockedMock.mockReturnValue(true)
        const budget = { remaining: 3 }
        expect(claimSpotifySearch(budget, T0)).toBe(false)
        expect(budget.remaining).toBe(3)
        expect(autoplaySpotifySearchesLastHour(T0)).toBe(0)
    })

    it('reads the cap from AUTOPLAY_SPOTIFY_HOURLY_CAP', () => {
        process.env.AUTOPLAY_SPOTIFY_HOURLY_CAP = '0'
        expect(autoplaySpotifyHourlyCap()).toBe(0)
        expect(claimSpotifySearch(undefined, T0)).toBe(false)

        process.env.AUTOPLAY_SPOTIFY_HOURLY_CAP = 'lots'
        expect(autoplaySpotifyHourlyCap()).toBe(
            DEFAULT_AUTOPLAY_SPOTIFY_HOURLY_CAP,
        )
        process.env.AUTOPLAY_SPOTIFY_HOURLY_CAP = '-3'
        expect(autoplaySpotifyHourlyCap()).toBe(
            DEFAULT_AUTOPLAY_SPOTIFY_HOURLY_CAP,
        )
    })
})
