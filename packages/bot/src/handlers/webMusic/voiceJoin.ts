import type { Guild, VoiceBasedChannel } from 'discord.js'
import type { Track } from 'discord-player'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import type { MusicCommand } from '@lucky/shared/services'
import type { CustomClient } from '../../types'
import { resolveGuildQueue } from '../../services/musicManagement/queueResolver'
import { queueLeaveOptionsFor } from '../../services/musicManagement/queueLeaveOptions'

// Shared by dashboard play and playlist import: with nothing playing, the bot
// joins the voice channel the person picked (or is in) and starts there.

/** The channel picked in the dashboard, else the one the requester is in. */
export function dashboardVoiceChannel(
    guild: Guild,
    voiceChannelId: string | undefined,
    userId: string,
): VoiceBasedChannel | null {
    if (voiceChannelId) {
        const picked = guild.channels.cache.get(voiceChannelId)
        return picked?.isVoiceBased() ? picked : null
    }
    return guild.voiceStates?.cache.get(userId)?.channel ?? null
}

export async function startInVoiceChannel(
    client: CustomClient,
    guild: Guild,
    channel: VoiceBasedChannel,
    cmd: MusicCommand,
    tracks: Track[],
): Promise<void> {
    const requestedBy = guild.members.cache.get(cmd.userId)?.user ?? null
    const vcMemberIds = Array.from(channel.members.values())
        .filter((m) => !m.user.bot)
        .map((m) => m.id)
    await client.player.play(channel, tracks[0], {
        nodeOptions: {
            metadata: { channel: null, requestedBy, vcMemberIds },
            selfDeaf: true,
            connectionTimeout: ENVIRONMENT_CONFIG.PLAYER.CONNECTION_TIMEOUT,
            ...(await queueLeaveOptionsFor(guild.id)),
        },
        requestedBy: requestedBy ?? undefined,
    })
    if (tracks.length === 1) return
    const queue = resolveGuildQueue(client, guild.id).queue
    for (const track of tracks.slice(1)) queue?.addTrack(track)
}
