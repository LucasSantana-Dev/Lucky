import { describe, expect, it, jest, beforeEach } from '@jest/globals'

type AsyncMock = jest.MockedFunction<(...args: any[]) => Promise<any>>
const mockFindMany = jest.fn() as AsyncMock

jest.mock('../utils/database/prismaClient', () => ({
    getPrismaClient: () => ({ recapWeek: { findMany: mockFindMany } }),
}))

import { getYearRecap, sumRecapWeeks } from './yearRecap'
import type { RecapIdentity, RecapPayload } from './weeklyRecap'

function week(
    to: string,
    plays: number,
    overrides: Partial<RecapPayload> = {},
): RecapPayload {
    const end = new Date(to)
    return {
        schemaVersion: 1,
        guildId: 'g-1',
        from: new Date(end.getTime() - 7 * 86400000).toISOString(),
        to: end.toISOString(),
        plays,
        skips: 1,
        autoplayPlays: 2,
        listenedSeconds: 600,
        topTracks: [],
        topArtists: [],
        ...overrides,
    }
}

const lower: RecapIdentity = {
    track: (title, author) => ({
        key: `${title.toLowerCase()}::${author.toLowerCase()}`,
        title,
        author,
    }),
    artist: (author) => ({ key: author.toLowerCase(), name: author }),
}

describe('sumRecapWeeks', () => {
    it('adds totals and keeps the real covered period', () => {
        const year = sumRecapWeeks(2026, 'g-1', [
            week('2026-11-15T18:00:00Z', 10),
            week('2026-11-08T18:00:00Z', 30),
        ])
        expect(year).toMatchObject({
            year: 2026,
            weeks: 2,
            plays: 40,
            skips: 2,
            autoplayPlays: 4,
            listenedSeconds: 1200,
            from: '2026-11-01T18:00:00.000Z',
            to: '2026-11-15T18:00:00.000Z',
            busiestWeek: { to: '2026-11-08T18:00:00.000Z', plays: 30 },
        })
    })

    it('counts a week given twice once and ignores silent weeks', () => {
        const a = week('2026-11-08T18:00:00Z', 10)
        const year = sumRecapWeeks(2026, 'g-1', [
            a,
            { ...a },
            week('2026-11-15T18:00:00Z', 0),
        ])
        expect(year.plays).toBe(10)
        expect(year.weeks).toBe(1)
    })

    it('merges songs and artists across weeks with the identity', () => {
        const year = sumRecapWeeks(
            2026,
            'g-1',
            [
                week('2026-11-08T18:00:00Z', 10, {
                    topTracks: [{ title: 'song', author: 'A', plays: 2 }],
                    topArtists: [{ name: 'a', plays: 2 }],
                }),
                week('2026-11-15T18:00:00Z', 10, {
                    topTracks: [
                        { title: 'Song', author: 'A', plays: 5 },
                        { title: 'Other', author: 'B', plays: 6 },
                    ],
                    topArtists: [
                        { name: 'A', plays: 5 },
                        { name: 'B', plays: 6 },
                    ],
                }),
            ],
            lower,
        )
        expect(year.topTracks).toEqual([
            { title: 'Song', author: 'A', plays: 7 },
            { title: 'Other', author: 'B', plays: 6 },
        ])
        expect(year.topArtists).toEqual([
            { name: 'A', plays: 7 },
            { name: 'B', plays: 6 },
        ])
    })

    it('ranks what members asked for when the week has it', () => {
        const year = sumRecapWeeks(2026, 'g-1', [
            week('2026-11-08T18:00:00Z', 10, {
                topTracks: [{ title: 'Loop', author: 'Auto', plays: 9 }],
                topArtists: [{ name: 'Auto', plays: 9 }],
                requested: {
                    topTracks: [{ title: 'Asked', author: 'M', plays: 1 }],
                    topArtists: [{ name: 'M', plays: 1 }],
                },
            }),
        ])
        expect(year.topTracks).toEqual([
            { title: 'Asked', author: 'M', plays: 1 },
        ])
        expect(year.topArtists).toEqual([{ name: 'M', plays: 1 }])
        expect(year.plays).toBe(10)
    })

    it('caps the lists and breaks ties by name', () => {
        const topArtists = ['c', 'b', 'a'].map((name) => ({ name, plays: 1 }))
        const year = sumRecapWeeks(
            2026,
            'g-1',
            [week('2026-11-08T18:00:00Z', 3, { topArtists })],
            undefined,
            2,
        )
        expect(year.topArtists.map((a) => a.name)).toEqual(['a', 'b'])
    })

    it('is empty without weeks', () => {
        expect(sumRecapWeeks(2026, 'g-1', [])).toMatchObject({
            plays: 0,
            weeks: 0,
            from: '',
            busiestWeek: null,
        })
    })
})

describe('getYearRecap', () => {
    beforeEach(() => {
        mockFindMany.mockReset()
    })

    it('reads the stored weeks of the year and adds the live one', async () => {
        mockFindMany.mockResolvedValue([
            { payload: week('2026-11-22T18:00:00Z', 10) },
            { payload: { schemaVersion: 2 } },
        ])
        const until = new Date('2026-12-06T18:00:00Z')
        const year = await getYearRecap('g-1', 2026, until, undefined, [
            week('2026-12-06T18:00:00Z', 5),
            week('2025-12-28T18:00:00Z', 99),
        ])
        expect(mockFindMany).toHaveBeenCalledWith({
            where: {
                guildId: 'g-1',
                weekEnd: { gt: new Date('2026-01-01T00:00:00Z'), lte: until },
            },
            orderBy: { weekEnd: 'asc' },
            select: { payload: true },
        })
        expect(year.plays).toBe(15)
        expect(year.weeks).toBe(2)
    })
})
