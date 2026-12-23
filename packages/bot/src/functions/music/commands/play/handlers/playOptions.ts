import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import type { PlayerNodeInitializerOptions } from 'discord-player'
import type { ChatInputCommandInteraction, VoiceBasedChannel } from 'discord.js'
import type { CustomClient } from '../../../../../types'
import { queueLeaveOptionsFor } from '../../../../../services/musicManagement/queueLeaveOptions'

type PlayRequestOptions = Required<
    Pick<PlayerNodeInitializerOptions<unknown>, 'nodeOptions' | 'requestedBy'>
>

/**
 * What every /play style command hands to player.play(). Without nodeOptions
 * discord-player creates the queue with its own defaults: no channel for the
 * player panel, and both leave cooldowns at 0, so the bot goes away the moment
 * the call empties or the song ends.
 *
 * nodeOptions only matter when play() creates the queue, but a queue seen
 * before can be deleted while the search runs, so always pass them and read
 * the guild's 24/7 setting now.
 */
export async function playRequestOptions(
    client: CustomClient,
    interaction: ChatInputCommandInteraction,
    guildId: string,
    voiceChannel: VoiceBasedChannel,
): Promise<PlayRequestOptions> {
    const vcMemberIds = voiceChannel.members
        ? Array.from(voiceChannel.members.values())
              .filter((m) => m.id !== client.user?.id)
              .map((m) => m.id)
        : []
    return {
        nodeOptions: {
            metadata: {
                channel: interaction.channel,
                requestedBy: interaction.user,
                vcMemberIds,
            },
            connectionTimeout: ENVIRONMENT_CONFIG.PLAYER.CONNECTION_TIMEOUT,
            ...(await queueLeaveOptionsFor(guildId)),
        },
        requestedBy: interaction.user,
    }
}
