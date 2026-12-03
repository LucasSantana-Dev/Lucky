import { describe, expect, it, jest, beforeEach } from '@jest/globals'

type AnyMock = jest.Mock<(...args: any[]) => any>
const findUnique = jest.fn() as AnyMock
const prisma = { topggVote: { findUnique } }

jest.mock('../../utils/database/prismaClient', () => ({
    getPrismaClient: () => prisma,
}))

import { PORTRAIT_UNLOCK_MS, portraitUnlockedUntil } from './portraitAccess'

const NOW = new Date('2026-12-03T20:00:00.000Z')

describe('portraitUnlockedUntil', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('unlocks for 12 hours after the last vote', async () => {
        const lastVoteAt = new Date(NOW.getTime() - 60 * 60 * 1000)
        prisma.topggVote.findUnique.mockResolvedValue({ lastVoteAt })

        await expect(portraitUnlockedUntil('u1', NOW)).resolves.toEqual(
            new Date(lastVoteAt.getTime() + PORTRAIT_UNLOCK_MS),
        )
        expect(prisma.topggVote.findUnique).toHaveBeenCalledWith({
            where: { userId: 'u1' },
            select: { lastVoteAt: true },
        })
    })

    it('is locked once the vote is 12 hours old', async () => {
        prisma.topggVote.findUnique.mockResolvedValue({
            lastVoteAt: new Date(NOW.getTime() - PORTRAIT_UNLOCK_MS),
        })

        await expect(portraitUnlockedUntil('u1', NOW)).resolves.toBeNull()
    })

    it('is locked for someone who never voted', async () => {
        prisma.topggVote.findUnique.mockResolvedValue(null)

        await expect(portraitUnlockedUntil('u1', NOW)).resolves.toBeNull()
    })
})
