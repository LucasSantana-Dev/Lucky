const mockSearchYoutubei = jest.fn()
const mockSearchYtDlp = jest.fn()

jest.mock('./youtubeiNativeStream', () => ({
    searchYoutubeiCandidates: (...args: unknown[]) =>
        mockSearchYoutubei(...args),
}))
jest.mock('./ytdlpProcess', () => ({
    searchYtDlpCandidates: (...args: unknown[]) => mockSearchYtDlp(...args),
}))
jest.mock('@lucky/shared/utils', () => ({ debugLog: jest.fn() }))

import {
    YOUTUBEI_FAST_SEARCH_TIMEOUT_MS,
    searchYouTubeCandidates,
} from './youtubeSearch'

const hit = { id: 'abc', title: 'Song', channel: 'Artist', durationSec: 200 }

describe('searchYouTubeCandidates', () => {
    beforeEach(() => jest.clearAllMocks())

    it('uses youtubei and never spawns yt-dlp when it answers', async () => {
        mockSearchYoutubei.mockResolvedValue([hit])

        await expect(searchYouTubeCandidates('song artist')).resolves.toEqual({
            candidates: [hit],
            via: 'youtubei',
        })
        expect(mockSearchYoutubei).toHaveBeenCalledWith(
            'song artist',
            5,
            YOUTUBEI_FAST_SEARCH_TIMEOUT_MS,
        )
        expect(mockSearchYtDlp).not.toHaveBeenCalled()
    })

    it('falls back to yt-dlp when youtubei fails', async () => {
        mockSearchYoutubei.mockRejectedValue(new Error('timed out'))
        mockSearchYtDlp.mockResolvedValue([hit])

        await expect(searchYouTubeCandidates('song artist')).resolves.toEqual({
            candidates: [hit],
            via: 'yt-dlp',
        })
        expect(mockSearchYtDlp).toHaveBeenCalledWith('song artist')
    })

    it('falls back to yt-dlp when youtubei finds nothing', async () => {
        mockSearchYoutubei.mockResolvedValue([])
        mockSearchYtDlp.mockResolvedValue([hit])

        await expect(searchYouTubeCandidates('q')).resolves.toEqual({
            candidates: [hit],
            via: 'yt-dlp',
        })
    })

    it('lets a yt-dlp failure through when both fail', async () => {
        mockSearchYoutubei.mockRejectedValue(new Error('down'))
        mockSearchYtDlp.mockRejectedValue(new Error('HTTP Error 403'))

        await expect(searchYouTubeCandidates('q')).rejects.toThrow(
            'HTTP Error 403',
        )
    })
})
