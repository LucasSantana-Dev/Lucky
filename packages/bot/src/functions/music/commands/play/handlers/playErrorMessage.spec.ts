import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const isExtractorDegradedMock = jest.fn(() => false)

const errorLogMock = jest.fn()
const warnLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    errorLog: (...args: unknown[]) => errorLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
}))

jest.mock('../../../../../handlers/player/extractorHealth', () => ({
    isExtractorDegraded: (
        ...args: Parameters<typeof isExtractorDegradedMock>
    ) => isExtractorDegradedMock(...args),
}))

import {
    classifyPlayFailure,
    logPlayFailure,
    resolvePlayErrorMessage,
} from './playErrorMessage'
import {
    YoutubePlaylistUnavailableError,
    YoutubeVideoUnavailableError,
} from './youtubeLinkErrors'
import { AsmrBlockedError } from '../../../../../utils/music/asmrFilter'

describe('resolvePlayErrorMessage', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        isExtractorDegradedMock.mockReturnValue(false)
    })

    it('reports sources unreachable for a no-results error while youtube is degraded', () => {
        isExtractorDegradedMock.mockReturnValue(true)
        const error = new Error(
            'No results found for "some song" (Extractor: com.discord-player.youtube)',
        )

        expect(
            resolvePlayErrorMessage(
                error,
                'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            ),
        ).toBe(
            'Music sources are currently unreachable. Please try again in a few minutes.',
        )
        expect(isExtractorDegradedMock).toHaveBeenCalledWith('youtube')
    })

    it('does not claim an outage for a text search that found nothing (#2000)', () => {
        // A text search falls through to Spotify and SoundCloud. If it still
        // finds nothing, the healthy engines answered correctly — saying
        // "unreachable" reported an outage that did not happen.
        isExtractorDegradedMock.mockReturnValue(true)
        const error = new Error(
            'No results found for "asdkjhasd" (Extractor: com.discord-player.soundcloudextractor)',
        )

        expect(resolvePlayErrorMessage(error, 'asdkjhasd')).not.toBe(
            'Music sources are currently unreachable. Please try again in a few minutes.',
        )
    })

    it('does not claim an outage for a spotify url while youtube is degraded', () => {
        isExtractorDegradedMock.mockReturnValue(true)
        const error = new Error('No results found for "track"')

        expect(
            resolvePlayErrorMessage(
                error,
                'https://open.spotify.com/track/abc',
            ),
        ).not.toBe(
            'Music sources are currently unreachable. Please try again in a few minutes.',
        )
    })

    it('stays generic when no query is supplied rather than guessing an outage', () => {
        isExtractorDegradedMock.mockReturnValue(true)
        const error = new Error('No results found for "some song"')

        expect(resolvePlayErrorMessage(error)).toMatch(
            /^Couldn't find that song/,
        )
    })

    it('says the song was not found, without the raw error, when youtube is healthy', () => {
        isExtractorDegradedMock.mockReturnValue(false)
        const error = new Error('No results found for "some song"')

        expect(resolvePlayErrorMessage(error)).toMatch(
            /^Couldn't find that song/,
        )
    })

    it('does not override an unrelated error even while youtube is degraded', () => {
        isExtractorDegradedMock.mockReturnValue(true)
        const error = new Error('ffmpeg exited unexpectedly')

        expect(resolvePlayErrorMessage(error)).not.toBe(
            'Music sources are currently unreachable. Please try again in a few minutes.',
        )
    })

    it('handles a non-Error thrown value without throwing', () => {
        isExtractorDegradedMock.mockReturnValue(true)

        expect(() =>
            resolvePlayErrorMessage('plain string error'),
        ).not.toThrow()
    })
})

describe('classifyPlayFailure', () => {
    it('counts a search with no results as a user error', () => {
        const error = new Error('No results found for "zzz" (Extractor: N/A)')
        error.name = 'NoResultError'

        expect(classifyPlayFailure(error)).toEqual({
            outcome: 'user_error',
            errorClass: 'Error',
        })
    })

    it('counts a blocked ASMR request as a user error', () => {
        expect(classifyPlayFailure(new AsmrBlockedError()).outcome).toBe(
            'user_error',
        )
    })

    it('counts any other failure as an error with its class', () => {
        expect(classifyPlayFailure(new TypeError('boom'))).toEqual({
            outcome: 'error',
            errorClass: 'TypeError',
        })
    })
})

describe('resolvePlayErrorMessage for YouTube links', () => {
    const t = (key: string) => `t:${key}`

    it('explains that ASMR is blocked', () => {
        expect(resolvePlayErrorMessage(new AsmrBlockedError(), 'asmr', t)).toBe(
            't:music.errors.asmrBlocked',
        )
        expect(resolvePlayErrorMessage(new AsmrBlockedError())).toMatch(/ASMR/)
    })

    it('uses the translated playlist message', () => {
        expect(
            resolvePlayErrorMessage(
                new YoutubePlaylistUnavailableError(),
                'https://www.youtube.com/playlist?list=PLabc',
                t,
            ),
        ).toBe('t:music.errors.youtubePlaylistUnavailable')
    })

    it('uses the translated video message', () => {
        expect(
            resolvePlayErrorMessage(
                new YoutubeVideoUnavailableError(),
                undefined,
                t,
            ),
        ).toBe('t:music.errors.youtubeVideoUnavailable')
    })

    it('says a link is unsupported when only the attachment extractor claimed it', () => {
        // Prod 2026-11-22: a pasted link no real extractor handles fell to
        // AttachmentExtractor and the user saw its raw extractor id.
        const error = new Error(
            'No results found for "https://example.com/song" (Extractor: com.discord-player.attachmentextractor)',
        )

        expect(
            resolvePlayErrorMessage(error, 'https://example.com/song', t),
        ).toBe('t:music.errors.unsupportedLink')
        const fallback = resolvePlayErrorMessage(
            error,
            'https://example.com/song',
        )
        expect(fallback).toMatch(/link isn't supported/i)
        expect(fallback).toContain(
            'audio file links from Discord, archive.org and raw.githubusercontent.com',
        )
        expect(fallback).not.toContain('attachmentextractor')
    })

    it.each([
        'https://cdn.discordapp.com/attachments/1/2/expired.mp3',
        'https://media.discordapp.net/attachments/1/2/unavailable.mp4',
        'https://archive.org/download/fixture/unavailable.mp4',
        'https://ia800.us.archive.org/fixture/unavailable.mp4',
        'https://raw.githubusercontent.com/owner/fixture/main/audio.mp3',
    ])('explains a refused file on an allowed host: %s', (query) => {
        const error = new Error(
            `No results found for "${query}" (Extractor: com.discord-player.attachmentextractor)`,
        )
        expect(resolvePlayErrorMessage(error, query, t)).toBe(
            't:music.errors.audioFileUnavailable',
        )
        expect(resolvePlayErrorMessage(error, query)).toMatch(
            /audio file.*expired.*removed.*unreadable/i,
        )
    })

    it.each([
        'https://archive.org.example.com/fixture/audio.mp3',
        'https://example.com/archive.org/audio.mp3',
        'https://example.com/?url=https://cdn.discordapp.com/audio.mp3',
    ])(
        'does not mistake a lookalike host for a supported file: %s',
        (query) => {
            const error = new Error(
                `No results found for "${query}" (Extractor: com.discord-player.attachmentextractor)`,
            )
            expect(resolvePlayErrorMessage(error, query, t)).toBe(
                't:music.errors.unsupportedLink',
            )
        },
    )

    it('answers a text search in the reader language, without the extractor id', () => {
        const error = new Error(
            'No results found for "some song" (Extractor: com.discord-player.attachmentextractor)',
        )

        expect(resolvePlayErrorMessage(error, 'some song', t)).toBe(
            't:music.errors.noResults',
        )
        expect(resolvePlayErrorMessage(error, 'some song')).not.toMatch(
            /extractor/i,
        )
    })

    it.each([
        [
            'https://open.spotify.com/playlist/37i9dQZEVXgCqUlvx6uBAK',
            'spotifyPlaylistUnavailable',
        ],
        [
            'https://open.spotify.com/intl-pt/playlist/6bbFU9cDaCD2jHHL6t2Akw',
            'spotifyPlaylistUnavailable',
        ],
        ['https://open.spotify.com/album/abc', 'spotifyLinkUnavailable'],
        ['https://open.spotify.com/track/abc', 'spotifyLinkUnavailable'],
        ['https://open.spotify.com/episode/abc', 'unsupportedLink'],
    ])('explains why %s did not open', (query, key) => {
        const error = new Error(
            `No results found for "${query}" (Extractor: com.discord-player.attachmentextractor)`,
        )

        expect(resolvePlayErrorMessage(error, query, t)).toBe(
            `t:music.errors.${key}`,
        )
    })

    it('does not blame the link when the url only mentions attachmentextractor', () => {
        const query = 'https://example.com/attachmentextractor'
        const error = new Error(
            `No results found for "${query}" (Extractor: com.discord-player.soundcloudextractor)`,
        )

        expect(resolvePlayErrorMessage(error, query, t)).not.toBe(
            't:music.errors.unsupportedLink',
        )
    })

    it('reports an outage, not an unsupported link, for a youtube url while youtube is degraded', () => {
        isExtractorDegradedMock.mockReturnValue(true)
        const query = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
        const error = new Error(
            `No results found for "${query}" (Extractor: com.discord-player.attachmentextractor)`,
        )

        expect(resolvePlayErrorMessage(error, query, t)).toBe(
            't:music.errors.sourcesUnreachable',
        )
        expect(resolvePlayErrorMessage(error, query)).toMatch(
            /currently unreachable/,
        )
    })

    it('falls back to English without a translator', () => {
        expect(
            resolvePlayErrorMessage(new YoutubePlaylistUnavailableError()),
        ).toMatch(/playlists aren't available/i)
        expect(
            resolvePlayErrorMessage(new YoutubeVideoUnavailableError()),
        ).toMatch(/couldn't play this youtube link/i)
    })
})

describe('logPlayFailure', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        isExtractorDegradedMock.mockReturnValue(false)
    })

    it('logs a no-results failure as a warning with the query out of the message', () => {
        const error = new Error(
            'No results found for "secret query" (Extractor: x)',
        )
        error.name = 'NoResultError'

        logPlayFailure('Play command error:', error, {
            query: 'secret query',
            guildId: 'g1',
        })

        expect(errorLogMock).not.toHaveBeenCalled()
        expect(warnLogMock).toHaveBeenCalledTimes(1)
        const arg = warnLogMock.mock.calls[0][0]
        expect(arg.message).not.toContain('secret query')
        expect(arg.data).toEqual({ guildId: 'g1', query: 'secret query' })
    })

    it('drops the query string of a link on the no-results warning', () => {
        const error = new Error('No results found for "x" (Extractor: y)')
        error.name = 'NoResultError'

        logPlayFailure('Play command error:', error, {
            query: 'https://on.soundcloud.com/abc?secret_token=s-123',
            guildId: 'g1',
        })

        expect(warnLogMock.mock.calls[0][0].data.query).toBe(
            'https://on.soundcloud.com/abc',
        )
    })

    it('keeps reporting an error when youtube is degraded for a youtube query', () => {
        isExtractorDegradedMock.mockReturnValue(true)
        const error = new Error('No results found for "x" (Extractor: y)')

        logPlayFailure('Play command error:', error, {
            query: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            guildId: 'g1',
        })

        expect(warnLogMock).not.toHaveBeenCalled()
        expect(errorLogMock).toHaveBeenCalledTimes(1)
    })

    it('stays a warning when youtube is degraded but the query is a text search', () => {
        isExtractorDegradedMock.mockReturnValue(true)
        const error = new Error('No results found for "x" (Extractor: y)')

        logPlayFailure('Play command error:', error, {
            query: 'some song',
            guildId: 'g1',
        })

        expect(errorLogMock).not.toHaveBeenCalled()
        expect(warnLogMock).toHaveBeenCalledTimes(1)
    })

    it('labels a blocked asmr failure as asmr, not no results', () => {
        logPlayFailure('Play command error:', new AsmrBlockedError(), {
            query: 'asmr',
            guildId: 'g1',
        })

        expect(errorLogMock).not.toHaveBeenCalled()
        const msg = warnLogMock.mock.calls[0][0].message as string
        expect(msg).toContain('ASMR blocked (expected)')
        expect(msg).not.toContain('no results')
    })

    it('still reports other failures as errors', () => {
        const error = new Error('extractor exploded')

        logPlayFailure('Play command error:', error, {
            query: 'q',
            guildId: 'g1',
        })

        expect(warnLogMock).not.toHaveBeenCalled()
        expect(errorLogMock).toHaveBeenCalledWith({
            message: 'Play command error:',
            error,
            data: { query: 'q', guildId: 'g1' },
        })
    })
})

describe('unsupported link text', () => {
    it.each(['en', 'es', 'pt-BR'])(
        'names the accepted file hosts in %s',
        (locale) => {
            const { music } = JSON.parse(
                readFileSync(
                    join(__dirname, `../../../../../locales/${locale}.json`),
                    'utf8',
                ),
            )

            for (const host of [
                'Discord',
                'archive.org',
                'raw.githubusercontent.com',
            ]) {
                expect(music.errors.unsupportedLink).toContain(host)
            }
        },
    )
})

describe('unavailable audio file text', () => {
    it.each([
        ['en', /expired.*removed.*unreadable/i],
        ['pt-BR', /expirado.*removido.*ilegível/i],
        ['es', /caducado.*eliminado.*ilegible/i],
    ])(
        'explains file failures instead of rejecting the host in %s',
        (locale, pattern) => {
            const { music } = JSON.parse(
                readFileSync(
                    join(__dirname, `../../../../../locales/${locale}.json`),
                    'utf8',
                ),
            )
            const query =
                'https://cdn.discordapp.com/attachments/1/2/expired.mp3'
            const error = new Error(
                `No results found for "${query}" (Extractor: com.discord-player.attachmentextractor)`,
            )
            const t = (key: string) => music.errors[key.split('.').at(-1) ?? '']
            expect(resolvePlayErrorMessage(error, query, t)).toMatch(pattern)
        },
    )
})
