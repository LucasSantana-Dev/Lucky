import { SlashCommandBuilder } from '@discordjs/builders'
import { ChannelType, MessageFlags } from 'discord.js'
import { errorLog, infoLog } from '@lucky/shared/utils'
import Command from '../../../models/Command'
import type { CommandExecuteParams } from '../../../types/CommandData'
import type { QueueMetadata } from '../../../types/QueueMetadata'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    requireCurrentTrack,
    requireGuild,
} from '../../../utils/command/commandValidations'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'
import { moveNowPlayingPanel } from '../../../handlers/player/nowPlayingDisplay'
import { isAutoplayTrack } from '../../../handlers/player/autoplayOutcomeTracking'

const PANEL_CHANNEL_TYPES = new Set<ChannelType>([
    ChannelType.GuildText,
    ChannelType.GuildAnnouncement,
    ChannelType.GuildVoice,
    ChannelType.PublicThread,
    ChannelType.PrivateThread,
])

export default new Command({
    data: new SlashCommandBuilder()
        .setName('control')
        .setDescription('🎛️ Bring the music controls to this channel'),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        if (!(await requireCurrentTrack(queue, interaction)) || !queue) return

        const t = await translatorForInteraction(interaction)
        const channel = interaction.channel
        if (!channel || !PANEL_CHANNEL_TYPES.has(channel.type)) {
            await interactionReply({
                interaction,
                content: {
                    content: t('music.control.wrongChannel'),
                    ephemeral: true,
                },
            })
            return
        }

        // Fetching, editing and posting can pass Discord's 3 s reply window.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
        const track = queue.currentTrack
        try {
            const result = await moveNowPlayingPanel(
                queue,
                channel as NonNullable<QueueMetadata['channel']>,
                track ? isAutoplayTrack(track, client.user?.id) : false,
            )
            infoLog({
                message: 'control: panel moved',
                data: { guildId: interaction.guildId, result },
            })
            const key =
                result === 'posted'
                    ? 'music.control.posted'
                    : result === 'no_access'
                      ? 'music.control.noAccess'
                      : 'music.control.nothingPlaying'
            await interactionReply({
                interaction,
                content: { content: t(key), ephemeral: true },
            })
        } catch (error) {
            errorLog({ message: 'control: failed to move panel', error })
            await interactionReply({
                interaction,
                content: {
                    content: t('music.control.failed'),
                    ephemeral: true,
                },
            })
        }
    },
})
