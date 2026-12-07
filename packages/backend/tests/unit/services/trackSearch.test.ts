import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import {
    getSpotifyClientToken,
    isSpotifyBlocked,
    searchDeezerCatalogTracks,
    searchSpotifyTracks,
} from '@lucky/shared/utils'
import {
    resetTrackSearchCache,
    suggestTracks,
} from '../../../src/services/trackSearch'

jest.mock('@lucky/shared/utils', () => ({
    getSpotifyClientToken: jest.fn(),
    isSpotifyBlocked: jest.fn(),
    searchDeezerCatalogTracks: jest.fn(),
    searchSpotifyTracks: jest.fn(),
}))

const token = jest.mocked(getSpotifyClientToken)
const search = jest.mocked(searchSpotifyTracks)
const deezer = jest.mocked(searchDeezerCatalogTracks)
const blocked = jest.mocked(isSpotifyBlocked)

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
        // Deezer has nothing unless a test says otherwise: the cases below
        // exercise the Spotify reserve.
        deezer.mockResolvedValue([])
        blocked.mockReturnValue(false)
    })

    test('answers from Deezer first, valued with its search text', async () => {
        deezer.mockResolvedValue([
            {
                title: 'Vampira',
                artist: 'Matuê',
                album: '333',
                durationMs: 180000,
                imageUrl: 'https://cdn-images.dzcdn.net/cover.jpg',
                coverUrl: null,
            },
        ])

        await expect(suggestTracks('vampira')).resolves.toEqual([
            {
                title: 'Vampira',
                artist: 'Matuê',
                url: 'Matuê - Vampira',
                durationMs: 180000,
                imageUrl: 'https://cdn-images.dzcdn.net/cover.jpg',
                album: '333',
            },
        ])
        expect(deezer).toHaveBeenCalledWith(
            'vampira',
            8,
            expect.any(AbortSignal),
        )
        expect(search).not.toHaveBeenCalled()
    })

    test('does not ask a blocked Spotify when Deezer has nothing', async () => {
        blocked.mockReturnValue(true)

        await expect(suggestTracks('vampira')).resolves.toEqual([])
        expect(search).not.toHaveBeenCalled()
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
