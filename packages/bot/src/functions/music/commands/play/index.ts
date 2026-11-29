import { SlashCommandBuilder } from '@discordjs/builders'
import {
    requireVoiceChannel,
    requireDJRoleInGuild,
} from '../../../../utils/command/commandValidations'
import type { CommandExecuteParams } from '../../../../types/CommandData'
import Command from '../../../../models/Command'
import { executePlayHandler } from './handlers/playHandler'
import type { GuildMember } from 'discord.js'
import { translatorForInteraction } from '../../../../i18n/translatorForInteraction'
import { asReplayInteraction } from '../../../../services/onboarding/playOnVoiceJoin'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('play')
        .setDescription(
            'Play music from YouTube, Spotify, or search for tracks',
        )
        .addStringOption((option) =>
            option
                .setName('query')
                .setDescription(
                    'Song name, artist, YouTube URL, or Spotify URL',
                )
                .setRequired(true),
        )
        .addStringOption((option) =>
            option
                .setName('provider')
                .setDescription('Music provider to search (default: spotify)')
                .addChoices(
                    { name: 'Spotify', value: 'spotify' },
                    { name: 'YouTube', value: 'youtube' },
                    { name: 'SoundCloud', value: 'soundcloud' },
                )
                .setRequired(false),
        ),
    category: 'music',
    execute: async (params: CommandExecuteParams): Promise<void> => {
        if (!params.interaction.guildId) {
            const { interactionReply } =
                await import('../../../../utils/general/interactionReply')
            const { createErrorEmbed } =
                await import('../../../../utils/general/embeds')
            await interactionReply({
                interaction: params.interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            'Error',
                            'This command can only be used in a server',
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        const onJoin = (): Promise<void> => replayOnVoiceJoin(params)
        if (!(await requireVoiceChannel(params.interaction, { onJoin }))) return
        if (!(await requireDJRoleInGuild(params.interaction, 'preceding')))
            return

        await executePlayHandler(params)
    },
})

/**
 * The /play a member sent from outside voice, run once they join a channel.
 * Same guards and handler as a fresh /play, through a view of the
 * interaction that posts a public follow-up instead of its spent reply.
 */
async function replayOnVoiceJoin(params: CommandExecuteParams): Promise<void> {
    const member = params.interaction.member as GuildMember | null
    const channelId = member?.voice?.channelId
    if (!channelId) return
    const t = await translatorForInteraction(params.interaction)
    const interaction = asReplayInteraction(
        params.interaction,
        t('music.errors.notInVoiceStarting', { channel: `<#${channelId}>` }),
    )
    if (!(await requireDJRoleInGuild(interaction, 'preceding'))) return
    await executePlayHandler({ ...params, interaction })
}
