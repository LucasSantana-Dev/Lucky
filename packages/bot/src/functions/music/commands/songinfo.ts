import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    buildTrackEmbed,
    playerTrackToData,
} from '../../../utils/general/responseEmbeds'
import type { CommandExecuteParams } from '../../../types/CommandData'
import {
    requireQueue,
    requireCurrentTrack,
} from '../../../utils/command/commandValidations'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('songinfo')
        .setDescription(
            '🎶 Mostra informações da música que está tocando agora.',
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        const guildId = interaction.guildId ?? ''
        const { queue } = resolveGuildQueue(client, guildId)
        if (!(await requireQueue(queue, interaction))) return
        if (!(await requireCurrentTrack(queue, interaction))) return

        // Locale lookup can outlive the track or even the queue. Read the
        // track and progress together after the last asynchronous lookup.
        const t = await translatorForInteraction(interaction)
        const active = queue?.deleted
            ? resolveGuildQueue(client, guildId).queue
            : queue
        if (!active || active.deleted) {
            await requireQueue(null, interaction)
            return
        }
        const track = active.currentTrack
        if (!track) {
            await requireCurrentTrack(active, interaction)
            return
        }
        const trackData = playerTrackToData(track)
        const progressBar =
            active.node.createProgressBar({ length: 18, timecodes: true }) ??
            null
        const embed = buildTrackEmbed(
            trackData,
            'playing',
            {
                tag: interaction.user.username,
                // Bound: discord.js reads `this.avatarURL` inside it.
                displayAvatarURL: (options) =>
                    interaction.user.displayAvatarURL(options),
            },
            { progressBar, t },
        )

        await interactionReply({
            interaction,
            content: { embeds: [embed] },
        })
    },
})
