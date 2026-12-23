const mockSearchYoutubei = jest.fn()
const mockSearchYtDlp = jest.fn()

jest.mock('./youtubeiSearch', () => ({
    searchYoutubeiCandidates: (...args: unknown[]) =>
        mockSearchYoutubei(...args),
}))
jest.mock('./ytdlpProcess', () => ({
    searchYtDlpCandidates: (...args: unknown[]) => mockSearchYtDlp(...args),
}))
jest.mock('@lucky/shared/utils', () => ({ debugLog: jest.fn() }))
const mockStalled = jest.fn(() => false)
jest.mock(
    '../../services/musicRecommendation/autoplay/youtubeSearchBreaker',
    () => ({ isYoutubeSearchStalled: () => mockStalled() }),
)

import {
    YOUTUBEI_FAST_SEARCH_TIMEOUT_MS,
    searchYouTubeCandidates,
    withoutAgeGatedWords,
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

    it('goes straight to yt-dlp while the in-process search is stalled', async () => {
        mockStalled.mockReturnValueOnce(true)
        mockSearchYtDlp.mockResolvedValue([hit])

        await expect(searchYouTubeCandidates('song artist')).resolves.toEqual({
            candidates: [hit],
            via: 'yt-dlp',
        })
        expect(mockSearchYoutubei).not.toHaveBeenCalled()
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

    // Prod 2026-12-03: "Sexo, Violencia y Llantas" (ROSALÍA) was suggested by
    // the /play autocomplete and then "not found": YouTube answers any
    // logged-out search with "Sexo" with an age check and zero videos.
    describe('age-gated words', () => {
        const rosalia = 'Sexo, Violencia y Llantas ROSALÍA official audio'
        const official = {
            id: 'svyl',
            title: 'ROSALÍA - Sexo, Violencia y Llantas (Official Lyric Video)',
            channel: 'ROSALÍA',
            durationSec: 143,
        }

        it('retries youtubei without the word when the query finds nothing', async () => {
            mockSearchYoutubei.mockImplementation(async (q: string) =>
                /sexo/i.test(q) ? [] : [official],
            )

            await expect(searchYouTubeCandidates(rosalia)).resolves.toEqual({
                candidates: [official],
                via: 'youtubei',
            })
            expect(mockSearchYoutubei).toHaveBeenNthCalledWith(
                2,
                'Violencia y Llantas ROSALÍA official audio',
                5,
                YOUTUBEI_FAST_SEARCH_TIMEOUT_MS,
            )
            expect(mockSearchYtDlp).not.toHaveBeenCalled()
        })

        it('retries yt-dlp without the word when youtubei is down', async () => {
            mockSearchYoutubei.mockRejectedValue(new Error('down'))
            mockSearchYtDlp.mockImplementation(async (q: string) =>
                /sexo/i.test(q) ? [] : [official],
            )

            await expect(searchYouTubeCandidates(rosalia)).resolves.toEqual({
                candidates: [official],
                via: 'yt-dlp',
            })
            expect(mockSearchYtDlp).toHaveBeenNthCalledWith(1, rosalia)
            expect(mockSearchYtDlp).toHaveBeenNthCalledWith(
                2,
                'Violencia y Llantas ROSALÍA official audio',
            )
        })

        it('drops retry hits that lack the removed word', async () => {
            const otherSong = {
                id: 'other',
                title: 'Violencia y Llantas (Cover)',
                channel: 'Someone',
                durationSec: 140,
            }
            mockSearchYoutubei.mockImplementation(async (q: string) =>
                /sexo/i.test(q) ? [] : [otherSong, official],
            )

            await expect(searchYouTubeCandidates(rosalia)).resolves.toEqual({
                candidates: [official],
                via: 'youtubei',
            })
        })

        it('finds nothing when no retry hit carries the removed word', async () => {
            const otherSong = {
                id: 'other',
                title: 'Violencia y Llantas',
                channel: 'Someone',
                durationSec: 140,
            }
            mockSearchYoutubei.mockImplementation(async (q: string) =>
                /sexo/i.test(q) ? [] : [otherSong],
            )
            mockSearchYtDlp.mockImplementation(async (q: string) =>
                /sexo/i.test(q) ? [] : [otherSong],
            )

            await expect(searchYouTubeCandidates(rosalia)).resolves.toEqual({
                candidates: [],
                via: 'yt-dlp',
            })
        })

        it('keeps the original query when it already finds the song', async () => {
            mockSearchYoutubei.mockResolvedValue([official])

            await searchYouTubeCandidates(rosalia)

            expect(mockSearchYoutubei).toHaveBeenCalledTimes(1)
        })

        it('does not retry a query without age-gated words', async () => {
            mockSearchYoutubei.mockResolvedValue([])
            mockSearchYtDlp.mockResolvedValue([])

            await expect(
                searchYouTubeCandidates('LLYLM ROSALÍA official audio'),
            ).resolves.toEqual({ candidates: [], via: 'yt-dlp' })
            expect(mockSearchYoutubei).toHaveBeenCalledTimes(1)
            expect(mockSearchYtDlp).toHaveBeenCalledTimes(1)
        })

        it('reports the original yt-dlp error when every try fails', async () => {
            mockSearchYoutubei.mockResolvedValue([])
            mockSearchYtDlp
                .mockRejectedValueOnce(new Error('first'))
                .mockRejectedValueOnce(new Error('second'))

            await expect(searchYouTubeCandidates(rosalia)).rejects.toThrow(
                'first',
            )
        })
    })
})

describe('withoutAgeGatedWords', () => {
    it.each([
        [
            'Sexo, Violencia y Llantas ROSALÍA official audio',
            'Violencia y Llantas ROSALÍA official audio',
        ],
        ['Sexo, Violencia y Llantas ROSALÍA', 'Violencia y Llantas ROSALÍA'],
        ['Sexo FOTO EM GRUPO official audio', 'FOTO EM GRUPO official audio'],
        ['Sex and House Lemex, RENNAN', 'and House Lemex, RENNAN'],
        ['Xho Sex Hunxho', 'Xho Hunxho'],
        ['Sex-Pistols Anarchy', 'Pistols Anarchy'],
        ['Hey Sexo! ROSALÍA', 'Hey ROSALÍA'],
    ])('%s -> %s', (query, expected) => {
        expect(withoutAgeGatedWords(query)).toBe(expected)
    })

    it.each([
        'LLYLM ROSALÍA official audio',
        'Sexy Magic CA7RIEL & Paco Amoroso',
        'Sussex Hymn',
        'Sexo',
        'Sexo!',
        '- Sex -',
    ])('leaves %s alone', (query) => {
        expect(withoutAgeGatedWords(query)).toBeNull()
    })
})
