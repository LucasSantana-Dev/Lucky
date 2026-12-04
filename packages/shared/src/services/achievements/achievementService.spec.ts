import { beforeEach, describe, expect, it, jest } from '@jest/globals'

type AsyncMock = jest.MockedFunction<(...args: any[]) => Promise<any>>
const mockAchFind = jest.fn() as AsyncMock
const mockAchCreate = jest.fn() as AsyncMock
const mockHistFind = jest.fn() as AsyncMock
const mockHistGroup = jest.fn() as AsyncMock
const mockDjCount = jest.fn() as AsyncMock
const mockDjCreate = jest.fn() as AsyncMock
const mockLikedCount = jest.fn() as AsyncMock

jest.mock('../../utils/database/prismaClient', () => ({
    getPrismaClient: () => ({
        userAchievement: { findMany: mockAchFind, createMany: mockAchCreate },
        trackHistory: { findMany: mockHistFind, groupBy: mockHistGroup },
        djWeekAward: { count: mockDjCount, createMany: mockDjCreate },
        likedTrack: { count: mockLikedCount },
    }),
}))
jest.mock('../../utils/general/log', () => ({ warnLog: jest.fn() }))
// The real normalizer loads a JSON module this jest setup cannot import.
jest.mock('../../utils/music/trackNormalization', () => ({
    primaryArtistKey: (author: string) => author.toLowerCase(),
    primaryArtistName: (author: string) => author,
}))

import { awardDjsOfWeek, getAchievements } from './achievementService'

const NOW = new Date('2026-12-04T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000

function daysAgo(n: number): Date {
    return new Date(NOW.getTime() - n * DAY)
}

describe('getAchievements', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockAchFind.mockResolvedValue([])
        mockAchCreate.mockResolvedValue({ count: 1 })
        mockHistFind.mockResolvedValue([])
        mockHistGroup.mockResolvedValue([])
        mockDjCount.mockResolvedValue(0)
        mockLikedCount.mockResolvedValue(0)
    })

    it('returns every badge with progress and stores none below the goal', async () => {
        mockHistFind.mockResolvedValue(
            [3, 2, 1].map((d) => ({ playedAt: daysAgo(d) })),
        )
        mockDjCount.mockResolvedValue(2)
        mockLikedCount.mockResolvedValue(10)

        const result = await getAchievements('u1', NOW)

        expect(
            result.map((a) => [a.key, a.earned, a.progress, a.goal]),
        ).toEqual([
            ['streak_7', false, 3, 7],
            ['discoverer', false, 0, 1],
            ['dj_week_3', false, 2, 3],
            ['collector', false, 10, 25],
        ])
        expect(mockAchCreate).not.toHaveBeenCalled()
    })

    it('stores a badge the member just reached', async () => {
        mockDjCount.mockResolvedValue(3)

        const result = await getAchievements('u1', NOW)

        const dj = result.find((a) => a.key === 'dj_week_3')
        expect(dj).toMatchObject({ earned: true, earnedAt: NOW, progress: 3 })
        expect(mockAchCreate).toHaveBeenCalledWith({
            data: [
                {
                    discordUserId: 'u1',
                    key: 'dj_week_3',
                    guildId: null,
                    earnedAt: NOW,
                },
            ],
            skipDuplicates: true,
        })
    })

    it('keeps a stored badge without checking its rule again', async () => {
        const earnedAt = daysAgo(40)
        mockAchFind.mockResolvedValue([{ key: 'collector', earnedAt }])

        const result = await getAchievements('u1', NOW)

        expect(result.find((a) => a.key === 'collector')).toMatchObject({
            earned: true,
            earnedAt,
            progress: 25,
        })
        expect(mockLikedCount).not.toHaveBeenCalled()
    })

    it('credits the discoverer with the server where it happened', async () => {
        mockHistGroup.mockResolvedValue([{ guildId: 'g9' }])
        mockHistFind.mockImplementation(async (args: any) =>
            args.where.guildId
                ? [
                      {
                          playedBy: 'u1',
                          playedAt: daysAgo(10),
                          author: 'Rosalía',
                      },
                      {
                          playedBy: 'u2',
                          playedAt: daysAgo(9),
                          author: 'Rosalía',
                      },
                      {
                          playedBy: 'u3',
                          playedAt: daysAgo(8),
                          author: 'ROSALÍA',
                      },
                  ]
                : [],
        )

        const result = await getAchievements('u1', NOW)

        expect(result.find((a) => a.key === 'discoverer')?.earned).toBe(true)
        expect(mockAchCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                data: [
                    expect.objectContaining({
                        key: 'discoverer',
                        guildId: 'g9',
                    }),
                ],
            }),
        )
    })

    it('shows a failing rule as not earned and still returns the rest', async () => {
        mockLikedCount.mockRejectedValue(new Error('db down'))
        mockDjCount.mockResolvedValue(1)

        const result = await getAchievements('u1', NOW)

        expect(result.find((a) => a.key === 'collector')).toMatchObject({
            earned: false,
            progress: 0,
        })
        expect(result.find((a) => a.key === 'dj_week_3')?.progress).toBe(1)
    })
})

describe('awardDjsOfWeek', () => {
    const FROM = new Date('2026-11-22T18:00:00Z')
    const TO = new Date('2026-11-29T18:00:00Z')

    beforeEach(() => {
        jest.clearAllMocks()
        mockDjCreate.mockResolvedValue({ count: 1 })
    })

    it('stores the top requester per server, ties to the lower id', async () => {
        mockHistGroup.mockResolvedValue([
            { guildId: 'g1', playedBy: 'b', _count: { _all: 5 } },
            { guildId: 'g1', playedBy: 'a', _count: { _all: 5 } },
            { guildId: 'g1', playedBy: 'c', _count: { _all: 2 } },
            { guildId: 'g2', playedBy: 'c', _count: { _all: 2 } },
        ])

        const result = await awardDjsOfWeek(FROM, TO, 3)

        expect(mockDjCreate).toHaveBeenCalledWith({
            data: [
                { guildId: 'g1', weekEnd: TO, discordUserId: 'a', requests: 5 },
            ],
            skipDuplicates: true,
        })
        expect(result.requesters).toEqual(['a', 'b', 'c'])
        expect(mockHistGroup).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ isAutoplay: false }),
            }),
        )
    })

    it('writes nothing when no server reached the minimum', async () => {
        mockHistGroup.mockResolvedValue([
            { guildId: 'g1', playedBy: 'a', _count: { _all: 1 } },
        ])

        const result = await awardDjsOfWeek(FROM, TO, 3)

        expect(mockDjCreate).not.toHaveBeenCalled()
        expect(result.awarded).toBe(0)
    })
})
