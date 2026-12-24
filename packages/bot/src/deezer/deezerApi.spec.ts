jest.mock('@lucky/shared/utils/general/log', () => ({ warnLog: jest.fn() }))

import { warnLog } from '@lucky/shared/utils/general/log'
import {
    findDeezerArtistId,
    getDeezerArtistRadio,
    resetDeezerForTests,
    searchDeezerTracks,
} from './deezerApi'

const fetchMock = jest.fn()
const realFetch = globalThis.fetch

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
    })
}

beforeEach(() => {
    resetDeezerForTests()
    fetchMock.mockReset()
    jest.mocked(warnLog).mockClear()
    globalThis.fetch = fetchMock as unknown as typeof fetch
    delete process.env.DEEZER_DISABLED
})

afterAll(() => {
    globalThis.fetch = realFetch
})

describe('findDeezerArtistId', () => {
    it('takes only an exact name match, folding case, not accents', async () => {
        fetchMock.mockResolvedValueOnce(
            json({
                data: [
                    { id: 1, name: 'Tetê' },
                    { id: 2, name: 'TETO' },
                ],
            }),
        )
        expect(await findDeezerArtistId('Teto')).toBe(2)
    })

    it('matches composed and decomposed spellings of the same name', async () => {
        fetchMock.mockResolvedValueOnce(
            json({ data: [{ id: 3, name: 'Matue\u0302' }] }),
        )
        expect(await findDeezerArtistId('Matuê')).toBe(3)
    })

    it('remembers the answer, including "no such artist"', async () => {
        fetchMock.mockResolvedValueOnce(json({ data: [{ id: 9, name: 'X' }] }))
        expect(await findDeezerArtistId('Nobody')).toBeNull()
        expect(await findDeezerArtistId('nobody')).toBeNull()
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })
})

describe('getDeezerArtistRadio', () => {
    it('maps the radio to artist, title and duration', async () => {
        fetchMock
            .mockResolvedValueOnce(json({ data: [{ id: 7, name: 'Matuê' }] }))
            .mockResolvedValueOnce(
                json({
                    data: [
                        {
                            title: '333',
                            duration: 200,
                            artist: { name: 'Matuê' },
                        },
                        { title: 'no artist' },
                    ],
                }),
            )
        expect(await getDeezerArtistRadio('Matuê')).toEqual([
            { artist: 'Matuê', title: '333', durationSec: 200 },
        ])
        expect(String(fetchMock.mock.calls[1][0])).toContain(
            '/artist/7/radio?limit=50',
        )
    })

    it('keeps an empty radio and serves any limit from one answer', async () => {
        fetchMock
            .mockResolvedValueOnce(json({ data: [{ id: 5, name: 'Quiet' }] }))
            .mockResolvedValueOnce(json({ data: [] }))
        expect(await getDeezerArtistRadio('Quiet')).toEqual([])
        expect(await getDeezerArtistRadio('Quiet', 50)).toEqual([])
        expect(await getDeezerArtistRadio('Quiet', -3)).toEqual([])
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('takes "no data" as an empty radio: kept, and not a warning', async () => {
        fetchMock
            .mockResolvedValueOnce(json({ data: [{ id: 7, name: 'Small' }] }))
            .mockResolvedValueOnce(
                json({ error: { code: 800, type: 'DataException' } }),
            )
        expect(await getDeezerArtistRadio('Small')).toEqual([])
        expect(await getDeezerArtistRadio('Small')).toEqual([])
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(warnLog).not.toHaveBeenCalled()
    })

    it('pauses every call after a quota error', async () => {
        fetchMock.mockResolvedValueOnce(
            json({ error: { code: 4, type: 'Exception', message: 'Quota' } }),
        )
        expect(await getDeezerArtistRadio('A')).toEqual([])
        expect(await getDeezerArtistRadio('B')).toEqual([])
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('answers empty on a network failure or when disabled', async () => {
        fetchMock.mockRejectedValueOnce(new Error('down'))
        expect(await getDeezerArtistRadio('A')).toEqual([])
        process.env.DEEZER_DISABLED = 'true'
        expect(await getDeezerArtistRadio('C')).toEqual([])
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })
})

describe('searchDeezerTracks', () => {
    it('maps matches to title and artist, skipping incomplete ones', async () => {
        fetchMock.mockResolvedValueOnce(
            json({
                data: [
                    { title: 'Vampira', artist: { name: 'Matuê' } },
                    { title: 'No artist' },
                    { title: 'Kenny G', artist: { name: 'Matuê' } },
                ],
            }),
        )

        await expect(searchDeezerTracks(' vampira ', 5)).resolves.toEqual([
            { title: 'Vampira', artist: 'Matuê' },
            { title: 'Kenny G', artist: 'Matuê' },
        ])
        expect(String(fetchMock.mock.calls[0][0])).toBe(
            'https://api.deezer.com/search/track?q=vampira&limit=5',
        )
    })

    it('answers empty without a request for blank text or an aborted caller', async () => {
        const aborted = new AbortController()
        aborted.abort()

        await expect(searchDeezerTracks('   ')).resolves.toEqual([])
        await expect(
            searchDeezerTracks('song', 10, aborted.signal),
        ).resolves.toEqual([])
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('answers empty on an error body or a network failure', async () => {
        fetchMock.mockResolvedValueOnce(json({ error: { code: 4 } }))
        await expect(searchDeezerTracks('song')).resolves.toEqual([])

        resetDeezerForTests()
        fetchMock.mockRejectedValueOnce(new Error('offline'))
        await expect(searchDeezerTracks('song')).resolves.toEqual([])
    })
})
