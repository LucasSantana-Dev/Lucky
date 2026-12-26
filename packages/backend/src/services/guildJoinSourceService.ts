import { getPrismaClient } from '@lucky/shared/utils'

export const INVITE_ATTEMPT_VERSION = 1
const ATTEMPT_TTL_MS = 30 * 60_000
const SNOWFLAKE = /^\d{17,20}$/

export function isGuildId(value: unknown): value is string {
    return typeof value === 'string' && SNOWFLAKE.test(value)
}

/**
 * Record where a guild add came from (#2750). First source wins: a later add
 * of the same guild keeps the original row. Returns false (and writes
 * nothing) when the guild id is not a snowflake.
 */
export async function recordGuildJoinSource(
    guildId: unknown,
    source: string,
): Promise<boolean> {
    if (!isGuildId(guildId)) return false

    await getPrismaClient().guildJoinSource.upsert({
        where: { guildDiscordId: guildId },
        create: { guildDiscordId: guildId, source },
        update: {},
    })
    return true
}

/**
 * Claim a click for an OAuth authorization. This is not a JOIN event. Only a
 * click not linked yet is touched, so a replayed callback or a forged click
 * id cannot move a link. Returns whether a row was linked.
 */
export async function linkInviteClickToGuild(
    clickId: string,
    source: string,
    guildId: string,
): Promise<boolean> {
    if (!isGuildId(guildId)) return false
    const now = new Date()
    const { count } = await getPrismaClient().inviteClick.updateMany({
        where: {
            id: clickId,
            guildDiscordId: null,
            attemptVersion: INVITE_ATTEMPT_VERSION,
            authorizedAt: null,
            ...(source === 'unknown'
                ? { OR: [{ utmSource: null }, { utmSource: source }] }
                : { utmSource: source }),
            occurredAt: {
                gte: new Date(now.getTime() - ATTEMPT_TTL_MS),
                lte: now,
            },
        },
        data: { guildDiscordId: guildId, authorizedAt: now },
    })
    return count > 0
}
