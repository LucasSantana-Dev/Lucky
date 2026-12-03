import { getPrismaClient } from '../../utils/database/prismaClient'

/** A top.gg vote unlocks the portrait for as long as the vote counts: 12 h. */
export const PORTRAIT_UNLOCK_MS = 12 * 60 * 60 * 1000

/**
 * When the member's portrait stops being unlocked, or null when their last
 * top.gg vote is older than 12 hours (or they never voted). The vote webhook
 * writes `TopggVote` in the shared database.
 */
export async function portraitUnlockedUntil(
    userId: string,
    now = new Date(),
): Promise<Date | null> {
    const vote = await getPrismaClient().topggVote.findUnique({
        where: { userId },
        select: { lastVoteAt: true },
    })
    if (!vote) return null
    const until = new Date(vote.lastVoteAt.getTime() + PORTRAIT_UNLOCK_MS)
    return until > now ? until : null
}
