import { partial } from '../../../../../../tests/utils/partial.js'
import { QueryType } from 'discord-player'

const infoLogMock = jest.fn()
const warnLogMock = jest.fn()
const findDeezerMatchMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    warnLog: warnLogMock,
    infoLog: infoLogMock,
    debugLog: jest.fn(),
}))

jest.mock('@lucky/shared/utils/monitoring', () => ({
    addBreadcrumb: jest.fn(),
}))

jest.mock('../../../../../handlers/player/spotifyApiFailureLog', () => ({
    awaitSpotifyBlockHydration: async () => undefined,
    isSpotifyBlocked: () => false,
    spotifyBlockRemainingSeconds: () => 0,
}))

jest.mock('./deezerCatalogMatch', () => ({
    ...jest.requireActual('./deezerCatalogMatch'),
    findDeezerMatch: (...args: unknown[]) => findDeezerMatchMock(...args),
}))

import { resolveQueryWithFallbacks, startDeezerMatch } from './resolveProvider'

const vampira = {
    title: 'Vampira',
    artist: 'Matuê',
    album: 'Máquina do Tempo',
    durationMs: 200_000,
    imageUrl: 'https://cdn/250.jpg',
    coverUrl: 'https://cdn/500.jpg',
}

function upload(title: string, author: string) {
    const t: any = {
        title,
        author,
        url: 'https://www.youtube.com/watch?v=abc',
        metadata: null,
    }
    t.setMetadata = jest.fn((m: unknown) => {
        t.metadata = m
    })
    return t
}

function noResult(): Error {
    const error = new Error('No results')
    error.name = 'NoResultError'
    return error
}

const channel = partial({ id: 'vc-1' })

describe('resolveQueryWithFallbacks with the Deezer catalog', () => {
    const originalEnv = process.env.HOSTED_YOUTUBE_ENABLED

    beforeEach(() => {
        jest.clearAllMocks()
        delete process.env.HOSTED_YOUTUBE_ENABLED
    })

    afterAll(() => {
        if (originalEnv === undefined) delete process.env.HOSTED_YOUTUBE_ENABLED
        else process.env.HOSTED_YOUTUBE_ENABLED = originalEnv
    })

    it('searches YouTube with Deezer "Artist Title" and shows Deezer name and cover', async () => {
        findDeezerMatchMock.mockResolvedValue(vampira)
        const found = upload('Matuê - Vampira (Clipe Oficial)', 'Matuê')
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                await opts.afterSearch({
                    tracks: [found],
                    hasPlaylist: () => false,
                })
                return { track: found }
            }),
        }

        const { telemetry } = await resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: 'vampira matue',
            requestedProvider: 'default',
            searchEngine: QueryType.SPOTIFY_SEARCH,
            playOptions: {},
        })

        expect(player.play).toHaveBeenCalledTimes(1)
        const [, query, opts] = player.play.mock.calls[0]
        expect(query).toBe('Matuê Vampira')
        expect(opts.searchEngine).toBe(QueryType.YOUTUBE_SEARCH)
        expect(opts.blockExtractors).toBeDefined()
        expect(telemetry.catalog).toBe('deezer')
        expect(found.title).toBe('Vampira')
        expect(found.thumbnail).toBe('https://cdn/500.jpg')
    })

    it('runs the old search when the Deezer path finds nothing to stream', async () => {
        findDeezerMatchMock.mockResolvedValue(vampira)
        const player: any = {
            play: jest
                .fn()
                .mockRejectedValueOnce(noResult())
                .mockRejectedValueOnce(noResult())
                .mockRejectedValueOnce(noResult())
                .mockResolvedValue({ track: { title: 'Vampira' } }),
        }

        const { telemetry } = await resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: 'vampira matue',
            requestedProvider: 'default',
            searchEngine: QueryType.SPOTIFY_SEARCH,
            playOptions: {},
        })

        const queries = player.play.mock.calls.map((c: unknown[]) => c[1])
        expect(queries[0]).toBe('Matuê Vampira')
        expect(queries.at(-1)).toBe('vampira matue')
        expect(telemetry.catalog).toBeUndefined()
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message:
                    'Play: Deezer match found nothing to stream, using the old search',
            }),
        )
    })

    function searchResult(tracks: any[]) {
        const result: any = {
            tracks,
            hasPlaylist: () => false,
            setTracks: (next: any[]) => searchResult(next),
        }
        return result
    }

    const song530 = {
        title: '530',
        artist: '¥$',
        album: 'Vultures 1',
        durationMs: 200_000,
        imageUrl: null,
        coverUrl: null,
    }

    it("plays Deezer's song when it is not the first hit", async () => {
        findDeezerMatchMock.mockResolvedValue(vampira)
        const trailer = upload('Gelin 530.Bölüm Fragmanı', 'Kanal 7')
        const found = upload('Matuê - Vampira (Clipe Oficial)', 'Matuê')
        let played: any
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                const ranked = await opts.afterSearch(
                    searchResult([trailer, found]),
                )
                played = ranked.tracks[0]
                return { track: played }
            }),
        }

        await resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: 'vampira matue',
            requestedProvider: 'default',
            searchEngine: QueryType.SPOTIFY_SEARCH,
            playOptions: {},
        })

        expect(player.play).toHaveBeenCalledTimes(1)
        expect(played).toBe(found)
        expect(found.title).toBe('Vampira')
        expect(trailer.title).toBe('Gelin 530.Bölüm Fragmanı')
    })

    it("skips a later hit that is ASMR even when it names Deezer's song", async () => {
        findDeezerMatchMock.mockResolvedValue(vampira)
        const trailer = upload('Gelin 530.Bölüm Fragmanı', 'Kanal 7')
        const asmr = upload('Matuê - Vampira ASMR', 'Matuê')
        const found = upload('Matuê - Vampira (Clipe Oficial)', 'Matuê')
        let played: any
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                const ranked = await opts.afterSearch(
                    searchResult([trailer, asmr, found]),
                )
                played = ranked.tracks[0]
                return { track: played }
            }),
        }

        await resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: 'vampira matue',
            requestedProvider: 'default',
            searchEngine: QueryType.SPOTIFY_SEARCH,
            playOptions: {},
        })

        expect(played).toBe(found)
        expect(asmr.title).toBe('Matuê - Vampira ASMR')
    })

    it("never plays a hit that is not Deezer's song: SoundCloud, then the old search", async () => {
        findDeezerMatchMock.mockResolvedValue(song530)
        const trailer = upload(
            'Gelin 530.Bölüm Fragmanı | Behind the Veil Episode 530 Promo',
            'Kanal 7',
        )
        const requested = upload('530', 'Kanye West')
        const player: any = {
            play: jest.fn(async (_c: unknown, query: string, opts: any) => {
                const pool = query === '530' ? [requested] : [trailer]
                const ranked = await opts.afterSearch(searchResult(pool))
                return { track: ranked.tracks[0] }
            }),
        }

        const { result, telemetry } = await resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: '530',
            requestedProvider: 'default',
            searchEngine: QueryType.SPOTIFY_SEARCH,
            playOptions: {},
        })

        const calls = player.play.mock.calls.map((c: any[]) => [
            c[1],
            c[2].searchEngine,
        ])
        expect(calls[0]).toEqual(['¥$ 530', QueryType.YOUTUBE_SEARCH])
        expect(calls[1]).toEqual(['¥$ 530', QueryType.SOUNDCLOUD_SEARCH])
        expect(calls.slice(2).every(([q]: string[]) => q === '530')).toBe(true)
        expect((result as any).track).toBe(requested)
        expect(telemetry.catalog).toBeUndefined()
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Play: resolved through the Deezer catalog',
                data: expect.objectContaining({ dressed: false }),
            }),
        )
    })

    it('runs the old search when Deezer has no match', async () => {
        findDeezerMatchMock.mockResolvedValue(null)
        const player: any = {
            play: jest.fn().mockResolvedValue({ track: { title: 'x' } }),
        }

        await resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: 'musica triste pra chorar',
            requestedProvider: 'default',
            searchEngine: QueryType.SPOTIFY_SEARCH,
            playOptions: {},
        })

        expect(player.play.mock.calls[0][1]).toBe('musica triste pra chorar')
        expect(player.play.mock.calls[0][2].searchEngine).toBe(
            QueryType.SPOTIFY_SEARCH,
        )
    })

    it('skips Deezer for a chosen provider, a link, or YouTube turned off', async () => {
        const player: any = {
            play: jest.fn().mockResolvedValue({ track: { title: 'x' } }),
        }
        const base = {
            player,
            voiceChannel: channel,
            searchEngine: QueryType.AUTO,
            playOptions: {},
        }

        await resolveQueryWithFallbacks({
            ...base,
            query: 'vampira',
            requestedProvider: 'soundcloud',
        })
        await resolveQueryWithFallbacks({
            ...base,
            query: 'https://open.spotify.com/track/abc',
            requestedProvider: 'default',
        })
        process.env.HOSTED_YOUTUBE_ENABLED = 'false'
        await resolveQueryWithFallbacks({
            ...base,
            query: 'vampira',
            requestedProvider: 'default',
        })

        expect(findDeezerMatchMock).not.toHaveBeenCalled()
    })
})

describe('startDeezerMatch', () => {
    beforeEach(() => {
        findDeezerMatchMock.mockReset().mockResolvedValue(null)
    })

    it('asks Deezer for a plain text', () => {
        startDeezerMatch('vampira matue', 'default')
        expect(findDeezerMatchMock).toHaveBeenCalledWith('vampira matue')
    })

    it.each([
        ['a link', 'https://youtu.be/abc', 'default'],
        ['a chosen provider', 'vampira matue', 'youtube'],
    ])('does not ask for %s', (_case, query, provider) => {
        startDeezerMatch(query, provider)
        expect(findDeezerMatchMock).not.toHaveBeenCalled()
    })
})
