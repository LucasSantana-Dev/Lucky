import {
    ChannelType,
    PermissionFlagsBits,
    type GuildMember,
    type VoiceBasedChannel,
} from 'discord.js'

export type BotJoinBlock = 'missing_permissions' | 'full'

/**
 * Why Discord would not let the bot into a voice channel, or null when it
 * would. Discord does not answer such a join with an error: the connection
 * stays in "signalling", the command says the song is coming and nobody hears
 * anything. So ask before joining.
 */
export function botJoinBlock(
    channel: VoiceBasedChannel,
    me: GuildMember | null | undefined,
): BotJoinBlock | null {
    if (!me || me.voice?.channelId === channel.id) return null
    const permissions = channel.permissionsFor(me)
    if (!permissions) return null
    const needed = [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
    ]
    // On a stage the bot asks to speak after joining (stageSpeaker.ts).
    if (channel.type !== ChannelType.GuildStageVoice) {
        needed.push(PermissionFlagsBits.Speak)
    }
    if (!permissions.has(needed)) return 'missing_permissions'
    // Move Members (and Administrator) goes past the user limit.
    if (channel.full && !permissions.has(PermissionFlagsBits.MoveMembers)) {
        return 'full'
    }
    return null
}
