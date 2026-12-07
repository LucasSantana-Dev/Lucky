import { describe, expect, it, jest, beforeEach } from '@jest/globals'

type AsyncMock = jest.MockedFunction<(...args: any[]) => Promise<any>>
const mockAggregate = jest.fn() as AsyncMock
const mockCount = jest.fn() as AsyncMock
const mockGroupBy = jest.fn() as AsyncMock
const mockFindMany = jest.fn() as AsyncMock

jest.mock('../utils/database/prismaClient', () => ({
    getPrismaClient: () => ({
        trackHistory: {
            aggregate: mockAggregate,
            count: mockCount,
            groupBy: mockGroupBy,
            findMany: mockFindMany,
        },
    }),
}))

import {
    getMemberCardTracks,
    getMemberRecap,
    getRecapCardTracks,
    getWeeklyRecap,
    type RecapIdentity,
} from './weeklyRecap'

const GUILD = 'guild-1'
const FROM = new Date('2026-10-04T18:00:00Z')
const TO = new Date('2026-10-11T18:00:00Z')

describe('getWeeklyRecap (#2678)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('aggregates the window into a versioned payload', async () => {
        mockAggregate.mockResolvedValue({
            _count: { _all: 12 },
            _sum: { playDuration: 2400 },
        })
        mockCount.mockResolvedValueOnce(3).mockResolvedValueOnce(7)
        mockGroupBy
            .mockResolvedValueOnce([
                { title: 'Song A', author: 'Artist A', _count: { _all: 4 } },
            ])
            .mockResolvedValueOnce([
                { author: 'Artist A', _count: { _all: 6 } },
            ])

        const recap = await getWeeklyRecap(GUILD, FROM, TO)

        expect(recap).toEqual({
            schemaVersion: 1,
            guildId: GUILD,
            from: '2026-10-04T18:00:00.000Z',
            to: '2026-10-11T18:00:00.000Z',
            plays: 12,
            skips: 3,
            autoplayPlays: 7,
            listenedSeconds: 2400,
            topTracks: [{ title: 'Song A', author: 'Artist A', plays: 4 }],
            topArtists: [{ name: 'Artist A', plays: 6 }],
        })
    })

    it('reads [from, to) for the guild only, with no TTL or row cap', async () => {
        mockAggregate.mockResolvedValue({
            _count: { _all: 0 },
            _sum: { playDuration: null },
        })
        mockCount.mockResolvedValue(0)
        mockGroupBy.mockResolvedValue([])

        await getWeeklyRecap(GUILD, FROM, TO)

        const where = { guildId: GUILD, playedAt: { gte: FROM, lt: TO } }
        // Exact options: no take/skip, so the whole window is counted.
        expect(mockAggregate).toHaveBeenCalledWith({
            where,
            _count: { _all: true },
            _sum: { playDuration: true },
        })
        expect(mockCount).toHaveBeenCalledWith({
            where: { ...where, skipped: true },
        })
        expect(mockCount).toHaveBeenCalledWith({
            where: { ...where, isAutoplay: true },
        })
        expect(mockGroupBy).toHaveBeenCalledTimes(2)
        for (const call of mockGroupBy.mock.calls) {
            expect(call[0]).toEqual(
                expect.objectContaining({
                    where: { ...where, skipped: false },
                    take: 5,
                }),
            )
        }
    })

    it('leaves autoplay picks out of the top lists when asked', async () => {
        mockAggregate.mockResolvedValue({
            _count: { _all: 0 },
            _sum: { playDuration: null },
        })
        mockCount.mockResolvedValue(0)
        mockGroupBy.mockResolvedValue([])

        await getWeeklyRecap(GUILD, FROM, TO, undefined, 5, {
            requestedOnly: true,
        })

        for (const call of mockGroupBy.mock.calls) {
            expect(call[0].where).toMatchObject({
                skipped: false,
                isAutoplay: false,
            })
        }
        // Totals still count every play.
        expect(mockAggregate.mock.calls[0][0].where).not.toHaveProperty(
            'isAutoplay',
        )
    })

    it('ranks the top lists by plays that were not skipped (#2690)', async () => {
        mockAggregate.mockResolvedValue({
            _count: { _all: 0 },
            _sum: { playDuration: null },
        })
        mockCount.mockResolvedValue(0)
        mockGroupBy.mockResolvedValue([])

        await getWeeklyRecap(GUILD, FROM, TO)

        for (const call of mockGroupBy.mock.calls) {
            expect(call[0].where).toHaveProperty('skipped', false)
        }
        // Totals still count every start; skips are reported beside them.
        expect(mockAggregate.mock.calls[0][0].where).not.toHaveProperty(
            'skipped',
        )
    })

    it('returns zeros and empty lists for an empty week', async () => {
        mockAggregate.mockResolvedValue({
            _count: { _all: 0 },
            _sum: { playDuration: null },
        })
        mockCount.mockResolvedValue(0)
        mockGroupBy.mockResolvedValue([])

        const recap = await getWeeklyRecap(GUILD, FROM, TO)

        expect(recap.plays).toBe(0)
        expect(recap.listenedSeconds).toBe(0)
        expect(recap.topTracks).toEqual([])
        expect(recap.topArtists).toEqual([])
    })

    it('ranks by play count, ties broken alphabetically', async () => {
        mockAggregate.mockResolvedValue({
            _count: { _all: 1 },
            _sum: { playDuration: 1 },
        })
        mockCount.mockResolvedValue(0)
        mockGroupBy.mockResolvedValue([])

        await getWeeklyRecap(GUILD, FROM, TO)

        expect(mockGroupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                by: ['title', 'author'],
                orderBy: [
                    { _count: { title: 'desc' } },
                    { title: 'asc' },
                    { author: 'asc' },
                ],
            }),
        )
        expect(mockGroupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                by: ['author'],
                orderBy: [{ _count: { author: 'desc' } }, { author: 'asc' }],
            }),
        )
    })
})

describe('getRecapCardTracks (#2693)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('ranks like the embed and takes up to 25 tracks', async () => {
        mockGroupBy.mockResolvedValue([])

        await getRecapCardTracks(GUILD, FROM, TO)

        expect(mockGroupBy).toHaveBeenCalledWith({
            by: ['title', 'author'],
            where: {
                guildId: GUILD,
                playedAt: { gte: FROM, lt: TO },
                skipped: false,
            },
            _count: { _all: true },
            orderBy: [
                { _count: { title: 'desc' } },
                { title: 'asc' },
                { author: 'asc' },
            ],
            take: 25,
        })
        expect(mockFindMany).not.toHaveBeenCalled()
    })

    it('attaches the most recent non-null thumbnail with one extra query', async () => {
        mockGroupBy.mockResolvedValue([
            { title: 'A', author: 'X', _count: { _all: 4 } },
            { title: 'B', author: 'Y', _count: { _all: 2 } },
        ])
        mockFindMany.mockResolvedValue([
            {
                title: 'A',
                author: 'X',
                thumbnail: 'https://i.ytimg.com/vi/a/1.jpg',
            },
        ])

        const tracks = await getRecapCardTracks(GUILD, FROM, TO)

        expect(tracks).toEqual([
            {
                title: 'A',
                author: 'X',
                plays: 4,
                thumbnail: 'https://i.ytimg.com/vi/a/1.jpg',
            },
            { title: 'B', author: 'Y', plays: 2, thumbnail: null },
        ])
        expect(mockFindMany).toHaveBeenCalledTimes(1)
        expect(mockFindMany).toHaveBeenCalledWith({
            where: {
                guildId: GUILD,
                playedAt: { gte: FROM, lt: TO },
                skipped: false,
                thumbnail: { not: null },
                OR: [
                    { title: 'A', author: 'X' },
                    { title: 'B', author: 'Y' },
                ],
            },
            orderBy: { playedAt: 'desc' },
            distinct: ['title', 'author'],
            select: { title: true, author: true, thumbnail: true },
        })
    })

    it('does not tell title/author pairs apart by joining them', async () => {
        mockGroupBy.mockResolvedValue([
            { title: 'a|b', author: 'c', _count: { _all: 1 } },
            { title: 'a', author: 'b|c', _count: { _all: 1 } },
        ])
        mockFindMany.mockResolvedValue([
            {
                title: 'a',
                author: 'b|c',
                thumbnail: 'https://i.ytimg.com/vi/z/1.jpg',
            },
        ])

        const tracks = await getRecapCardTracks(GUILD, FROM, TO)

        expect(tracks[0].thumbnail).toBeNull()
        expect(tracks[1].thumbnail).toBe('https://i.ytimg.com/vi/z/1.jpg')
    })
})

/**
 * A stand-in for the bot's normalizer: lowercases, drops " - Topic" and a
 * "(Official Video)" tag, and keeps only the first credited artist.
 */
const identity: RecapIdentity = {
    track: (title, author) => {
        const cleanTitle = title.replace(/\s*\(Official Video\)/i, '')
        const cleanAuthor = author.replace(/\s*-\s*Topic$/i, '')
        return {
            key: `${cleanTitle.toLowerCase()}::${cleanAuthor.toLowerCase()}`,
            title: cleanTitle,
            author: cleanAuthor,
        }
    },
    artist: (author) => {
        const name = author
            .replace(/\s*-\s*Topic$/i, '')
            .split(',')[0]
            .trim()
        return { key: name.toLowerCase(), name }
    },
}

function emptyTotals() {
    mockAggregate.mockResolvedValue({
        _count: { _all: 20 },
        _sum: { playDuration: 0 },
    })
    mockCount.mockResolvedValue(0)
}

describe('getWeeklyRecap with an identity', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('adds up the uploads of one song before ranking', async () => {
        emptyTotals()
        mockGroupBy
            .mockResolvedValueOnce([
                { title: 'Other', author: 'B', _count: { _all: 4 } },
                {
                    title: 'Song (Official Video)',
                    author: 'A',
                    _count: { _all: 3 },
                },
                { title: 'Song', author: 'A - Topic', _count: { _all: 2 } },
            ])
            .mockResolvedValueOnce([])

        const recap = await getWeeklyRecap(GUILD, FROM, TO, identity)

        expect(recap.topTracks).toEqual([
            { title: 'Song', author: 'A', plays: 5 },
            { title: 'Other', author: 'B', plays: 4 },
        ])
    })

    it('counts every credit of an artist under one name', async () => {
        emptyTotals()
        mockGroupBy.mockResolvedValueOnce([]).mockResolvedValueOnce([
            { author: 'B', _count: { _all: 4 } },
            { author: 'A - Topic', _count: { _all: 3 } },
            { author: 'A, C', _count: { _all: 2 } },
        ])

        const recap = await getWeeklyRecap(GUILD, FROM, TO, identity)

        expect(recap.topArtists).toEqual([
            { name: 'A', plays: 5 },
            { name: 'B', plays: 4 },
        ])
    })

    it('reads every raw group, so a split song can climb into the top 5', async () => {
        emptyTotals()
        mockGroupBy
            .mockResolvedValueOnce([
                ...['A', 'B', 'C', 'D', 'E'].map((title) => ({
                    title,
                    author: 'X',
                    _count: { _all: 3 },
                })),
                { title: 'Split', author: 'Y', _count: { _all: 2 } },
                { title: 'Other', author: 'Z', _count: { _all: 2 } },
                { title: 'Split', author: 'Y - Topic', _count: { _all: 2 } },
            ])
            .mockResolvedValueOnce([])

        const recap = await getWeeklyRecap(GUILD, FROM, TO, identity)

        expect(recap.topTracks[0]).toEqual({
            title: 'Split',
            author: 'Y',
            plays: 4,
        })
        for (const call of mockGroupBy.mock.calls) {
            expect(call[0].take).toBeUndefined()
        }
    })

    it('keeps 5 entries, ties broken alphabetically', async () => {
        emptyTotals()
        mockGroupBy
            .mockResolvedValueOnce(
                ['F', 'E', 'D', 'C', 'B', 'A'].map((title) => ({
                    title,
                    author: 'X',
                    _count: { _all: 1 },
                })),
            )
            .mockResolvedValueOnce([])

        const recap = await getWeeklyRecap(GUILD, FROM, TO, identity)

        expect(recap.topTracks.map((t) => t.title)).toEqual([
            'A',
            'B',
            'C',
            'D',
            'E',
        ])
    })
})

describe('getWeeklyRecap with a longer top list', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('keeps as many entries as asked for, for the weekly archive', async () => {
        emptyTotals()
        const rows = Array.from({ length: 12 }, (_, i) => ({
            title: `T${String(i).padStart(2, '0')}`,
            author: 'X',
            _count: { _all: 1 },
        }))
        mockGroupBy.mockResolvedValueOnce(rows).mockResolvedValueOnce([])

        const recap = await getWeeklyRecap(GUILD, FROM, TO, identity, 10)

        expect(recap.topTracks).toHaveLength(10)
    })

    it('asks SQL for that many rows when nothing is merged', async () => {
        emptyTotals()
        mockGroupBy.mockResolvedValue([])

        await getWeeklyRecap(GUILD, FROM, TO, undefined, 10)

        expect(mockGroupBy).toHaveBeenCalledTimes(2)
        for (const call of mockGroupBy.mock.calls) {
            expect(call[0].take).toBe(10)
        }
    })

    it.each([
        [-3, 1],
        [0, 1],
        [2.7, 2],
    ])('clamps a top list size of %p to %p', async (asked, used) => {
        emptyTotals()
        mockGroupBy.mockResolvedValue([])

        await getWeeklyRecap(GUILD, FROM, TO, undefined, asked)

        expect(mockGroupBy).toHaveBeenCalledTimes(2)
        for (const call of mockGroupBy.mock.calls) {
            expect(call[0].take).toBe(used)
        }
    })
})

describe('getRecapCardTracks with an identity', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('merges uploads and takes the newest cover of any of them', async () => {
        mockGroupBy.mockResolvedValue([
            {
                title: 'Song (Official Video)',
                author: 'A',
                _count: { _all: 3 },
            },
            { title: 'Other', author: 'B', _count: { _all: 4 } },
            { title: 'Song', author: 'A - Topic', _count: { _all: 2 } },
        ])
        mockFindMany.mockResolvedValue([
            {
                title: 'Song',
                author: 'A - Topic',
                thumbnail: 'https://t/new.jpg',
            },
            {
                title: 'Song (Official Video)',
                author: 'A',
                thumbnail: 'https://t/old.jpg',
            },
        ])

        const tracks = await getRecapCardTracks(GUILD, FROM, TO, identity)

        expect(tracks).toEqual([
            {
                title: 'Song',
                author: 'A',
                plays: 5,
                thumbnail: 'https://t/new.jpg',
            },
            { title: 'Other', author: 'B', plays: 4, thumbnail: null },
        ])
        expect(mockFindMany.mock.calls[0][0].where.OR).toEqual([
            { title: 'Song (Official Video)', author: 'A' },
            { title: 'Song', author: 'A - Topic' },
            { title: 'Other', author: 'B' },
        ])
    })
})

describe('member scope (personal portrait)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('reads only the member requests, in every guild, with no autoplay count', async () => {
        mockAggregate.mockResolvedValue({
            _count: { _all: 9 },
            _sum: { playDuration: 1800 },
        })
        mockCount.mockResolvedValue(2)
        mockGroupBy
            .mockResolvedValueOnce([
                { title: 'Song A', author: 'Artist A', _count: { _all: 5 } },
            ])
            .mockResolvedValueOnce([
                { author: 'Artist A', _count: { _all: 5 } },
            ])

        const recap = await getMemberRecap('user-1', FROM, TO)

        const where = {
            playedBy: 'user-1',
            isAutoplay: false,
            playedAt: { gte: FROM, lt: TO },
        }
        expect(mockAggregate).toHaveBeenCalledWith(
            expect.objectContaining({ where }),
        )
        // Both top lists rank the member's own listened requests.
        expect(mockGroupBy).toHaveBeenCalledTimes(2)
        for (const [args] of mockGroupBy.mock.calls) {
            expect(args.where).toEqual({ ...where, skipped: false })
        }
        // Only the skip count runs: a member scope has no autoplay picks.
        expect(mockCount).toHaveBeenCalledTimes(1)
        expect(mockCount).toHaveBeenCalledWith({
            where: { ...where, skipped: true },
        })
        expect(recap).toEqual({
            from: '2026-10-04T18:00:00.000Z',
            to: '2026-10-11T18:00:00.000Z',
            plays: 9,
            skips: 2,
            autoplayPlays: 0,
            listenedSeconds: 1800,
            topTracks: [{ title: 'Song A', author: 'Artist A', plays: 5 }],
            topArtists: [{ name: 'Artist A', plays: 5 }],
        })
    })

    it('narrows the member scope to one guild for the yearly card', async () => {
        mockAggregate.mockResolvedValue({
            _count: { _all: 0 },
            _sum: { playDuration: 0 },
        })
        mockCount.mockResolvedValue(0)
        mockGroupBy.mockResolvedValue([])

        await getMemberRecap('user-1', FROM, TO, undefined, 5, 'g-9')

        const where = {
            playedBy: 'user-1',
            isAutoplay: false,
            playedAt: { gte: FROM, lt: TO },
            guildId: 'g-9',
        }
        expect(mockAggregate).toHaveBeenCalledWith(
            expect.objectContaining({ where }),
        )
        expect(mockCount).toHaveBeenCalledWith({
            where: { ...where, skipped: true },
        })
        expect(mockGroupBy).toHaveBeenCalledTimes(2)
        for (const [args] of mockGroupBy.mock.calls) {
            expect(args.where).toEqual({ ...where, skipped: false })
        }
    })

    it('ranks card tracks over the member requests only', async () => {
        mockGroupBy.mockResolvedValue([
            { title: 'Song A', author: 'Artist A', _count: { _all: 3 } },
        ])
        mockFindMany.mockResolvedValue([
            {
                title: 'Song A',
                author: 'Artist A',
                thumbnail: 'https://x/a.jpg',
            },
        ])

        const tracks = await getMemberCardTracks('user-1', FROM, TO)

        expect(mockGroupBy.mock.calls[0][0]).toMatchObject({
            where: {
                playedBy: 'user-1',
                isAutoplay: false,
                playedAt: { gte: FROM, lt: TO },
                skipped: false,
            },
        })
        // Covers come from the member's own plays too.
        expect(mockFindMany.mock.calls[0][0].where).toEqual({
            playedBy: 'user-1',
            isAutoplay: false,
            playedAt: { gte: FROM, lt: TO },
            skipped: false,
            thumbnail: { not: null },
            OR: [{ title: 'Song A', author: 'Artist A' }],
        })
        expect(tracks).toEqual([
            {
                title: 'Song A',
                author: 'Artist A',
                plays: 3,
                thumbnail: 'https://x/a.jpg',
            },
        ])
    })
})
