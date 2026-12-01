jest.mock('@lucky/shared/utils', () => ({ warnLog: jest.fn() }))

import {
    cleanTrackQuery,
    unescapeMarkdown,
    pickSongDnaLink,
    readSongDna,
    resetSongDnaCache,
} from './geniusSongDna'

const FAKE_TOKEN = 'fake'

const json = (status: number, body: unknown) =>
    ({ status, ok: status < 400, json: async () => body }) as Response

const searchHit = (title: string, artist: string, id = 7) => ({
    response: {
        hits: [{ result: { id, title, primary_artist: { name: artist } } }],
    },
})

const songWith = (relationships: unknown[]) => ({
    response: { song: { song_relationships: relationships } },
})

const flush = () => new Promise((resolve) => setImmediate(resolve))

describe('cleanTrackQuery', () => {
    it('splits "Artist - Title" and drops video noise and features', () => {
        expect(
            cleanTrackQuery(
                'Kanye West - Gold Digger ft. Jamie Foxx (Official Video)',
                'KanyeWestVEVO',
            ),
        ).toEqual({ title: 'Gold Digger', artist: 'Kanye West' })
    })

    it('strips the YouTube "- Topic" channel suffix', () => {
        expect(cleanTrackQuery('Run This Town', 'JAY-Z - Topic')).toEqual({
            title: 'Run This Town',
            artist: 'JAY-Z',
        })
    })

    it('drops a featuring group but keeps the remix tag', () => {
        expect(
            cleanTrackQuery('Song (feat. X) (Remix)', 'Artist-Topic'),
        ).toEqual({ title: 'Song (Remix)', artist: 'Artist' })
    })

    it('keeps "(Feature)" and cuts a trailing "feat X" without a dot', () => {
        expect(cleanTrackQuery('Song (Feature)', 'A').title).toBe(
            'Song (Feature)',
        )
        expect(cleanTrackQuery('Song feat X', 'A').title).toBe('Song')
    })

    it('cuts at the right place after characters that grow when lowercased', () => {
        expect(cleanTrackQuery('İİİ Song (feat. X)', 'A').title).toBe(
            'İİİ Song',
        )
    })

    it('keeps a dash that is part of the title when the author differs', () => {
        expect(cleanTrackQuery('Lose Yourself - Single', 'Eminem')).toEqual({
            title: 'Lose Yourself - Single',
            artist: 'Eminem',
        })
    })
})

describe('unescapeMarkdown', () => {
    it('undoes the escaping discord-player adds to titles', () => {
        expect(unescapeMarkdown('Hit \\*Em\\* Up \\_v2\\_')).toBe(
            'Hit *Em* Up _v2_',
        )
    })
})

describe('pickSongDnaLink', () => {
    it('prefers a sample over a cover and ignores "sampled in"', () => {
        const link = pickSongDnaLink([
            {
                relationship_type: 'sampled_in',
                songs: [{ title: 'Amateur', url: 'https://genius.com/a' }],
            },
            {
                relationship_type: 'cover_of',
                songs: [{ title: 'Orig', url: 'https://genius.com/o' }],
            },
            {
                relationship_type: 'samples',
                songs: [
                    {
                        title: 'Double Dutch Bus',
                        url: 'https://genius.com/d',
                        primary_artist: { name: 'Frankie Smith' },
                    },
                ],
            },
        ])
        expect(link).toEqual({
            kind: 'samples',
            title: 'Double Dutch Bus',
            artist: 'Frankie Smith',
            url: 'https://genius.com/d',
        })
    })

    it('returns null when only the reverse direction exists', () => {
        expect(
            pickSongDnaLink([
                {
                    relationship_type: 'covered_by',
                    songs: [{ title: 'X', url: 'https://genius.com/x' }],
                },
            ]),
        ).toBeNull()
    })
})

describe('readSongDna', () => {
    const fetchMock = jest.fn()

    beforeEach(() => {
        resetSongDnaCache()
        fetchMock.mockReset()
        global.fetch = fetchMock as unknown as typeof fetch
        process.env.GENIUS_ACCESS_TOKEN = FAKE_TOKEN
    })

    afterAll(() => {
        delete process.env.GENIUS_ACCESS_TOKEN
    })

    it('answers "no link" without a token and never calls Genius', () => {
        delete process.env.GENIUS_ACCESS_TOKEN
        expect(readSongDna('Creep', 'Radiohead')).toEqual({
            state: 'ready',
            link: null,
        })
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('looks up in the background, reports the link, then serves it from cache', async () => {
        fetchMock
            .mockResolvedValueOnce(json(200, searchHit('Creep', 'Radiohead')))
            .mockResolvedValueOnce(
                json(
                    200,
                    songWith([
                        {
                            relationship_type: 'interpolates',
                            songs: [
                                {
                                    title: 'The Air That I Breathe',
                                    url: 'https://genius.com/air',
                                    primary_artist: { name: 'Albert Hammond' },
                                },
                            ],
                        },
                    ]),
                ),
            )
        const onReady = jest.fn()

        expect(readSongDna('Radiohead - Creep', 'Radiohead', onReady)).toEqual({
            state: 'pending',
        })
        await flush()
        await flush()

        expect(onReady).toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'interpolates' }),
        )
        const headers = fetchMock.mock.calls[0][1].headers as Record<
            string,
            string
        >
        expect(headers.Authorization.endsWith(` ${FAKE_TOKEN}`)).toBe(true)
        expect(readSongDna('Radiohead - Creep', 'Radiohead')).toEqual({
            state: 'ready',
            link: expect.objectContaining({ title: 'The Air That I Breathe' }),
        })
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('does not take a search hit by another artist', async () => {
        fetchMock.mockResolvedValueOnce(json(200, searchHit('Creep', 'TLC')))
        const onReady = jest.fn()

        readSongDna('Creep', 'Radiohead', onReady)
        await flush()
        await flush()

        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(onReady).not.toHaveBeenCalled()
        expect(readSongDna('Creep', 'Radiohead')).toEqual({
            state: 'ready',
            link: null,
        })
    })

    it('pauses every lookup after Genius refuses the token', async () => {
        fetchMock.mockResolvedValueOnce(json(401, {}))

        readSongDna('Song A', 'Artist')
        await flush()
        await flush()

        expect(readSongDna('Song B', 'Artist')).toEqual({
            state: 'ready',
            link: null,
        })
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    const okLookup = (title: string, artist: string) => {
        fetchMock
            .mockResolvedValueOnce(json(200, searchHit(title, artist)))
            .mockResolvedValueOnce(
                json(
                    200,
                    songWith([
                        {
                            relationship_type: 'samples',
                            songs: [
                                { title: 'Orig', url: 'https://genius.com/o' },
                            ],
                        },
                    ]),
                ),
            )
    }

    it('takes a hit by one of the credited artists only', async () => {
        okLookup('Run This Town', 'JAY-Z')
        const onReady = jest.fn()

        readSongDna('Run This Town', 'JAY-Z, Rihanna & Kanye West', onReady)
        await flush()
        await flush()

        expect(onReady).toHaveBeenCalledTimes(1)
    })

    it('does not take "Artist" for a song by "Artist B"', async () => {
        fetchMock.mockResolvedValueOnce(json(200, searchHit('Song', 'Artist')))
        const onReady = jest.fn()

        readSongDna('Song', 'Artist B', onReady)
        await flush()
        await flush()

        expect(onReady).not.toHaveBeenCalled()
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('needs an exact title when there is no artist', async () => {
        fetchMock.mockResolvedValueOnce(
            json(200, searchHit('Love Me Do', 'The Beatles')),
        )
        const onReady = jest.fn()

        readSongDna('Love', '', onReady)
        await flush()
        await flush()

        expect(fetchMock).toHaveBeenCalledTimes(1)

        expect(onReady).not.toHaveBeenCalled()
    })

    it('redraws every panel waiting on the same lookup', async () => {
        okLookup('Creep', 'Radiohead')
        const first = jest.fn()
        const second = jest.fn()

        readSongDna('Creep', 'Radiohead', first)
        readSongDna('Creep', 'Radiohead', second)
        await flush()
        await flush()

        expect(first).toHaveBeenCalledTimes(1)
        expect(second).toHaveBeenCalledTimes(1)
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('pauses lookups after a rate limit', async () => {
        fetchMock.mockResolvedValueOnce(json(429, {}))

        readSongDna('Song A', 'Artist')
        await flush()
        await flush()

        expect(readSongDna('Song B', 'Artist')).toEqual({
            state: 'ready',
            link: null,
        })
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('does not cache an outage as "no match"', async () => {
        fetchMock.mockResolvedValueOnce(json(500, {}))

        readSongDna('Creep', 'Radiohead')
        await flush()
        await flush()

        okLookup('Creep', 'Radiohead')
        expect(readSongDna('Creep', 'Radiohead')).toEqual({ state: 'pending' })
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })
})
