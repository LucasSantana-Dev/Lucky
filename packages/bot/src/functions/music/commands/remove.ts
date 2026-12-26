import { discardReplacement } from '../../../handlers/player/replacementHealth'
import { recheckPrewarmHead } from '../../../handlers/player/prewarmIdentity'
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
    requireDJRoleHere,
} from '../../../utils/command/commandValidations'
import type { CommandExecuteParams } from '../../../types/CommandData'
import type { GuildQueue } from 'discord-player'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

/**
 * Validate remove position
 */
function validateRemovePosition(
    pos: number,
    queueSize: number,
): 'emptyQueue' | 'invalidPosition' | null {
    if (queueSize === 0) {
        return 'emptyQueue'
    }

    if (pos < 0 || pos >= queueSize) {
        return 'invalidPosition'
    }

    return null
}

/**
 * Remove track from queue
 */
function removeTrackFromQueue(queue: GuildQueue, pos: number): unknown {
    const tracks = queue.tracks.toArray()
    const removed = tracks[pos]
    queue.tracks.remove((_, i) => i === pos)
    if (removed) discardReplacement(queue, removed)
    recheckPrewarmHead(queue)
    return removed
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('remove')
        .setDescription('❌ Remove a song from the queue by number.')
        .addIntegerOption((option) =>
            option
                .setName('position')
                .setDescription('Position of the song in the queue (1 = next)')
                .setRequired(true),
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        if (!(await requireSameVoiceChannel(queue, interaction))) return
        if (!(await requireDJRoleHere(interaction))) return
        if (!(await requireQueue(queue, interaction))) return
        if (!(await requireCurrentTrack(queue, interaction))) return

        const t = await translatorForInteraction(interaction)
        const pos = interaction.options.getInteger('position', true) - 1
        const queueSize = queue?.tracks.size ?? 0

        const validationError = validateRemovePosition(pos, queueSize)
        if (validationError) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.common.error'),
                            t(`music.commands.remove.${validationError}`),
                        ),
                    ],
                },
            })
            return
        }

        if (!queue) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.common.error'),
                            t('music.commands.remove.noQueue'),
                        ),
                    ],
                },
            })
            return
        }
        const removed = removeTrackFromQueue(queue, pos)
        if (!removed) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.common.error'),
                            t('music.commands.remove.notFound'),
                        ),
                    ],
                },
            })
            return
        }

        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createSuccessEmbed(
                        t('music.commands.remove.title'),
                        t('music.commands.remove.description', {
                            title: (removed as { title: string }).title,
                            author: (removed as { author: string }).author,
                        }),
                    ),
                ],
            },
        })
    },
})
