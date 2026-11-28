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
    requireSameVoiceChannel,
} from '../../../utils/command/commandValidations'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'
import {
    moveNowPlayingPanel,
    type MovePanelResult,
} from '../../../handlers/player/nowPlayingDisplay'
import { isAutoplayTrack } from '../../../handlers/player/autoplayOutcomeTracking'

const PANEL_CHANNEL_TYPES = new Set<ChannelType>([
    ChannelType.GuildText,
    ChannelType.GuildAnnouncement,
    ChannelType.GuildVoice,
    ChannelType.GuildStageVoice,
    ChannelType.PublicThread,
    ChannelType.PrivateThread,
    ChannelType.AnnouncementThread,
])

const RESULT_KEYS: Record<MovePanelResult, string> = {
    posted: 'music.control.posted',
    no_access: 'music.control.noAccess',
    no_track: 'music.control.nothingPlaying',
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('control')
        .setDescription('🎛️ Bring the music controls to this channel'),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        // It moves where the panel lives, like other queue-changing commands.
        if (!(await requireSameVoiceChannel(queue, interaction))) return
        if (!(await requireCurrentTrack(queue, interaction)) || !queue) return

        // Before the translator, which can hit the database: fetching,
        // editing and posting can pass Discord's 3 s reply window.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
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

        try {
            const result = await moveNowPlayingPanel(
                queue,
                channel as NonNullable<QueueMetadata['channel']>,
                (track) => isAutoplayTrack(track, client.user?.id),
            )
            infoLog({
                message: 'control: panel moved',
                data: { guildId: interaction.guildId, result },
            })
            const key = RESULT_KEYS[result]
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
