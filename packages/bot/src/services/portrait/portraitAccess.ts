import { getPrismaClient } from '@lucky/shared/utils'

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

const CACHE_TTL_MS = 15 * 60 * 1000
const rendered = new Map<string, { jpeg: Buffer; at: number }>()

/** Keeps the last card per member so "share" does not render it again. */
export function rememberPortrait(
    userId: string,
    jpeg: Buffer,
    now = Date.now(),
): void {
    for (const [key, entry] of rendered) {
        if (now - entry.at >= CACHE_TTL_MS) rendered.delete(key)
    }
    rendered.set(userId, { jpeg, at: now })
}

export function recallPortrait(
    userId: string,
    now = Date.now(),
): Buffer | null {
    const entry = rendered.get(userId)
    if (!entry || now - entry.at >= CACHE_TTL_MS) return null
    return entry.jpeg
}

/** Test hook. */
export function resetPortraitCache(): void {
    rendered.clear()
}
