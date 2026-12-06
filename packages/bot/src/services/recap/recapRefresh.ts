import { MessageFlags, type Message } from 'discord.js'
import { redisClient } from '@lucky/shared/services'
import { errorLog, getPrismaClient, infoLog } from '@lucky/shared/utils'
import { RECAP_MIX_BUTTON_ID } from '../../functions/music/recapMixButton'

/**
 * The week whose recaps went out in the old single-embed layout before the
 * new one shipped (owner request, 6/12): each is rewritten once in place, in
 * the new layout, and gets the second message.
 */
export const REFRESH_BOUNDARY = '2026-12-06T18:00:00.000Z'
/** The rewrite only makes sense while that week's recap is the latest. */
const REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
const CLAIM_PREFIX = 'recap_refresh:'

export type RefreshOutcome =
    'refreshed' | 'not_found' | 'not_in_cache' | 'channel_unusable' | 'failed'

/**
 * A recap in the old layout: the bot's, after the boundary, embeds and the
 * mix button, no Components V2 yet.
 */
export function isOldLayoutRecap(
    message: Pick<
        Message,
        'author' | 'createdTimestamp' | 'flags' | 'embeds'
    > & {
        components: unknown[]
    },
    botId: string,
    boundary: Date,
): boolean {
    if (message.author.id !== botId) return false
    if (message.createdTimestamp < boundary.getTime()) return false
    if (message.flags.has(MessageFlags.IsComponentsV2)) return false
    if (message.embeds.length === 0) return false
    return message.components.some((row) =>
        (
            (row as { components?: Array<{ customId?: string | null }> })
                .components ?? []
        ).some((c) => c.customId === RECAP_MIX_BUTTON_ID),
    )
}

/** Guilds that got this week's recap, with their recap channel. */
async function postedGuilds(
    boundary: Date,
): Promise<Array<{ guildId: string; channelId: string }>> {
    const prisma = getPrismaClient()
    const rows = await prisma.activationEvent.findMany({
        where: {
            kind: 'recap_posted',
            reason: 'week',
            occurredAt: { gte: boundary },
        },
        select: { guildDiscordId: true },
    })
    const ids = [...new Set(rows.map((r) => r.guildDiscordId))]
    if (ids.length === 0) return []
    const settings = await prisma.guildSettings.findMany({
        where: { guildId: { in: ids }, recapChannelId: { not: null } },
        select: { guildId: true, recapChannelId: true },
    })
    return settings.map((s) => ({
        guildId: s.guildId,
        channelId: s.recapChannelId as string,
    }))
}

/**
 * Rewrites the boundary's old-layout recaps once each. Needs Redis: the claim
 * there is what keeps a restart or a second bot process from sending the
 * second message twice, so without it nothing runs and the next tick retries.
 */
export async function refreshOldLayout(
    boundary: Date,
    now: Date,
    rebuild: (guildId: string, channelId: string) => Promise<RefreshOutcome>,
): Promise<boolean> {
    if (boundary.toISOString() !== REFRESH_BOUNDARY) return true
    if (now.getTime() - boundary.getTime() > REFRESH_WINDOW_MS) return true
    if (!redisClient.isHealthy()) return false
    const outcomes: Partial<Record<RefreshOutcome | 'claimed', number>> = {}
    for (const { guildId, channelId } of await postedGuilds(boundary)) {
        const claimed = await redisClient.setNxPx(
            `${CLAIM_PREFIX}${boundary.getTime()}:${guildId}`,
            now.toISOString(),
            REFRESH_WINDOW_MS,
        )
        if (!claimed) {
            outcomes.claimed = (outcomes.claimed ?? 0) + 1
            continue
        }
        const outcome = await rebuild(guildId, channelId).catch(
            (error: unknown) => {
                errorLog({
                    message: 'recap: refresh failed',
                    error,
                    data: { guildId },
                })
                return 'failed' as const
            },
        )
        outcomes[outcome] = (outcomes[outcome] ?? 0) + 1
    }
    infoLog({
        message: 'recap: old layout refreshed',
        data: { boundary: boundary.toISOString(), outcomes },
    })
    return true
}
