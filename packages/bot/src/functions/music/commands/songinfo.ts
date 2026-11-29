import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { assertDefined } from '@lucky/shared/utils/guards'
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
        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        const track = queue?.currentTrack

        if (!(await requireQueue(queue, interaction))) return
        if (!(await requireCurrentTrack(queue, interaction))) return

        const trackData = playerTrackToData(
            assertDefined(
                track,
                'track present after requireCurrentTrack guard',
            ),
        )
        const progressBar =
            queue?.node.createProgressBar({ length: 18, timecodes: true }) ??
            null
        const t = await translatorForInteraction(interaction)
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
