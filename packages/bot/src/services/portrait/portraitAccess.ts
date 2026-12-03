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

/** The card carries the member's server name, so it is kept per server. */
const cacheKey = (userId: string, guildId: string) => `${guildId}:${userId}`

/** Keeps the last card per member and server so "share" does not render it again. */
export function rememberPortrait(
    userId: string,
    guildId: string,
    jpeg: Buffer,
    now = Date.now(),
): void {
    for (const [key, entry] of rendered) {
        if (now - entry.at >= CACHE_TTL_MS) rendered.delete(key)
    }
    rendered.set(cacheKey(userId, guildId), { jpeg, at: now })
}

export function recallPortrait(
    userId: string,
    guildId: string,
    now = Date.now(),
): Buffer | null {
    const key = cacheKey(userId, guildId)
    const entry = rendered.get(key)
    if (!entry) return null
    if (now - entry.at >= CACHE_TTL_MS) {
        rendered.delete(key)
        return null
    }
    return entry.jpeg
}

/** Test hook. */
export function resetPortraitCache(): void {
    rendered.clear()
}
