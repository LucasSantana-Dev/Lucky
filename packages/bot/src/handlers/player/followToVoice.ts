import type { GuildQueue } from 'discord-player'
import type { VoiceBasedChannel } from 'discord.js'
import { infoLog } from '@lucky/shared/utils'
import { botJoinBlock } from '../../utils/command/botJoinBlock'
import { clearStatusBeforeLeaving } from './voiceChannelStatusService'

function hasPeople(channel: VoiceBasedChannel): boolean {
    return channel.members.some((member) => !member.user.bot)
}

/**
 * Brings a session left alone in one voice channel to the channel of the
 * member asking for a song. player.play() keeps an existing connection where
 * it is, so the song started for nobody and the member only read "added to
 * queue": for up to 30 s after everyone changed channel, and for as long as
 * 24/7 mode is on. A channel with people in it keeps the bot.
 *
 * Returns whether the bot is on its way.
 */
export async function followToVoice(
    queue: GuildQueue | null | undefined,
    target: VoiceBasedChannel,
): Promise<boolean> {
    const from = queue?.channel
    if (!queue || !from || from.id === target.id || hasPeople(from)) {
        return false
    }
    if (botJoinBlock(target, queue.guild.members.me)) return false

    await clearStatusBeforeLeaving(queue)
    const connection = queue.connection
    if (queue.deleted || !connection || hasPeople(from)) return false

    // Before the move: when Discord confirms it, discord-player looks at this
    // channel to drop the "everyone left" timer and to resume a session it
    // paused for being alone.
    queue.channel = target
    const sent = connection.rejoin({
        ...connection.joinConfig,
        channelId: target.id,
    })
    if (!sent) {
        queue.channel = from
        return false
    }
    infoLog({
        message: 'Left an empty voice channel to follow a member',
        data: {
            guildId: queue.guild.id,
            fromChannelId: from.id,
            channelId: target.id,
        },
    })
    return true
}
