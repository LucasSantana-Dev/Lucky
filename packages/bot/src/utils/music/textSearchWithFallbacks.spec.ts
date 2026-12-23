import { partial } from '../../../tests/utils/partial.js'
import { QueryType } from 'discord-player'

const warnLogMock = jest.fn()
const isHostedYoutubeEnabledMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...a: unknown[]) => warnLogMock(...a),
}))
jest.mock('../../config/featureFlags', () => ({
    isHostedYoutubeEnabled: () => isHostedYoutubeEnabledMock(),
}))
jest.mock(
    '../../functions/music/commands/play/handlers/resolveProvider',
    () => ({
        TEXT_SEARCH_BLOCKED_EXTRACTORS: ['spotify', 'attachment'],
        SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS: [
            'spotify',
            'attachment',
            'youtubei',
        ],
    }),
)
jest.mock('../../functions/music/commands/play/queryUtils', () => ({
    isUrl: (q: string) => q.startsWith('https://'),
}))

import { searchTextWithFallbacks } from './textSearchWithFallbacks'
import type { CustomClient } from '../../types'

const searchMock = jest.fn()
const client = { player: { search: searchMock } } as unknown as CustomClient
const found = (id: string) => ({ tracks: [{ id }] })
const empty = { tracks: [] }

describe('searchTextWithFallbacks', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        isHostedYoutubeEnabledMock.mockReturnValue(true)
    })

    it('returns the primary hit without trying another engine', async () => {
        searchMock.mockResolvedValueOnce(found('spotify'))

        const result = await searchTextWithFallbacks(client, 'song artist')

        expect(result).toEqual(found('spotify'))
        expect(searchMock).toHaveBeenCalledTimes(1)
    })

    it('finds the song on YouTube when Spotify is blocked and throws', async () => {
        searchMock
            .mockRejectedValueOnce(new Error('Spotify 429'))
            .mockResolvedValueOnce(found('yt'))

        const result = await searchTextWithFallbacks(
            client,
            'song artist',
            partial({
                id: 'u1',
            }),
        )

        expect(result).toEqual(found('yt'))
        expect(searchMock).toHaveBeenLastCalledWith('song artist', {
            requestedBy: { id: 'u1' },
            searchEngine: QueryType.YOUTUBE_SEARCH,
            blockExtractors: ['spotify', 'attachment'],
        })
    })

    it('goes on to SoundCloud when Spotify and YouTube miss', async () => {
        searchMock
            .mockResolvedValueOnce(empty)
            .mockRejectedValueOnce(new Error('yt down'))
            .mockResolvedValueOnce(found('sc'))

        const result = await searchTextWithFallbacks(client, 'song artist')

        expect(result).toEqual(found('sc'))
        expect(searchMock.mock.calls[2][1]).toMatchObject({
            searchEngine: QueryType.SOUNDCLOUD_SEARCH,
            blockExtractors: ['spotify', 'attachment', 'youtubei'],
        })
        expect(warnLogMock).toHaveBeenCalledTimes(1)
    })

    it('skips YouTube when hosted YouTube is off', async () => {
        isHostedYoutubeEnabledMock.mockReturnValue(false)
        searchMock
            .mockResolvedValueOnce(empty)
            .mockResolvedValueOnce(found('sc'))

        await searchTextWithFallbacks(client, 'song artist')

        expect(searchMock.mock.calls[1][1].searchEngine).toBe(
            QueryType.SOUNDCLOUD_SEARCH,
        )
    })

    // With a stray space, a refused link was searched as a song name.
    it.each([
        'https://open.spotify.com/track/x',
        ' https://host.example/song.mp3',
    ])('does not retry the URL "%s"', async (url) => {
        searchMock.mockResolvedValue(empty)

        const result = await searchTextWithFallbacks(client, url)

        expect(result).toEqual(empty)
        expect(searchMock).toHaveBeenCalledTimes(1)
    })

    it('rethrows the primary error when every arm misses', async () => {
        const blocked = new Error('Spotify 429')
        searchMock.mockRejectedValueOnce(blocked).mockResolvedValue(empty)

        await expect(
            searchTextWithFallbacks(client, 'song artist'),
        ).rejects.toBe(blocked)
    })
})
