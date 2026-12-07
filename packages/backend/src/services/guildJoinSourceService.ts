import { getPrismaClient } from '@lucky/shared/utils'

const SNOWFLAKE = /^\d{17,20}$/

/**
 * Record where a guild add came from (#2750). First source wins: a later add
 * of the same guild keeps the original row. Returns false (and writes
 * nothing) when the guild id is not a snowflake.
 */
export async function recordGuildJoinSource(
    guildId: unknown,
    source: string,
): Promise<boolean> {
    if (typeof guildId !== 'string' || !SNOWFLAKE.test(guildId)) return false

    await getPrismaClient().guildJoinSource.upsert({
        where: { guildDiscordId: guildId },
        create: { guildDiscordId: guildId, source },
        update: {},
    })
    return true
}

/**
 * Link the invite click a guild add started from to that guild. Only a
 * click not linked yet is touched, so a replayed callback or a forged click
 * id cannot move a link. Returns whether a row was linked.
 */
export async function linkInviteClickToGuild(
    clickId: string,
    guildId: string,
): Promise<boolean> {
    if (!SNOWFLAKE.test(guildId)) return false
    const { count } = await getPrismaClient().inviteClick.updateMany({
        where: { id: clickId, guildDiscordId: null },
        data: { guildDiscordId: guildId },
    })
    return count > 0
}
