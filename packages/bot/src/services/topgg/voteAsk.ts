import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js'
import type { TFunction } from 'i18next'
import { TOP_GG_VOTE_URL } from '@lucky/shared/constants'
import { redisClient } from '@lucky/shared/services'
import { getPrismaClient, telemetryLog, warnLog } from '@lucky/shared/utils'

/**
 * The top.gg vote is support, not a trade: everything a listener needs is
 * already free. So the ask is rare and comes only at a good moment, a 👍 on
 * a song, in a reply only the member sees. Never a DM.
 */
export const VOTE_ASK_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000
/** top.gg takes one vote every 12 h; inside that window there is nothing to ask. */
const VOTE_WINDOW_MS = 12 * 60 * 60 * 1000
const REDIS_PREFIX = 'vote_ask:'

// Memory side of the weekly cap: the only one when Redis is down, and a cheap
// first check when it is up. A restart forgets it; Redis does not.
const askedAt = new Map<string, number>()

/** Test hook: forget every member. */
export function resetVoteAskState(): void {
    askedAt.clear()
}

async function votedRecently(userId: string, now: number): Promise<boolean> {
    const vote = await getPrismaClient().topggVote.findUnique({
        where: { userId },
        select: { lastVoteAt: true },
    })
    return vote !== null && now - vote.lastVoteAt.getTime() < VOTE_WINDOW_MS
}

/** Map size past which expired entries are swept on the next claim. */
const PRUNE_AT = 500

/** Drops members whose week is over, so the map is bounded by one week of asks. */
function pruneExpired(now: number): void {
    if (askedAt.size < PRUNE_AT) return
    for (const [userId, at] of askedAt) {
        if (now - at >= VOTE_ASK_INTERVAL_MS) askedAt.delete(userId)
    }
}

/**
 * Claims this week's single ask for the member. False when they were asked
 * in the last 7 days or already voted in the last 12 hours. Any failure
 * answers false: a missed ask costs nothing, a repeated one annoys.
 */
export async function claimVoteAsk(
    userId: string,
    now = Date.now(),
): Promise<boolean> {
    pruneExpired(now)
    const last = askedAt.get(userId)
    if (last !== undefined && now - last < VOTE_ASK_INTERVAL_MS) return false
    // Reserved before any await, so two 👍 at once cannot both be asked.
    askedAt.set(userId, now)
    try {
        if (await votedRecently(userId, now)) {
            // Not an ask: a 👍 after the vote expires may still ask.
            askedAt.delete(userId)
            return false
        }
        if (redisClient.isHealthy()) {
            // false is either "asked this week" or a failed command; both
            // mean no ask.
            return await redisClient.setNxPx(
                `${REDIS_PREFIX}${userId}`,
                String(now),
                VOTE_ASK_INTERVAL_MS,
            )
        }
    } catch (error) {
        // Nothing was asked: a transient failure must not use up the week.
        askedAt.delete(userId)
        warnLog({
            message: 'vote ask: claim failed, not asking',
            data: { error: String(error) },
        })
        return false
    }
    return true
}

/** The "💛 Vote on top.gg" link button. */
export function buildVoteRow(t: TFunction): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setURL(TOP_GG_VOTE_URL)
            .setLabel(t('general.links.vote'))
            .setEmoji('💛')
            .setStyle(ButtonStyle.Link),
    )
}

/**
 * The ask after a 👍, or null when this member is not asked now. Logged as
 * `vote_ask` so the weekly vote count can be read against how often we ask.
 */
export async function voteAskAfterLike(
    t: TFunction,
    userId: string,
    guildId: string,
): Promise<{ line: string; row: ActionRowBuilder<ButtonBuilder> } | null> {
    if (!(await claimVoteAsk(userId))) return null
    telemetryLog('vote_ask', { guildId, kind: 'like' })
    return { line: t('music.voteAsk.afterLike'), row: buildVoteRow(t) }
}
