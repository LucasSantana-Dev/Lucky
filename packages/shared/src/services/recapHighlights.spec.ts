import { describe, expect, it, jest, beforeEach } from '@jest/globals'

type AsyncMock = jest.MockedFunction<(...args: any[]) => Promise<any>>
const mockGroupBy = jest.fn() as AsyncMock
const mockAggregate = jest.fn() as AsyncMock
const mockFindUnique = jest.fn() as AsyncMock
const mockVoteFindMany = jest.fn() as AsyncMock
const mockVoteCount = jest.fn() as AsyncMock

jest.mock('../utils/database/prismaClient', () => ({
    getPrismaClient: () => ({
        trackHistory: { groupBy: mockGroupBy },
        recapWeek: { aggregate: mockAggregate },
        guild: { findUnique: mockFindUnique },
        topggVoteEvent: { findMany: mockVoteFindMany, count: mockVoteCount },
    }),
}))

import {
    countWeekVotes,
    crossedMilestone,
    getRecapHighlights,
    VOTER_NAME_LIMIT,
    weekVotersInGuild,
} from './recapHighlights'

const GUILD = 'guild-1'
const FROM = new Date('2026-11-29T18:00:00Z')
const TO = new Date('2026-12-06T18:00:00Z')

function archive(plays: number | null, firstWeekEnd: Date | null) {
    mockAggregate.mockResolvedValue({
        _sum: { plays },
        _min: { weekEnd: firstWeekEnd },
    })
}

describe('crossedMilestone', () => {
    it('returns the milestone the week crossed', () => {
        expect(crossedMilestone(90, 130)).toBe(100)
        expect(crossedMilestone(100, 130)).toBeNull()
        expect(crossedMilestone(99, 100)).toBe(100)
    })

    it('keeps the biggest one when a week crosses several', () => {
        expect(crossedMilestone(0, 600)).toBe(500)
    })
})

describe('getRecapHighlights', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockGroupBy.mockResolvedValue([])
        mockVoteFindMany.mockResolvedValue([])
        archive(null, null)
        mockFindUnique.mockResolvedValue({
            joinedAt: new Date('2026-12-02T18:00:00Z'),
        })
    })

    it('needs the server to have joined inside the week when nothing is archived', async () => {
        mockFindUnique.mockResolvedValue({
            joinedAt: new Date('2026-11-29T06:00:00Z'),
        })

        const result = await getRecapHighlights(GUILD, FROM, TO, 120)

        expect(result.milestone).toBeNull()
    })

    it('ranks members by songs they asked for, autoplay left out', async () => {
        mockGroupBy.mockResolvedValue([
            { playedBy: '111', _count: { _all: 12 } },
            { playedBy: '222', _count: { _all: 3 } },
            { playedBy: '333', _count: { _all: 2 } },
        ])

        const result = await getRecapHighlights(GUILD, FROM, TO, 40)

        expect(result.djs).toEqual([
            { userId: '111', requests: 12 },
            { userId: '222', requests: 3 },
        ])
        expect(mockGroupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                by: ['playedBy'],
                where: expect.objectContaining({
                    guildId: GUILD,
                    isAutoplay: false,
                    playedBy: { not: null },
                    playedAt: { gte: FROM, lt: TO },
                }),
                orderBy: [
                    { _count: { playedBy: 'desc' } },
                    { playedBy: 'asc' },
                ],
                take: 3,
            }),
        )
    })

    it('marks a milestone for a server the archive fully covers', async () => {
        mockFindUnique.mockResolvedValue({
            joinedAt: new Date('2026-11-10T12:00:00Z'),
        })
        archive(80, new Date('2026-11-15T18:00:00Z'))

        const result = await getRecapHighlights(GUILD, FROM, TO, 40)

        expect(result.milestone).toBe(100)
        expect(mockAggregate).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { guildId: GUILD, weekEnd: { lte: FROM } },
            }),
        )
    })

    it('counts a brand new server from its first week', async () => {
        const result = await getRecapHighlights(GUILD, FROM, TO, 120)

        expect(result.milestone).toBe(100)
    })

    it('skips the milestone when older plays fall outside the archive', async () => {
        mockFindUnique.mockResolvedValue({
            joinedAt: new Date('2025-01-01T00:00:00Z'),
        })
        archive(80, new Date('2026-11-15T18:00:00Z'))

        const result = await getRecapHighlights(GUILD, FROM, TO, 40)

        expect(result.milestone).toBeNull()
    })

    it('skips the milestone when the join date is unknown', async () => {
        mockFindUnique.mockResolvedValue(null)

        const result = await getRecapHighlights(GUILD, FROM, TO, 120)

        expect(result.milestone).toBeNull()
    })
})

describe('weekVotersInGuild', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it("names only this server's requesters who voted this week", async () => {
        mockGroupBy.mockResolvedValue([
            { playedBy: '222', _count: { _all: 5 } },
            { playedBy: '333', _count: { _all: 2 } },
        ])
        mockVoteFindMany.mockResolvedValue([{ userId: '222' }])

        const result = await weekVotersInGuild(GUILD, FROM, TO)

        expect(result).toEqual({ voters: ['222'], voterCount: 1 })
        expect(mockGroupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    guildId: GUILD,
                    playedAt: { gte: FROM, lt: TO },
                    isAutoplay: false,
                    playedBy: { not: null },
                },
            }),
        )
        expect(mockVoteFindMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    occurredAt: { gte: FROM, lt: TO },
                    userId: { in: ['222', '333'] },
                },
            }),
        )
    })

    it('skips the vote read when nobody here asked for a song', async () => {
        mockGroupBy.mockResolvedValue([])

        const result = await weekVotersInGuild(GUILD, FROM, TO)

        expect(result).toEqual({ voters: [], voterCount: 0 })
        expect(mockVoteFindMany).not.toHaveBeenCalled()
    })

    it('names at most VOTER_NAME_LIMIT, in request order, and counts the rest', async () => {
        const ids = Array.from({ length: VOTER_NAME_LIMIT + 2 }, (_, i) =>
            String(100 + i),
        )
        mockGroupBy.mockResolvedValue(
            ids.map((playedBy) => ({ playedBy, _count: { _all: 1 } })),
        )
        mockVoteFindMany.mockResolvedValue(
            [...ids].reverse().map((userId) => ({ userId })),
        )

        const result = await weekVotersInGuild(GUILD, FROM, TO)

        expect(result.voters).toEqual(ids.slice(0, VOTER_NAME_LIMIT))
        expect(result.voterCount).toBe(VOTER_NAME_LIMIT + 2)
    })
})

describe('getRecapHighlights voters', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockGroupBy.mockResolvedValue([])
        archive(null, null)
        mockFindUnique.mockResolvedValue(null)
    })

    it('keeps the DJs when the vote read fails', async () => {
        mockVoteFindMany.mockRejectedValue(new Error('db down'))
        mockGroupBy.mockResolvedValue([
            { playedBy: '111', _count: { _all: 9 } },
        ])

        const result = await getRecapHighlights(GUILD, FROM, TO, 40)

        expect(result.djs).toEqual([{ userId: '111', requests: 9 }])
        expect(result.voters).toEqual([])
        expect(result.voterCount).toBe(0)
    })
})

describe('countWeekVotes', () => {
    it('counts votes and distinct voters in the window', async () => {
        mockVoteCount.mockResolvedValue(7)
        mockVoteFindMany.mockResolvedValue([{ userId: '1' }, { userId: '2' }])

        expect(await countWeekVotes(FROM, TO)).toEqual({ votes: 7, voters: 2 })
        expect(mockVoteCount).toHaveBeenCalledWith({
            where: { occurredAt: { gte: FROM, lt: TO } },
        })
    })
})
