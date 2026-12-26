import {
    PermissionFlagsBits,
    type Client,
    type Guild,
    type SendableChannels,
} from 'discord.js'
import { redisClient } from '@lucky/shared/services'
import { getPrismaClient } from '@lucky/shared/utils'
import { resolveGuildQueue } from '../musicManagement/queueResolver'
import { musicSessionSnapshotService } from '../musicRecommendation/sessionSnapshots'
import { hasPendingPlayInGuild } from '../onboarding/playOnVoiceJoin'
import type { CustomClient } from '../../types'

/**
 * An unclicked offer loses its button after this, so a stale offer cannot
 * start a playlist hours later. Edited, never deleted: deleting messages is a
 * gated destructive interaction here.
 */
export const OFFER_TTL_MS = 15 * 60 * 1000

export type OfferOutcome =
    | 'sent'
    | 'not_a_join'
    | 'bot_busy'
    | 'left_voice'
    | 'pending_play'
    | 'resume_offered'
    | 'recap_off'
    | 'not_enough_tracks'
    | 'already_offered'
    | 'no_channel'
    | 'failed'

/**
 * How often a guild gets one kind of offer. The memory map is the only cap
 * when Redis is down, and a cheap first check when it is up. A restart forgets
 * it; Redis does not.
 */
export type OfferCap = {
    claimed: Map<string, number>
    prefix: string
    ttlMs: number
}

export function recentlyIn(
    map: Map<string, number>,
    guildId: string,
    now: number,
    windowMs: number,
): boolean {
    const at = map.get(guildId)
    return at !== undefined && now - at < windowMs
}

/** Claims the guild's single offer of the period; false when it was used. */
export async function claimCappedOffer(
    cap: OfferCap,
    guildId: string,
    now: number,
): Promise<boolean> {
    if (recentlyIn(cap.claimed, guildId, now, cap.ttlMs)) return false
    if (redisClient.isHealthy()) {
        const key = `${cap.prefix}${guildId}`
        const claimed = await redisClient.setNxPx(key, String(now), cap.ttlMs)
        // setNxPx is false both for "already claimed" and for a failed
        // command. Only a key that is really there means the offer is used.
        if (!claimed && (await redisClient.get(key))) {
            cap.claimed.set(guildId, now)
            return false
        }
    }
    cap.claimed.set(guildId, now)
    return true
}

/** Gives the offer back when it could not be posted. */
export async function releaseCappedOffer(
    cap: OfferCap,
    guildId: string,
): Promise<void> {
    cap.claimed.delete(guildId)
    if (redisClient.isHealthy()) {
        await redisClient.del(`${cap.prefix}${guildId}`)
    }
}

export function botIsIdle(client: Client, guild: Guild): boolean {
    if (guild.members.me?.voice?.channelId) return false
    const { queue } = resolveGuildQueue(client as CustomClient, guild.id)
    return !queue || queue.deleted || (!queue.currentTrack && queue.isEmpty())
}

/** Whether the call is still waiting for music; null means it is. */
export function voiceBlocker(
    client: Client,
    guild: Guild,
    memberId: string,
): OfferOutcome | null {
    if (!guild.members.cache.get(memberId)?.voice?.channelId) {
        return 'left_voice'
    }
    if (!botIsIdle(client, guild)) return 'bot_busy'
    if (hasPendingPlayInGuild(guild.id)) return 'pending_play'
    return null
}

/**
 * Offers go to the recap channel: it is where the guild uses the bot, and a
 * guild that turned the recap off gets none. Never while a "continue where you
 * left off" button is waiting.
 */
export async function offerChannelId(
    guildId: string,
): Promise<{ channelId: string } | 'recap_off' | 'resume_offered'> {
    const settings = await getPrismaClient().guildSettings.findUnique({
        where: { guildId },
        select: { recapChannelId: true },
    })
    const channelId = settings?.recapChannelId
    if (!channelId) return 'recap_off'
    if (await musicSessionSnapshotService.getSnapshot(guildId)) {
        return 'resume_offered'
    }
    return { channelId }
}

/**
 * Check the bot's channel permissions before claiming the offer. isSendable
 * only tests the channel type. Attach Files is optional for the image card;
 * a guild that can receive an embed can still get the text tracklist.
 */
export function resolveOfferChannel(
    guild: Guild,
    channelId: string,
): { channel: SendableChannels; canAttach: boolean } | null {
    const channel = guild.channels.cache.get(channelId)
    const me = guild.members.me
    if (!channel?.isSendable() || !me) return null
    const permissions = channel.permissionsFor(me)
    const sendPermission = channel.isThread()
        ? PermissionFlagsBits.SendMessagesInThreads
        : PermissionFlagsBits.SendMessages
    if (
        !permissions?.has([
            PermissionFlagsBits.ViewChannel,
            sendPermission,
            PermissionFlagsBits.EmbedLinks,
        ])
    ) {
        return null
    }
    return {
        channel,
        canAttach: permissions.has(PermissionFlagsBits.AttachFiles),
    }
}
