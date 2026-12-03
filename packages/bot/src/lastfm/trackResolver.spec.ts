jest.mock('@lucky/shared/services', () => ({
    lastFmLinkService: { getSessionKey: jest.fn() },
}))

jest.mock('./lastFmApi', () => {
    const actual = jest.requireActual('./lastFmApi')
    return {
        ...actual,
        getTrackMetadata: jest.fn(),
        searchTrack: jest.fn(),
    }
})

import type { Track } from 'discord-player'
import {
    buildCandidates,
    resolveLastFmTrack,
    searchHitMatches,
    __resetResolvedTrackCacheForTests,
} from './trackResolver'
import { getTrackMetadata, searchTrack } from './lastFmApi'

const getTrackMetadataMock = getTrackMetadata as jest.MockedFunction<
    typeof getTrackMetadata
>
const searchTrackMock = searchTrack as jest.MockedFunction<typeof searchTrack>

function makeTrack(overrides: Partial<Track> & { raw?: unknown }): Track {
    return {
        author: '',
        title: '',
        url: `https://example.test/${Math.random()}`,
        playlist: null,
        source: 'youtube',
        raw: {},
        ...overrides,
    } as unknown as Track
}

function catalog(
    artist: string,
    title: string,
    album = '',
): NonNullable<Awaited<ReturnType<typeof getTrackMetadata>>> {
    return {
        artist,
        title,
        album,
        albumArtist: album ? artist : '',
        mbid: 'mb-1',
        duration: 200,
    }
}

describe('trackResolver', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        __resetResolvedTrackCacheForTests()
        getTrackMetadataMock.mockResolvedValue(null)
        searchTrackMock.mockResolvedValue([])
    })

    describe('buildCandidates', () => {
        it('puts the artist from an upload title first, primary artist only', () => {
            const track = makeTrack({
                author: 'MiloJVEVO',
                title: 'Milo J, Silvio Rodríguez - Luciérnagas (Official Video)',
            })
            expect(buildCandidates(track)).toEqual([
                { artist: 'Milo J', title: 'Luciérnagas' },
                {
                    artist: 'MiloJ',
                    title: 'Milo J, Silvio Rodríguez - Luciérnagas',
                },
            ])
        })

        it('drops feat. and video tags from the song', () => {
            const track = makeTrack({
                author: 'Cardi B',
                title: 'Cardi B - WAP feat. Megan Thee Stallion [Official Music Video]',
            })
            expect(buildCandidates(track)[0]).toEqual({
                artist: 'Cardi B',
                title: 'WAP',
            })
        })

        it('trusts the author first for Spotify tracks', () => {
            const track = makeTrack({
                source: 'spotify' as Track['source'],
                author: 'Tom Waits, Kathleen Brennan',
                title: "Ho'oponopono",
            })
            expect(buildCandidates(track)).toEqual([
                { artist: 'Tom Waits', title: "Ho'oponopono" },
            ])
        })

        it('reads a Spotify release suffix as part of the song, not the artist', () => {
            const track = makeTrack({
                source: 'spotify' as Track['source'],
                author: 'Placebo',
                title: 'This October - 2001 Remastered',
            })
            expect(buildCandidates(track)[0]).toEqual({
                artist: 'Placebo',
                title: 'This October',
            })
        })

        it('keeps names with their own comma or slash whole', () => {
            for (const author of [
                'Tyler, The Creator',
                'AC/DC',
                'X Ambassadors',
            ]) {
                expect(
                    buildCandidates(makeTrack({ author, title: 'Song' }))[0]
                        .artist,
                ).toBe(author)
            }
        })

        it('does not cut real names that look like credits', () => {
            expect(
                buildCandidates(
                    makeTrack({
                        author: 'Simon & Garfunkel',
                        title: 'The Boxer',
                    }),
                )[0].artist,
            ).toBe('Simon & Garfunkel')
            expect(
                buildCandidates(
                    makeTrack({ author: 'FT Island', title: 'Severely' }),
                )[0].artist,
            ).toBe('FT Island')
        })

        it('ignores a Spotify title hyphen that names no credited artist', () => {
            const track = makeTrack({
                source: 'spotify' as Track['source'],
                author: 'Kendrick Lamar',
                title: 'Sing About Me - Dying Of Thirst',
            })
            expect(buildCandidates(track)).toEqual([
                {
                    artist: 'Kendrick Lamar',
                    title: 'Sing About Me - Dying Of Thirst',
                },
            ])
        })
    })

    describe('searchHitMatches', () => {
        const track = makeTrack({
            author: 'Some Channel',
            title: 'Men I Trust - Show Me How (Live)',
        })

        it('accepts a hit whose artist and title are both in the upload', () => {
            expect(
                searchHitMatches(
                    { artist: 'Men I Trust', title: 'Show Me How' },
                    track,
                ),
            ).toBe(true)
        })

        it('rejects a cover by another artist', () => {
            expect(
                searchHitMatches(
                    { artist: 'Cover Band', title: 'Show Me How' },
                    track,
                ),
            ).toBe(false)
        })

        it('accepts the lead artist of an "&" collab', () => {
            expect(
                searchHitMatches(
                    { artist: 'Kendrick Lamar', title: 'luther' },
                    makeTrack({
                        author: 'Kendrick Lamar & SZA',
                        title: 'luther',
                    }),
                ),
            ).toBe(true)
        })

        it('rejects the second half of a duo', () => {
            expect(
                searchHitMatches(
                    { artist: 'Mateus', title: 'Os Anjos Cantam' },
                    makeTrack({
                        author: 'Jorge & Mateus',
                        title: 'Os Anjos Cantam',
                    }),
                ),
            ).toBe(false)
        })

        it('rejects a shorter namesake inside the credited artist', () => {
            expect(
                searchHitMatches(
                    { artist: 'Ángel', title: 'Amor' },
                    makeTrack({ author: 'Luis Ángel', title: 'Amor' }),
                ),
            ).toBe(false)
        })
    })

    describe('resolveLastFmTrack', () => {
        it('sends the catalog names and album when getInfo matches', async () => {
            getTrackMetadataMock.mockImplementation(async (artist, title) =>
                artist === 'Milo J' && title === 'Luciérnagas'
                    ? catalog('Milo J', 'Luciérnagas', '166')
                    : null,
            )
            const resolved = await resolveLastFmTrack(
                makeTrack({
                    author: 'MiloJVEVO',
                    title: 'Milo J, Silvio Rodríguez - Luciérnagas (Official Video)',
                }),
            )
            expect(resolved).toEqual({
                artist: 'Milo J',
                title: 'Luciérnagas',
                album: '166',
                albumArtist: 'Milo J',
                mbid: 'mb-1',
                matched: true,
            })
            expect(searchTrackMock).not.toHaveBeenCalled()
        })

        it('falls back to the second candidate', async () => {
            getTrackMetadataMock.mockImplementation(async (artist) =>
                artist === 'Placebo' ? catalog('Placebo', 'Song') : null,
            )
            const resolved = await resolveLastFmTrack(
                makeTrack({ author: 'Placebo', title: 'Weird - Song' }),
            )
            expect(resolved?.artist).toBe('Placebo')
            expect(resolved?.matched).toBe(true)
            expect(getTrackMetadataMock).toHaveBeenCalledTimes(2)
        })

        it('uses track.search when getInfo finds nothing, only for a real match', async () => {
            searchTrackMock.mockResolvedValue([
                { artist: 'Cover Band', title: 'Leonora' },
                { artist: 'SUGARCANE', title: 'Leonora' },
            ])
            const resolved = await resolveLastFmTrack(
                makeTrack({
                    author: 'sugarcane',
                    title: 'SUGARCANE - Leonora (Official Lyric Video)',
                }),
            )
            expect(resolved).toMatchObject({
                artist: 'SUGARCANE',
                title: 'Leonora',
                matched: true,
            })
        })

        it('takes the album from the Spotify payload when Last.fm has none', async () => {
            getTrackMetadataMock.mockResolvedValue(
                catalog('Tom Waits', "Ho'oponopono"),
            )
            const resolved = await resolveLastFmTrack(
                makeTrack({
                    source: 'spotify' as Track['source'],
                    author: 'Tom Waits',
                    title: "Ho'oponopono",
                    raw: { album: { name: 'Orphans' } },
                }),
            )
            expect(resolved).toMatchObject({
                album: 'Orphans',
                albumArtist: 'Tom Waits',
            })
        })

        it('sends cleaned names when nothing matches', async () => {
            const resolved = await resolveLastFmTrack(
                makeTrack({
                    author: 'Yot Club - Topic',
                    title: 'Yot Club - YKWIM? (Official Visualizer)',
                }),
            )
            expect(resolved).toMatchObject({
                artist: 'Yot Club',
                matched: false,
                album: '',
            })
            expect(resolved?.title).not.toMatch(/Official/i)
        })

        it('caches a match for the scrobble after now playing', async () => {
            getTrackMetadataMock.mockResolvedValue(catalog('A', 'Song'))
            const track = makeTrack({ author: 'A', title: 'A - Song' })
            await resolveLastFmTrack(track)
            await resolveLastFmTrack(track)
            expect(getTrackMetadataMock).toHaveBeenCalledTimes(1)
        })

        it('does not cache a miss, so the scrobble tries again', async () => {
            const track = makeTrack({ author: 'A', title: 'A - Song' })
            await resolveLastFmTrack(track)
            const calls = getTrackMetadataMock.mock.calls.length
            await resolveLastFmTrack(track)
            expect(getTrackMetadataMock.mock.calls.length).toBe(calls * 2)
        })

        it('shares one resolution between concurrent calls', async () => {
            getTrackMetadataMock.mockResolvedValue(catalog('A', 'Song'))
            const track = makeTrack({ author: 'A', title: 'A - Song' })
            await Promise.all([
                resolveLastFmTrack(track),
                resolveLastFmTrack(track),
            ])
            expect(getTrackMetadataMock).toHaveBeenCalledTimes(1)
        })

        it('looks up a duo by its whole name, never one half', async () => {
            await resolveLastFmTrack(
                makeTrack({
                    author: 'Jorge & Mateus',
                    title: 'Os Anjos Cantam',
                }),
            )
            expect(getTrackMetadataMock.mock.calls.map((c) => c[0])).toEqual([
                'Jorge & Mateus',
            ])
            expect(searchTrackMock).toHaveBeenCalledWith(
                'Jorge & Mateus Os Anjos Cantam',
            )
        })

        it('prefers the whole duo over a lead-artist search hit', async () => {
            searchTrackMock.mockResolvedValue([
                { artist: 'Jorge', title: 'Os Anjos Cantam' },
                { artist: 'Jorge & Mateus', title: 'Os Anjos Cantam' },
            ])
            const resolved = await resolveLastFmTrack(
                makeTrack({
                    author: 'Jorge & Mateus',
                    title: 'Os Anjos Cantam',
                }),
            )
            expect(resolved?.artist).toBe('Jorge & Mateus')
        })

        it('keeps a duo whole when it comes from a search hit', async () => {
            searchTrackMock.mockResolvedValue([
                { artist: 'Jorge & Mateus', title: 'Os Anjos Cantam' },
            ])
            const resolved = await resolveLastFmTrack(
                makeTrack({
                    author: 'Som Livre',
                    title: 'Jorge & Mateus - Os Anjos Cantam (Ao Vivo)',
                }),
            )
            expect(resolved?.artist).toBe('Jorge & Mateus')
            expect(getTrackMetadataMock).toHaveBeenLastCalledWith(
                'Jorge & Mateus',
                'Os Anjos Cantam',
                { exactArtist: true },
            )
        })
    })
})
