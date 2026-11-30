const groupByMock = jest.fn()
const findManyMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    getPrismaClient: () => ({
        trackHistory: { groupBy: groupByMock },
        userArtistPreference: { findMany: findManyMock },
    }),
}))

import {
    __resetTasteSuggestionCacheForTests,
    getMemberTaste,
    getServerTaste,
    invalidateTasteSuggestions,
    mergeAuthorCounts,
    suggestTasteArtists,
} from './tasteProfile'

const row = (author: string, count: number) => ({
    author,
    _count: { _all: count },
})

describe('mergeAuthorCounts', () => {
    it('folds Topic channels and features into one artist, best first', () => {
        expect(
            mergeAuthorCounts(
                [
                    row('Beyoncé - Topic', 2),
                    row('SZA', 4),
                    row('Beyoncé feat. JAY-Z', 3),
                    row('!!!', 9),
                ],
                10,
            ),
        ).toEqual([
            { name: 'Beyoncé', count: 5 },
            { name: 'SZA', count: 4 },
        ])
    })

    it('caps the list', () => {
        expect(
            mergeAuthorCounts([row('A1', 3), row('B2', 2), row('C3', 1)], 2),
        ).toHaveLength(2)
    })
})

describe('getMemberTaste', () => {
    beforeEach(() => jest.clearAllMocks())

    it('reads preferences and only human, unskipped requests in this server', async () => {
        findManyMock.mockResolvedValue([
            { artistName: 'Frank Ocean', preference: 'prefer' },
            { artistName: 'miseryswin', preference: 'block' },
        ])
        groupByMock.mockResolvedValue([row('Djavan', 3)])

        const taste = await getMemberTaste('g1', 'u1')

        expect(taste).toEqual({
            preferred: ['Frank Ocean'],
            blocked: ['miseryswin'],
            topRequested: [{ name: 'Djavan', count: 3 }],
        })
        expect(groupByMock.mock.calls[0][0].where).toEqual(
            expect.objectContaining({
                guildId: 'g1',
                playedBy: 'u1',
                isAutoplay: false,
                skipped: false,
            }),
        )
    })

    it('returns an empty profile when the database fails', async () => {
        findManyMock.mockRejectedValue(new Error('db'))
        groupByMock.mockResolvedValue([])

        expect(await getMemberTaste('g1', 'u1')).toEqual({
            preferred: [],
            blocked: [],
            topRequested: [],
        })
    })
})

describe('getServerTaste', () => {
    beforeEach(() => jest.clearAllMocks())

    it('returns top artists and requesters', async () => {
        groupByMock
            .mockResolvedValueOnce([row('Tim Maia', 5)])
            .mockResolvedValueOnce([
                { playedBy: 'u1', _count: { _all: 9 } },
                { playedBy: null, _count: { _all: 1 } },
            ])

        expect(await getServerTaste('g1')).toEqual({
            topArtists: [{ name: 'Tim Maia', count: 5 }],
            topRequesters: ['u1'],
        })
    })

    it('returns empty lists when the database fails', async () => {
        groupByMock.mockRejectedValue(new Error('db'))

        expect(await getServerTaste('g1')).toEqual({
            topArtists: [],
            topRequesters: [],
        })
    })
})

describe('suggestTasteArtists', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        __resetTasteSuggestionCacheForTests()
        findManyMock.mockResolvedValue([
            { artistName: 'Frank Ocean', preference: 'prefer' },
            { artistName: 'Sade', preference: 'block' },
        ])
        groupByMock
            .mockResolvedValueOnce([row('SZA', 4), row('Frank Ocean', 2)])
            .mockResolvedValueOnce([row('Djavan', 9), row('SZA', 1)])
    })

    it('offers your and the server requests, minus artists already saved', async () => {
        const answer = await suggestTasteArtists('g1', 'u1', 'add', '')
        expect(answer.map((c) => c.name)).toEqual(['SZA', 'Djavan'])
    })

    it('puts names that start with the text before names that contain it', async () => {
        groupByMock.mockReset()
        groupByMock
            .mockResolvedValueOnce([row('Djavan', 4), row('Javier', 3)])
            .mockResolvedValueOnce([])
        const answer = await suggestTasteArtists('g1', 'u1', 'add', 'jav')
        expect(answer.map((c) => c.value)).toEqual(['Javier', 'Djavan'])
    })

    it('offers saved artists for remove, and caches until a change', async () => {
        const first = await suggestTasteArtists('g1', 'u1', 'remove', '')
        expect(first.map((c) => c.name)).toEqual(['Frank Ocean', 'Sade'])

        await suggestTasteArtists('g1', 'u1', 'remove', 'f')
        expect(findManyMock).toHaveBeenCalledTimes(1)

        invalidateTasteSuggestions('g1', 'u1')
        await suggestTasteArtists('g1', 'u1', 'remove', '')
        expect(findManyMock).toHaveBeenCalledTimes(2)
    })

    it('answers with nothing when the lookup fails', async () => {
        findManyMock.mockRejectedValue(new Error('db'))
        expect(await suggestTasteArtists('g1', 'u1', 'add', 'x')).toEqual([])
    })
})
