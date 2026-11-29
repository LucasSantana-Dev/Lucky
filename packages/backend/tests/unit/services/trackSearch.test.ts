import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import { getSpotifyClientToken, searchSpotifyTracks } from '@lucky/shared/utils'
import {
    resetTrackSearchCache,
    suggestTracks,
} from '../../../src/services/trackSearch'

jest.mock('@lucky/shared/utils', () => ({
    getSpotifyClientToken: jest.fn(),
    searchSpotifyTracks: jest.fn(),
}))

const token = jest.mocked(getSpotifyClientToken)
const search = jest.mocked(searchSpotifyTracks)

const queen = {
    name: 'Bohemian Rhapsody',
    artist: 'Queen',
    url: 'https://open.spotify.com/track/1',
    durationMs: 354320,
    album: {
        name: 'A Night at the Opera',
        type: 'album',
        artist: 'Queen',
        imageUrl: 'https://i.scdn.co/image/a',
    },
}

describe('suggestTracks', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        resetTrackSearchCache()
        token.mockResolvedValue('client-token')
        search.mockResolvedValue([queen])
    })

    test('maps Spotify matches into suggestions', async () => {
        await expect(suggestTracks('  bohemian ')).resolves.toEqual([
            {
                title: 'Bohemian Rhapsody',
                artist: 'Queen',
                url: 'https://open.spotify.com/track/1',
                durationMs: 354320,
                imageUrl: 'https://i.scdn.co/image/a',
                album: 'A Night at the Opera',
            },
        ])
        expect(search).toHaveBeenCalledWith(
            'client-token',
            'bohemian',
            8,
            expect.any(AbortSignal),
        )
    })

    test('fills missing length and cover with null', async () => {
        search.mockResolvedValue([
            {
                name: 'Song',
                artist: 'Band',
                url: 'https://open.spotify.com/track/2',
            },
        ])
        const [track] = await suggestTracks('song')
        expect(track.durationMs).toBeNull()
        expect(track.imageUrl).toBeNull()
        expect(track.album).toBeNull()
    })

    test.each(['a', ' ', 'https://youtu.be/abc'])(
        'asks nothing for %j',
        async (typed) => {
            await expect(suggestTracks(typed)).resolves.toEqual([])
            expect(search).not.toHaveBeenCalled()
        },
    )

    test('answers a repeated query from the cache', async () => {
        await suggestTracks('Queen')
        await suggestTracks('queen  ')
        expect(search).toHaveBeenCalledTimes(1)
    })

    test('does not cache an empty answer', async () => {
        search.mockResolvedValueOnce([])
        await expect(suggestTracks('queen')).resolves.toEqual([])
        await expect(suggestTracks('queen')).resolves.toHaveLength(1)
        expect(search).toHaveBeenCalledTimes(2)
    })

    test('drops repeated tracks', async () => {
        search.mockResolvedValue([queen, queen])
        await expect(suggestTracks('queen')).resolves.toHaveLength(1)
    })

    test('gives nothing without Spotify credentials', async () => {
        token.mockResolvedValue(null)
        await expect(suggestTracks('queen')).resolves.toEqual([])
        expect(search).not.toHaveBeenCalled()
    })

    test('gives nothing when the lookup throws', async () => {
        search.mockRejectedValue(new Error('boom'))
        await expect(suggestTracks('queen')).resolves.toEqual([])
    })
})
