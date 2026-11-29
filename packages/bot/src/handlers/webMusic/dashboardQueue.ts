import type { Guild, VoiceBasedChannel } from 'discord.js'
import type { GuildQueue } from 'discord-player'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import type { MusicCommand } from '@lucky/shared/services'
import { warnLog } from '@lucky/shared/utils'
import type { CustomClient } from '../../types'
import { resolveGuildQueue } from '../../services/musicManagement/queueResolver'
import { queueLeaveOptionsFor } from '../../services/musicManagement/queueLeaveOptions'

export const NOT_IN_VOICE_ERROR =
    'Join a voice channel in Discord, then try again.'
export const JOIN_FAILED_ERROR =
    'Could not join your voice channel. Check the bot can connect there.'

/**
 * The guild's queue, or a new one connected to the requester's voice
 * channel, so a dashboard play works without starting from Discord first.
 */
export async function ensureDashboardQueue(
    client: CustomClient,
    guild: Guild,
    cmd: MusicCommand,
): Promise<{ queue: GuildQueue } | { error: string }> {
    const existing = resolveGuildQueue(client, cmd.guildId).queue
    if (existing) return { queue: existing }

    const voiceChannel = requesterVoiceChannel(guild, cmd)
    if (!voiceChannel) return { error: NOT_IN_VOICE_ERROR }
    try {
        return { queue: await createQueue(client, guild, voiceChannel, cmd) }
    } catch (error) {
        warnLog({
            message: 'Dashboard play could not join the voice channel',
            data: { guildId: guild.id, error: String(error) },
        })
        return { error: JOIN_FAILED_ERROR }
    }
}

/** The channel the dashboard picked, or the one the requester is in now. */
function requesterVoiceChannel(
    guild: Guild,
    cmd: MusicCommand,
): VoiceBasedChannel | null {
    const picked = cmd.data?.voiceChannelId as string | undefined
    const id = picked ?? guild.voiceStates.cache.get(cmd.userId)?.channelId
    const channel = id ? guild.channels.cache.get(id) : undefined
    return channel?.isVoiceBased() ? channel : null
}

// Same node options as /play. Now-playing goes to the voice channel's chat,
// since a dashboard request has no text channel of its own.
async function createQueue(
    client: CustomClient,
    guild: Guild,
    voiceChannel: VoiceBasedChannel,
    cmd: MusicCommand,
): Promise<GuildQueue> {
    const vcMemberIds = Array.from(voiceChannel.members.values())
        .filter((m) => m.id !== client.user?.id)
        .map((m) => m.id)
    const queue = client.player.nodes.create(guild, {
        metadata: {
            channel: voiceChannel,
            requestedBy: guild.members.cache.get(cmd.userId)?.user ?? null,
            vcMemberIds,
        },
        connectionTimeout: ENVIRONMENT_CONFIG.PLAYER.CONNECTION_TIMEOUT,
        ...(await queueLeaveOptionsFor(guild.id)),
    })
    try {
        if (!queue.connection) await queue.connect(voiceChannel)
    } catch (error) {
        queue.delete()
        throw error
    }
    return queue
}
