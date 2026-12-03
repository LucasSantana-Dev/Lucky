const prisma = { topggVote: { findUnique: jest.fn() } }

jest.mock('@lucky/shared/utils', () => ({ getPrismaClient: () => prisma }))

import {
    PORTRAIT_UNLOCK_MS,
    portraitUnlockedUntil,
    recallPortrait,
    rememberPortrait,
    resetPortraitCache,
} from './portraitAccess'

const NOW = new Date('2026-12-03T20:00:00.000Z')

describe('portraitUnlockedUntil', () => {
    beforeEach(() => jest.clearAllMocks())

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

describe('portrait cache', () => {
    beforeEach(() => resetPortraitCache())

    it('keeps a card for 15 minutes per member', () => {
        const jpeg = Buffer.from('a')
        rememberPortrait('u1', 'g1', jpeg, 0)

        expect(recallPortrait('u1', 'g1', 15 * 60 * 1000 - 1)).toBe(jpeg)
        expect(recallPortrait('u1', 'g2', 0)).toBeNull()
        expect(recallPortrait('u2', 'g1', 0)).toBeNull()
        expect(recallPortrait('u1', 'g1', 15 * 60 * 1000)).toBeNull()
        // The expired entry is gone, not just hidden.
        expect(recallPortrait('u1', 'g1', 0)).toBeNull()
    })
})
