import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    jest,
} from '@jest/globals'
import {
    getSpotifyArtist,
    getSpotifyArtistTopTracks,
    getSpotifyArtistAlbums,
    searchSpotifyArtists,
    searchSpotifyTracks,
    pickArtistMatch,
} from './artistApi'

// #2346: the artist search was the one Spotify call in this file with no
// deadline, so a stalled request had no upper bound. Both searches now share
// one helper, so both carry the signal.
describe('spotify search deadlines', () => {
    const originalFetch = global.fetch

    afterEach(() => {
        global.fetch = originalFetch
    })

    it.each([
        [
            'searchSpotifyArtists',
            () => searchSpotifyArtists('token', 'Queen'),
            { artists: { items: [] } },
        ],
        [
            'searchSpotifyTracks',
            () => searchSpotifyTracks('token', 'Queen'),
            { tracks: { items: [] } },
        ],
    ])('%s aborts rather than hanging', async (_name, call, body) => {
        const fetchMock = jest.fn(
            async (_url: string, _init?: RequestInit) => ({
                ok: true,
                json: async () => body,
            }),
        )
        global.fetch = fetchMock as unknown as typeof fetch

        await call()

        expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal)
    })
})

describe('searchSpotifyTracks', () => {
    const originalFetch = global.fetch

    afterEach(() => {
        global.fetch = originalFetch
    })

    const trackSearchResponse = (tracks: unknown[]) => ({
        ok: true,
        json: async () => ({ tracks: { items: tracks } }),
    })

    it('puts the requested limit in the request URL, not a hardcoded value', async () => {
        const fetchMock = jest.fn(async (_url: string) =>
            trackSearchResponse([]),
        )
        global.fetch = fetchMock as unknown as typeof fetch

        await searchSpotifyTracks('token', 'Queen', 25)

        const requestedUrl = fetchMock.mock.calls[0]?.[0] as string
        expect(new URL(requestedUrl).searchParams.get('limit')).toBe('25')
    })

    it("clamps a limit above Spotify's own max (50) instead of sending it through", async () => {
        const fetchMock = jest.fn(async (_url: string) =>
            trackSearchResponse([]),
        )
        global.fetch = fetchMock as unknown as typeof fetch

        await searchSpotifyTracks('token', 'Queen', 200)

        const requestedUrl = fetchMock.mock.calls[0]?.[0] as string
        expect(new URL(requestedUrl).searchParams.get('limit')).toBe('50')
    })

    it('maps the track-search response into track refs', async () => {
        global.fetch = jest.fn(async () =>
            trackSearchResponse([
                {
                    name: 'Bohemian Rhapsody',
                    artists: [{ name: 'Queen' }],
                    external_urls: {
                        spotify: 'https://open.spotify.com/track/1',
                    },
                },
                // Missing url — should be dropped, not throw.
                { name: 'No URL Track', artists: [{ name: 'Queen' }] },
            ]),
        ) as unknown as typeof fetch

        const tracks = await searchSpotifyTracks('token', 'Queen', 20)

        expect(tracks).toEqual([
            {
                name: 'Bohemian Rhapsody',
                artist: 'Queen',
                url: 'https://open.spotify.com/track/1',
            },
        ])
    })

    it('keeps the album a track is on', async () => {
        global.fetch = jest.fn(async () =>
            trackSearchResponse([
                {
                    name: 'Bohemian Rhapsody',
                    artists: [{ name: 'Queen' }],
                    external_urls: {
                        spotify: 'https://open.spotify.com/track/1',
                    },
                    album: {
                        name: 'A Night at the Opera',
                        album_type: 'album',
                        artists: [{ name: 'Queen' }],
                        images: [{ url: 'https://i.scdn.co/image/a' }],
                    },
                },
            ]),
        ) as unknown as typeof fetch

        const [track] = await searchSpotifyTracks('token', 'Queen', 1)

        expect(track.album).toEqual({
            name: 'A Night at the Opera',
            type: 'album',
            artist: 'Queen',
            imageUrl: 'https://i.scdn.co/image/a',
        })
    })

    it('keeps the track length and leaves it out when Spotify omits it', async () => {
        global.fetch = jest.fn(async () =>
            trackSearchResponse([
                {
                    name: 'Bohemian Rhapsody',
                    artists: [{ name: 'Queen' }],
                    external_urls: {
                        spotify: 'https://open.spotify.com/track/1',
                    },
                    duration_ms: 354320,
                },
                {
                    name: 'Love of My Life',
                    artists: [{ name: 'Queen' }],
                    external_urls: {
                        spotify: 'https://open.spotify.com/track/2',
                    },
                },
            ]),
        ) as unknown as typeof fetch

        const [timed, untimed] = await searchSpotifyTracks('token', 'Queen', 2)

        expect(timed.durationMs).toBe(354320)
        expect(untimed).not.toHaveProperty('durationMs')
    })

    it('returns an empty array instead of throwing when fetch rejects', async () => {
        global.fetch = jest.fn(async () => {
            throw new Error('network down')
        }) as unknown as typeof fetch

        await expect(
            searchSpotifyTracks('token', 'Queen', 20),
        ).resolves.toEqual([])
    })
})

describe('getSpotifyArtistTopTracks', () => {
    const originalFetch = global.fetch

    afterEach(() => {
        global.fetch = originalFetch
    })

    it('maps the top-tracks response into track refs', async () => {
        global.fetch = jest.fn(async () => ({
            ok: true,
            json: async () => ({
                tracks: [
                    {
                        name: 'Bohemian Rhapsody',
                        artists: [{ name: 'Queen' }],
                        external_urls: {
                            spotify: 'https://open.spotify.com/track/1',
                        },
                    },
                    // Missing url — should be dropped, not throw.
                    { name: 'No URL Track', artists: [{ name: 'Queen' }] },
                ],
            }),
        })) as unknown as typeof fetch

        const tracks = await getSpotifyArtistTopTracks('token', 'artist-1')

        expect(tracks).toEqual([
            {
                name: 'Bohemian Rhapsody',
                artist: 'Queen',
                url: 'https://open.spotify.com/track/1',
            },
        ])
    })

    it('returns an empty array when the request fails', async () => {
        global.fetch = jest.fn(async () => ({
            ok: false,
        })) as unknown as typeof fetch

        await expect(
            getSpotifyArtistTopTracks('token', 'artist-1'),
        ).resolves.toEqual([])
    })

    it('returns an empty array instead of throwing when fetch rejects', async () => {
        global.fetch = jest.fn(async () => {
            throw new Error('network down')
        }) as unknown as typeof fetch

        await expect(
            getSpotifyArtistTopTracks('token', 'artist-1'),
        ).resolves.toEqual([])
    })
})

describe('getSpotifyArtistAlbums', () => {
    const originalFetch = global.fetch

    beforeEach(() => {
        global.fetch = originalFetch
    })

    afterEach(() => {
        global.fetch = originalFetch
    })

    const album = (
        name: string,
        releaseDate: string,
        id = name.toLowerCase().replace(/\s+/g, '-'),
    ) => ({
        id,
        name,
        release_date: releaseDate,
        artists: [{ name: 'Queen' }],
        external_urls: { spotify: `https://open.spotify.com/album/${id}` },
    })

    it('sorts newest release first and dedupes by album name', async () => {
        global.fetch = jest.fn(async () => ({
            ok: true,
            json: async () => ({
                items: [
                    album('A Night at the Opera', '1975-11-21'),
                    album('Jazz', '1978-11-10'),
                    // Reissue sharing a name with an earlier item — dropped.
                    album('Jazz', '2011-01-01', 'jazz-deluxe'),
                ],
                next: null,
            }),
        })) as unknown as typeof fetch

        const albums = await getSpotifyArtistAlbums('token', 'artist-1')

        expect(albums.map((a) => a.name)).toEqual([
            'Jazz',
            'A Night at the Opera',
        ])
    })

    it('follows pagination until next is null', async () => {
        let call = 0
        global.fetch = jest.fn(async () => {
            call += 1
            if (call === 1) {
                return {
                    ok: true,
                    json: async () => ({
                        items: [album('Album One', '2020-01-01')],
                        next: 'https://api.spotify.com/v1/artists/artist-1/albums?offset=50',
                    }),
                }
            }
            return {
                ok: true,
                json: async () => ({
                    items: [album('Album Two', '2021-01-01')],
                    next: null,
                }),
            }
        }) as unknown as typeof fetch

        const albums = await getSpotifyArtistAlbums('token', 'artist-1')

        expect(global.fetch).toHaveBeenCalledTimes(2)
        expect(albums.map((a) => a.name).sort()).toEqual([
            'Album One',
            'Album Two',
        ])
    })

    it('caps results at maxAlbums', async () => {
        global.fetch = jest.fn(async () => ({
            ok: true,
            json: async () => ({
                items: Array.from({ length: 10 }, (_, i) =>
                    album(`Album ${i}`, `202${i}-01-01`),
                ),
                next: null,
            }),
        })) as unknown as typeof fetch

        const albums = await getSpotifyArtistAlbums('token', 'artist-1', 3)

        expect(albums).toHaveLength(3)
    })

    it('returns an empty array instead of throwing when fetch rejects', async () => {
        global.fetch = jest.fn(async () => {
            throw new Error('network down')
        }) as unknown as typeof fetch

        await expect(
            getSpotifyArtistAlbums('token', 'artist-1'),
        ).resolves.toEqual([])
    })
})

// #3124: top tracks and albums were pinned to the US catalog while /play
// follows SPOTIFY_MARKET.
describe('spotify market (#3124)', () => {
    const originalFetch = global.fetch
    const originalMarket = process.env.SPOTIFY_MARKET

    afterEach(() => {
        global.fetch = originalFetch
        if (originalMarket === undefined) delete process.env.SPOTIFY_MARKET
        else process.env.SPOTIFY_MARKET = originalMarket
    })

    function captureUrls(): string[] {
        const urls: string[] = []
        global.fetch = jest.fn(async (url: unknown) => {
            urls.push(String(url))
            return { ok: true, json: async () => ({ tracks: [], items: [] }) }
        }) as unknown as typeof fetch
        return urls
    }

    it('uses SPOTIFY_MARKET for top tracks and albums', async () => {
        process.env.SPOTIFY_MARKET = 'BR'
        const urls = captureUrls()
        await getSpotifyArtistTopTracks('token', 'a1')
        await getSpotifyArtistAlbums('token', 'a1')
        expect(urls[0]).toContain('market=BR')
        expect(urls[1]).toContain('market=BR')
    })

    it('falls back to US for top tracks and omits it for albums', async () => {
        delete process.env.SPOTIFY_MARKET
        const urls = captureUrls()
        await getSpotifyArtistTopTracks('token', 'a1')
        await getSpotifyArtistAlbums('token', 'a1')
        expect(urls[0]).toContain('market=US')
        expect(urls[1]).not.toContain('market=')
    })
})

describe('getSpotifyArtist (#3274)', () => {
    const originalFetch = global.fetch

    afterEach(() => {
        global.fetch = originalFetch
    })

    it('fetches the artist by id', async () => {
        const fetchMock = jest.fn(async (_url: string) => ({
            ok: true,
            json: async () => ({ id: 'abc', name: 'Anavitória', images: [] }),
        }))
        global.fetch = fetchMock as unknown as typeof fetch

        const artist = await getSpotifyArtist('token', 'abc')

        expect(fetchMock.mock.calls[0][0]).toBe(
            'https://api.spotify.com/v1/artists/abc',
        )
        expect(artist).toMatchObject({ id: 'abc', name: 'Anavitória' })
    })

    it('returns null on a failed request', async () => {
        global.fetch = jest.fn(async () => ({
            ok: false,
        })) as unknown as typeof fetch

        await expect(getSpotifyArtist('token', 'abc')).resolves.toBeNull()
    })

    it('returns null when the request rejects', async () => {
        global.fetch = jest.fn(async () => {
            throw new Error('network down')
        }) as unknown as typeof fetch

        await expect(getSpotifyArtist('token', 'abc')).resolves.toBeNull()
    })
})

describe('pickArtistMatch', () => {
    const artist = (name: string, popularity = 50, id = name) => ({
        id,
        name,
        imageUrl: null,
        popularity,
        genres: [],
    })

    it('prefers the exact name over a tribute act listed first', () => {
        const picked = pickArtistMatch('Taylor Swift', [
            artist('Taylor Swift Tribute', 10),
            artist('Taylor', 40),
            artist('Taylor Swift', 95),
        ])
        expect(picked?.name).toBe('Taylor Swift')
    })

    it('takes the most popular of several exact matches (impostor profiles)', () => {
        const picked = pickArtistMatch('Olivia Rodrigo', [
            artist('Olivia Rodrigo', 2, 'fake'),
            artist('Olivia Rodrigo', 90, 'real'),
        ])
        expect(picked?.id).toBe('real')
    })

    it('accepts a truncated or extended spelling', () => {
        expect(
            pickArtistMatch('Frank Ocea', [artist('Frank Ocean', 80)])?.name,
        ).toBe('Frank Ocean')
        expect(
            pickArtistMatch('Daft Punk (Guy-Manuel)', [artist('Daft Punk', 80)])
                ?.name,
        ).toBe('Daft Punk')
    })

    it('ignores accents', () => {
        expect(
            pickArtistMatch('marilia mendonca', [
                artist('Marília Mendonça', 80),
            ])?.name,
        ).toBe('Marília Mendonça')
    })

    it('rejects an unrelated hit', () => {
        expect(pickArtistMatch('The Weeknd', [artist('Weekend', 30)])).toBe(
            null,
        )
        expect(pickArtistMatch('Abc', [artist('Abcdef', 30)])).toBe(null)
    })
})
