import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals'

jest.mock('../general/log', () => ({ warnLog: jest.fn() }))

import {
    findDeezerArtist,
    findDeezerArtistPicture,
    getDeezerRelatedArtists,
    resetDeezerCatalogForTests,
    searchDeezerCatalogTracks,
} from './deezerCatalog'

const fetchMock = jest.fn<typeof fetch>()
const realFetch = globalThis.fetch

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
    })
}

beforeEach(() => {
    resetDeezerCatalogForTests()
    fetchMock.mockReset()
    globalThis.fetch = fetchMock as unknown as typeof fetch
    delete process.env.DEEZER_DISABLED
})

afterAll(() => {
    globalThis.fetch = realFetch
})

describe('searchDeezerCatalogTracks', () => {
    it('maps title, artist, album, length and cover', async () => {
        fetchMock.mockResolvedValueOnce(
            json({
                data: [
                    {
                        title: 'Vampira',
                        duration: 180,
                        artist: { name: 'Matuê' },
                        album: {
                            title: '333',
                            cover_medium: 'https://c/1',
                            cover_big: 'https://c/2',
                        },
                    },
                    { title: 'No artist' },
                    { title: 'Bare', artist: { name: 'Teto' }, duration: 0 },
                ],
            }),
        )

        await expect(
            searchDeezerCatalogTracks(' vampira ', 5),
        ).resolves.toEqual([
            {
                title: 'Vampira',
                artist: 'Matuê',
                album: '333',
                durationMs: 180_000,
                imageUrl: 'https://c/1',
                coverUrl: 'https://c/2',
            },
            {
                title: 'Bare',
                artist: 'Teto',
                album: null,
                durationMs: null,
                imageUrl: null,
                coverUrl: null,
            },
        ])
        expect(String(fetchMock.mock.calls[0][0])).toBe(
            'https://api.deezer.com/search/track?q=vampira&limit=5',
        )
    })

    it('asks nothing for blank text, an aborted caller or when disabled', async () => {
        const aborted = new AbortController()
        aborted.abort()
        await expect(searchDeezerCatalogTracks('  ')).resolves.toEqual([])
        await expect(
            searchDeezerCatalogTracks('song', 5, aborted.signal),
        ).resolves.toEqual([])
        process.env.DEEZER_DISABLED = 'true'
        await expect(searchDeezerCatalogTracks('song')).resolves.toEqual([])
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('pauses every call after a quota answer', async () => {
        fetchMock.mockResolvedValueOnce(json({ error: { code: 4 } }))
        await expect(searchDeezerCatalogTracks('song')).resolves.toEqual([])
        await expect(searchDeezerCatalogTracks('song')).resolves.toEqual([])
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('answers empty on an HTTP error or a network failure', async () => {
        fetchMock.mockResolvedValueOnce(json({}, 503))
        await expect(searchDeezerCatalogTracks('song')).resolves.toEqual([])
        fetchMock.mockRejectedValueOnce(new Error('offline'))
        await expect(searchDeezerCatalogTracks('song')).resolves.toEqual([])
    })
})

describe('findDeezerArtistPicture', () => {
    it('takes only an exact name match', async () => {
        fetchMock.mockResolvedValueOnce(
            json({
                data: [
                    { name: 'Tetê', picture_medium: 'https://p/tete' },
                    { name: 'TETO', picture_medium: 'https://p/teto' },
                ],
            }),
        )
        await expect(findDeezerArtistPicture('Teto')).resolves.toBe(
            'https://p/teto',
        )
    })

    it("ignores Deezer's placeholder for an artist with no picture", async () => {
        fetchMock.mockResolvedValueOnce(
            json({
                data: [
                    {
                        name: 'Teto',
                        picture_medium:
                            'https://e-cdns-images.dzcdn.net/images/artist//250x250-000000-80-0-0.jpg',
                    },
                ],
            }),
        )
        await expect(findDeezerArtistPicture('Teto')).resolves.toBeNull()
    })

    it('answers null for no match or a name with no letters', async () => {
        fetchMock.mockResolvedValueOnce(json({ data: [] }))
        await expect(findDeezerArtistPicture('Nobody')).resolves.toBeNull()
        await expect(findDeezerArtistPicture('!!!')).resolves.toBeNull()
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })
})

describe('Deezer artists', () => {
    it('finds the exact name and maps its related list', async () => {
        fetchMock.mockResolvedValueOnce(
            json({
                data: [
                    { id: 9, name: 'Radioheadz', nb_fan: 3 },
                    {
                        id: 399,
                        name: 'Radiohead',
                        nb_fan: 4_000_000,
                        picture_medium: 'https://p/r',
                    },
                ],
            }),
        )
        await expect(findDeezerArtist('radiohead')).resolves.toEqual({
            id: '399',
            name: 'Radiohead',
            imageUrl: 'https://p/r',
            fans: 4_000_000,
        })

        fetchMock.mockResolvedValueOnce(
            json({
                data: [
                    {
                        id: 1,
                        name: 'Thom Yorke',
                        picture_medium: 'https://e/images/artist//250x250.jpg',
                    },
                    { name: 'No id' },
                ],
            }),
        )
        await expect(getDeezerRelatedArtists('399', 40)).resolves.toEqual([
            { id: '1', name: 'Thom Yorke', imageUrl: null, fans: 0 },
        ])
        expect(String(fetchMock.mock.calls[1]?.[0])).toContain(
            '/artist/399/related?limit=25',
        )
    })

    it('refuses an id that is not a Deezer number', async () => {
        await expect(getDeezerRelatedArtists('../x')).resolves.toEqual([])
        expect(fetchMock).not.toHaveBeenCalled()
    })
})
