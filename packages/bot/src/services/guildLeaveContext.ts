import type { Guild } from 'discord.js'
import { getPrismaClient, infoLog, warnLog } from '@lucky/shared/utils'
import { recordActivationEvent } from '@lucky/shared/services'
import { getInternalGuildIds } from './musicManagement/internalGuilds'
import { lastSessionEndReason } from './musicManagement/sessionEndReason'

type LeaveGuild = Pick<Guild, 'id' | 'name'> & {
    joinedTimestamp: number | null
}

export type GuildLeaveContext = {
    /** Hours between the bot joining and leaving, null when unknown. */
    hoursInGuild: number | null
    /** Plays in track_history (kept 30 days), null when the count failed. */
    plays: number | null
    /** How the guild's last music session ended, if seen since the restart. */
    lastSessionEnd: string
}

/** `h=12;plays=40;last=empty_channel`, within the 64-char reason column. */
export function formatLeaveReason(context: GuildLeaveContext): string {
    const hours = context.hoursInGuild === null ? '?' : context.hoursInGuild
    const plays = context.plays === null ? '?' : context.plays
    return `h=${hours};plays=${plays};last=${context.lastSessionEnd}`
}

const PLAYS_WINDOW_MS = 30 * 24 * 3_600_000

// Diagnostics only: a logging failure must not cost the guild_left event.
function safeLog(log: () => void): void {
    try {
        log()
    } catch {
        // Nothing to do: the logger itself failed.
    }
}

async function countPlays(
    guildId: string,
    now: number,
): Promise<number | null> {
    try {
        // Retention trims track_history to 30 days on a schedule, so the
        // window is applied here too.
        return await getPrismaClient().trackHistory.count({
            where: {
                guildId,
                playedAt: { gte: new Date(now - PLAYS_WINDOW_MS) },
            },
        })
    } catch (error) {
        safeLog(() =>
            warnLog({
                message: 'Guild leave: play count failed',
                error,
                data: { guildId },
            }),
        )
        return null
    }
}

/**
 * What we know about a guild at the moment it removes the bot: how long it
 * stayed, how much it played and how its last session ended. Without DMs
 * this is the only answer to "why did they leave". Logged as "Guild left
 * context" and, for an external guild, written to activation_events
 * (kind guild_left). Never throws.
 */
export async function recordGuildLeaveContext(
    guild: LeaveGuild,
    now = Date.now(),
): Promise<GuildLeaveContext> {
    const hoursInGuild =
        typeof guild.joinedTimestamp === 'number'
            ? Math.max(0, Math.round((now - guild.joinedTimestamp) / 3_600_000))
            : null
    // Read before the await: a quick re-add could start a new session.
    const lastSessionEnd = lastSessionEndReason(guild.id) ?? 'none'
    const plays = await countPlays(guild.id, now)
    const context: GuildLeaveContext = { hoursInGuild, plays, lastSessionEnd }
    const external = !getInternalGuildIds().has(guild.id)
    safeLog(() =>
        infoLog({
            message: 'Guild left context',
            data: {
                guildId: guild.id,
                guildName: guild.name,
                external,
                ...context,
            },
        }),
    )
    if (external) {
        await recordActivationEvent(
            guild.id,
            'guild_left',
            formatLeaveReason(context),
        )
    }
    return context
}
