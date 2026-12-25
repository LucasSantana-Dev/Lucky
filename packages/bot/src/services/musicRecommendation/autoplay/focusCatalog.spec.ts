import type { SessionFocus } from './sessionFocus'

const topTracks = jest.fn()
const similarArtists = jest.fn()
const tagTracks = jest.fn()
const deezerTracks = jest.fn()
const serverPlaylist = jest.fn()
const preferredNames = jest.fn()

jest.mock('../../../lastfm', () => ({
    getArtistTopTracks: (...a: unknown[]) => topTracks(...a),
    getSimilarArtists: (...a: unknown[]) => similarArtists(...a),
    getTagTopTracks: (...a: unknown[]) => tagTracks(...a),
}))
jest.mock('@lucky/shared/utils/deezer/deezerCatalog', () => ({
    searchDeezerCatalogTracks: (...a: unknown[]) => deezerTracks(...a),
}))
jest.mock('../../../spotify/spotifyListeningTaste', () => ({
    spotifyTasteOfMembers: async () => [],
}))
jest.mock('../../serverPlaylist/serverPlaylist', () => ({
    getServerPlaylist: (...a: unknown[]) => serverPlaylist(...a),
}))
jest.mock('../feedbackService', () => ({
    recommendationFeedbackService: {
        getPreferredArtistNames: (...a: unknown[]) => preferredNames(...a),
    },
}))
jest.mock('../../../utils/general/shuffled', () => ({
    shuffled: <T>(items: readonly T[]) => [...items],
}))

import { focusCatalog, type FocusCatalogInput } from './focusCatalog'

const input = (blocked: string[] = []): FocusCatalogInput => ({
    guildId: 'guild-1',
    memberIds: ['user-1'],
    history: [],
    blockedArtistKeys: new Set(blocked),
})
const songs = (artist: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({
        title: `${artist} song ${i}`,
        artist,
    }))
const artistsOf = (list: { artist: string }[]) => [
    ...new Set(list.map((s) => s.artist)),
]

describe('focusCatalog', () => {
    beforeEach(() => {
        jest.resetAllMocks()
        topTracks.mockResolvedValue([])
        similarArtists.mockResolvedValue([])
        tagTracks.mockResolvedValue([])
        deezerTracks.mockResolvedValue([])
        serverPlaylist.mockResolvedValue([])
        preferredNames.mockResolvedValue([])
    })

    it('drops live versions and repeated songs of an artist', async () => {
        topTracks.mockResolvedValue([
            { title: 'Bohemian Rhapsody', artist: 'Queen' },
            { title: 'Bohemian Rhapsody', artist: 'Queen' },
            { title: 'Love of My Life (Live)', artist: 'Queen' },
            { title: 'Somebody to Love', artist: 'Queen' },
        ])

        const list = await focusCatalog(
            { kind: 'artist', name: 'Queen' },
            input(),
        )

        expect(list.map((s) => s.title)).toEqual([
            'Bohemian Rhapsody',
            'Somebody to Love',
        ])
    })

    it('uses Deezer when Last.fm has no songs, and only that artist', async () => {
        deezerTracks.mockResolvedValue([
            { title: 'Killer Queen', artist: 'Queen' },
            { title: 'Dancing Queen', artist: 'ABBA' },
        ])

        const list = await focusCatalog(
            { kind: 'artist', name: 'queen' },
            input(),
        )

        expect(artistsOf(list)).toEqual(['Queen'])
    })

    it('leaves blocked artists out of a genre, but plays one asked for by name', async () => {
        const queen = songs('Queen', 2)
        tagTracks.mockResolvedValue([...queen, ...songs('Rush', 2)])
        topTracks.mockResolvedValue(queen)

        const genre = await focusCatalog(
            { kind: 'genre', name: 'rock' },
            input(['queen']),
        )
        const artist = await focusCatalog(
            { kind: 'artist', name: 'Queen' },
            input(['queen']),
        )

        expect(artistsOf(genre)).toEqual(['Rush'])
        expect(artist).toHaveLength(2)
    })

    it('mixes favourites, liked artists and similar ones for the DJ', async () => {
        serverPlaylist.mockResolvedValue(
            songs('Favourite', 5).map(({ title, artist }) => ({
                title,
                author: artist,
            })),
        )
        preferredNames.mockResolvedValue(['Liked'])
        similarArtists.mockResolvedValue([{ name: 'Similar' }])
        topTracks.mockImplementation(async (name: string) => songs(name, 5))

        const list = await focusCatalog({ kind: 'dj' }, input())

        expect(list).toHaveLength(15)
        expect(artistsOf(list.slice(0, 3)).sort()).toEqual([
            'Favourite',
            'Liked',
            'Similar',
        ])
    })

    it('still has a mix for a server with no taste yet', async () => {
        tagTracks.mockResolvedValue(songs('Popular', 20))

        const list = await focusCatalog({ kind: 'dj' }, input())

        expect(list.length).toBeGreaterThan(20)
    })

    it('has a mix even with Last.fm down', async () => {
        const list = await focusCatalog({ kind: 'dj' }, input())

        expect(list.length).toBeGreaterThan(0)
    })

    it('reads a focus once, and again only after an empty answer', async () => {
        const focus: SessionFocus = { kind: 'genre', name: 'rock' }
        tagTracks.mockResolvedValueOnce([]).mockResolvedValue(songs('Rush', 2))

        expect(await focusCatalog(focus, input())).toEqual([])
        await focusCatalog(focus, input())
        await focusCatalog(focus, input())

        expect(tagTracks).toHaveBeenCalledTimes(2)
    })
})
