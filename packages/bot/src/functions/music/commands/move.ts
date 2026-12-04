import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createErrorEmbed,
    createSuccessEmbed,
} from '../../../utils/general/embeds'
import {
    requireGuild,
    requireQueue,
    requireCurrentTrack,
    requireSameVoiceChannel,
    requireDJRoleInGuild,
} from '../../../utils/command/commandValidations'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { moveTrackInQueue } from '../../../services/musicManagement/queueEditOps'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('move')
        .setDescription('🔀 Move a song to another position in the queue.')
        .addIntegerOption((option) =>
            option
                .setName('from')
                .setDescription('Current position (1 = next)')
                .setMinValue(1)
                .setRequired(true),
        )
        .addIntegerOption((option) =>
            option
                .setName('to')
                .setDescription('New position (1 = next)')
                .setMinValue(1)
                .setRequired(true),
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        if (!(await requireSameVoiceChannel(queue, interaction))) return
        if (!(await requireDJRoleInGuild(interaction, 'requireGuild'))) return
        if (!(await requireQueue(queue, interaction))) return
        if (!(await requireCurrentTrack(queue, interaction))) return
        if (!queue) return

        const t = await translatorForInteraction(interaction)
        const reply = (embed: ReturnType<typeof createErrorEmbed>) =>
            interactionReply({ interaction, content: { embeds: [embed] } })

        const from = interaction.options.getInteger('from', true) - 1
        const to = interaction.options.getInteger('to', true) - 1
        const size = queue.tracks.size

        if (size === 0) {
            await reply(
                createErrorEmbed(
                    t('music.common.error'),
                    t('music.commands.move.emptyQueue'),
                ),
            )
            return
        }
        if (from < 0 || from >= size || to < 0 || to >= size) {
            await reply(
                createErrorEmbed(
                    t('music.common.error'),
                    t('music.commands.move.invalidPosition', { size }),
                ),
            )
            return
        }
        if (from === to) {
            await reply(
                createErrorEmbed(
                    t('music.common.error'),
                    t('music.commands.move.samePosition', {
                        position: to + 1,
                    }),
                ),
            )
            return
        }

        const moved = await moveTrackInQueue(queue, from, to)
        if (!moved) {
            await reply(
                createErrorEmbed(
                    t('music.common.error'),
                    t('music.commands.move.failed'),
                ),
            )
            return
        }

        await reply(
            createSuccessEmbed(
                t('music.commands.move.title'),
                t('music.commands.move.description', {
                    title: moved.title,
                    position: to + 1,
                }),
            ),
        )
    },
})
