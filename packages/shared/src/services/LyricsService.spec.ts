import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { LyricsService, stripBracketedAnnotations } from './LyricsService'

describe('stripBracketedAnnotations', () => {
    it('removes parentheses and brackets groups', () => {
        expect(stripBracketedAnnotations('Song (feat. X) [HD]')).toBe(
            'Song    ',
        )
    })

    it('removes nested groups completely', () => {
        expect(
            stripBracketedAnnotations('Song (Live (2019 Remaster)) Title'),
        ).toBe('Song   Title')
        expect(stripBracketedAnnotations('Song [Mix (Edit)] end')).toBe(
            'Song   end',
        )
    })

    it('keeps text after an unclosed opener', () => {
        expect(stripBracketedAnnotations('Song (feat. X')).toBe('Song (feat. X')
    })

    it('ignores a stray closer', () => {
        expect(stripBracketedAnnotations('Song) Title')).toBe('Song) Title')
    })

    it('returns empty for a non-string input', () => {
        expect(
            stripBracketedAnnotations(['(a)', 'b'] as unknown as string),
        ).toBe('')
    })

    it('stays linear on long runs of openers', () => {
        const start = Date.now()
        stripBracketedAnnotations('('.repeat(200_000))
        stripBracketedAnnotations('[('.repeat(100_000))
        expect(Date.now() - start).toBeLessThan(500)
    })
})

describe('LyricsService cleanSearchQuery', () => {
    const clean = (q: string): string =>
        new LyricsService()['cleanSearchQuery'](q)

    it('drops annotations, common suffixes and special characters', () => {
        expect(clean('Artist - Song (Live) - Official Video')).toBe(
            'Artist - Song',
        )
        expect(clean('Song [HD] -lyrics!')).toBe('Song')
        expect(clean('Rock & Roll')).toBe('Rock Roll')
    })

    it('stays linear on repeated suffix markers', () => {
        // A non-final newline makes the old `.*$` fail and retry at every
        // marker (quadratic, ~3 s here); the exec + slice version is instant.
        const input = '-mv' + '-4k'.repeat(50_000) + '\nx'
        const start = Date.now()
        expect(clean(input)).toBe('')
        expect(Date.now() - start).toBeLessThan(500)
    })
})

describe('LyricsService searchLyrics', () => {
    const service = new LyricsService()
    let get: jest.SpiedFunction<typeof fetch>

    const ok = (data: unknown): Response =>
        ({ ok: true, status: 200, json: async () => data }) as Response
    const status = (code: number): Response =>
        ({ ok: false, status: code, json: async () => ({}) }) as Response

    beforeEach(() => {
        jest.restoreAllMocks()
        get = jest.spyOn(globalThis, 'fetch')
    })

    it('finds lyrics by title alone through LRCLIB', async () => {
        get.mockResolvedValueOnce(
            ok([
                { trackName: 'Saint Pablo', instrumental: true },
                {
                    trackName: 'Saint Pablo',
                    artistName: 'Kanye West',
                    instrumental: false,
                    plainLyrics: '  Yeah, yeah  ',
                },
            ]),
        )

        const result = await service.searchLyrics('Saint Pablo')

        expect(result).toEqual({
            title: 'Saint Pablo',
            artist: 'Kanye West',
            lyrics: 'Yeah, yeah',
            source: 'lrclib',
        })
        expect(String(get.mock.calls[0][0])).toBe(
            'https://lrclib.net/api/search?track_name=Saint+Pablo',
        )
    })

    it('narrows LRCLIB by artist when given', async () => {
        get.mockResolvedValueOnce(
            ok([{ trackName: 'Song', artistName: 'Band', plainLyrics: 'la' }]),
        )

        await service.searchLyrics('Song', 'Band')

        expect(String(get.mock.calls[0][0])).toContain('artist_name=Band')
    })

    it('falls back to lyrics.ovh when LRCLIB has nothing', async () => {
        get.mockResolvedValueOnce(ok([])).mockResolvedValueOnce(
            ok({ lyrics: 'from ovh' }),
        )

        const result = await service.searchLyrics('Song', 'Band')

        expect(result).toMatchObject({
            lyrics: 'from ovh',
            source: 'lyrics.ovh',
        })
    })

    it('falls back to lyrics.ovh when LRCLIB fails', async () => {
        get.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(
            ok({ lyrics: 'from ovh' }),
        )

        const result = await service.searchLyrics('Band - Song')

        expect(result).toMatchObject({ lyrics: 'from ovh', artist: 'Band' })
    })

    it('returns NOT_FOUND when no source has lyrics', async () => {
        get.mockResolvedValue(ok([]))

        const result = await service.searchLyrics('Nothing Here')

        expect(result).toMatchObject({ error: 'NOT_FOUND' })
    })

    it('treats a lyrics.ovh 404 as not found without erroring', async () => {
        get.mockResolvedValueOnce(ok([])).mockResolvedValueOnce(status(404))

        const result = await service.searchLyrics('Song', 'Band')

        expect(result).toMatchObject({ error: 'NOT_FOUND' })
    })

    it('falls back when LRCLIB answers with an error status', async () => {
        get.mockResolvedValueOnce(status(500)).mockResolvedValueOnce(
            ok({ lyrics: 'from ovh' }),
        )

        const result = await service.searchLyrics('Song', 'Band')

        expect(result).toMatchObject({ lyrics: 'from ovh' })
    })

    it('sends the User-Agent header and a timeout signal', async () => {
        get.mockResolvedValue(ok([]))

        await service.searchLyrics('Song', 'Band')

        const init = get.mock.calls[0][1] as RequestInit
        expect(init.headers).toEqual({ 'User-Agent': 'Lucky/1.0' })
        expect(init.signal).toBeInstanceOf(AbortSignal)
    })
})
