import type { YearRecapPayload } from '@lucky/shared/services'
import type { SpotifyArtist, SpotifyTrackRef } from '@lucky/shared/utils'

jest.mock('@lucky/shared/utils', () => ({
    getSpotifyClientToken: jest.fn(),
    searchSpotifyArtists: jest.fn(),
    searchSpotifyTracks: jest.fn(),
    warnLog: jest.fn(),
}))
jest.mock('../../lastfm', () => ({ getArtistTopTags: jest.fn() }))
jest.mock('@lucky/shared/services/render/recapIdentity', () => ({
    recapIdentity: {
        track: (title: string, author: string) => ({
            key: `${title.toLowerCase()}::${author.toLowerCase()}`,
            title,
            author,
        }),
        artist: (name: string) => ({ key: name.toLowerCase(), name }),
    },
}))

import {
    lookupYearSound,
    primaryGenre,
    rankAlbum,
    rankGenres,
} from './recapYearSound'

function year(overrides: Partial<YearRecapPayload> = {}): YearRecapPayload {
    return {
        year: 2026,
        guildId: 'g-1',
        from: '2026-11-01T18:00:00.000Z',
        to: '2026-12-13T18:00:00.000Z',
        weeks: 6,
        plays: 100,
        skips: 5,
        autoplayPlays: 30,
        listenedSeconds: 3600,
        artistCount: 3,
        topTracks: [
            { title: 'One', author: 'A', plays: 6 },
            { title: 'Two', author: 'A', plays: 4 },
            { title: 'Three', author: 'B', plays: 3 },
        ],
        topArtists: [
            { name: 'A', plays: 10 },
            { name: 'B', plays: 6 },
            { name: 'C', plays: 4 },
        ],
        busiestWeek: null,
        ...overrides,
    }
}

function artist(
    name: string,
    extra: Partial<SpotifyArtist> = {},
): SpotifyArtist {
    return {
        id: name,
        name,
        imageUrl: `https://photo/${name}`,
        popularity: 1,
        genres: [],
        ...extra,
    }
}

function track(
    name: string,
    by: string,
    album?: Partial<NonNullable<SpotifyTrackRef['album']>>,
): SpotifyTrackRef {
    return {
        name,
        artist: by,
        url: `https://open/${name}`,
        album: album && {
            name: 'Record',
            type: 'album',
            artist: by,
            imageUrl: `https://art/${name}`,
            ...album,
        },
    }
}

describe('primaryGenre', () => {
    it('skips tags that name a place, a time or a listener', () => {
        expect(
            primaryGenre(['seen live', 'Brazilian', '2000s', 'Hip-Hop', 'rap']),
        ).toBe('hip hop')
        expect(primaryGenre(['favorites', '90s'])).toBeNull()
    })
})

describe('rankGenres', () => {
    it('gives each artist to its genre and shares over tagged plays', () => {
        expect(
            rankGenres([
                { plays: 10, genre: 'rock' },
                { plays: 6, genre: 'funk' },
                { plays: 4, genre: 'rock' },
                { plays: 50, genre: null },
            ]),
        ).toEqual([
            { name: 'rock', percent: 70 },
            { name: 'funk', percent: 30 },
        ])
        expect(rankGenres([{ plays: 3, genre: null }])).toEqual([])
    })
})

describe('rankAlbum', () => {
    it('adds the plays of songs on the same album, ignoring singles', () => {
        expect(
            rankAlbum([
                { plays: 6, ref: track('One', 'A', {}) },
                { plays: 4, ref: track('Two', 'A', {}) },
                { plays: 9, ref: track('Hit', 'B', { type: 'single' }) },
                { plays: 2, ref: null },
            ]),
        ).toEqual({
            title: 'Record',
            artist: 'A',
            plays: 10,
            coverUrl: 'https://art/One',
        })
    })

    it('needs more than one play', () => {
        expect(rankAlbum([{ plays: 1, ref: track('One', 'A', {}) }])).toBeNull()
    })
})

describe('lookupYearSound', () => {
    const deps = () => ({
        token: jest.fn(async () => 'tok'),
        searchArtists: jest.fn(async (_: string, q: string) =>
            q === 'C'
                ? [artist('Someone else')]
                : [artist(q, { genres: ['mpb'] })],
        ),
        searchTracks: jest.fn(async (_: string, q: string) => {
            const [title, by] = q.split(' ')
            return [track(title, by, {})]
        }),
        artistTags: jest.fn(async (name: string) =>
            name === 'A' ? ['seen live', 'rock'] : [],
        ),
    })

    it('finds genres, the album, photos and album art', async () => {
        const d = deps()
        const sound = await lookupYearSound(year(), d)

        expect(sound.genres).toEqual([
            { name: 'rock', percent: 63 },
            { name: 'mpb', percent: 38 },
        ])
        expect(sound.album).toMatchObject({
            title: 'Record',
            artist: 'A',
            plays: 10,
        })
        expect(sound.artistPhotos).toEqual([
            'https://photo/A',
            'https://photo/B',
            null,
        ])
        expect(sound.trackCovers).toEqual([
            'https://art/One',
            'https://art/Two',
            'https://art/Three',
        ])
    })

    it('uses only Last.fm without a Spotify token', async () => {
        const d = { ...deps(), token: jest.fn(async () => null) }
        const sound = await lookupYearSound(year(), d)

        expect(sound.genres).toEqual([{ name: 'rock', percent: 100 }])
        expect(sound.album).toBeNull()
        expect(sound.artistPhotos).toEqual([])
        expect(d.searchTracks).not.toHaveBeenCalled()
    })

    it('ignores a Spotify track by another artist', async () => {
        const d = {
            ...deps(),
            searchTracks: jest.fn(async () => [track('One', 'Cover Band', {})]),
        }
        const sound = await lookupYearSound(year(), d)

        expect(sound.album).toBeNull()
        expect(sound.trackCovers).toEqual([null, null, null])
    })
})
