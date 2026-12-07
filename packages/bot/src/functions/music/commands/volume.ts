import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createErrorEmbed,
    createSuccessEmbed,
} from '../../../utils/general/embeds'
import type { CommandExecuteParams } from '../../../types/CommandData'
import type { ChatInputCommandInteraction } from 'discord.js'
import type { GuildQueue } from 'discord-player'
import {
    requireGuild,
    requireQueue,
    requireCurrentTrack,
    requireIsPlaying,
    requireDJRoleInGuild,
    requireSameVoiceChannel,
} from '../../../utils/command/commandValidations'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { setChosenVolume } from '../../../handlers/player/transitionFade'
import { chosenVolume } from '../../../handlers/player/chosenVolume'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

/**
 * Validate volume value
 */
function isVolumeOutOfRange(value: number | null): boolean {
    return value !== null && (value < 1 || value > 200)
}

/**
 * Show current volume
 */
async function showCurrentVolume(
    queue: { guild: { id: string } } | null,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            embeds: [
                createSuccessEmbed(
                    t('music.commands.volume.currentTitle'),
                    t('music.commands.volume.current', {
                        // node.volume holds the fade's current step, not the chosen level.
                        value: queue ? chosenVolume(queue.guild.id) : 100,
                    }),
                ),
            ],
        },
    })
}

/**
 * Set volume and show confirmation
 */
async function setVolume(
    queue: GuildQueue,
    value: number,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    setChosenVolume(queue, value)
    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            embeds: [
                createSuccessEmbed(
                    t('music.commands.volume.changedTitle'),
                    t('music.commands.volume.changed', { value }),
                ),
            ],
        },
    })
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('volume')
        .setDescription('🔊 Set or show the playback volume.')
        .addIntegerOption((option) =>
            option.setName('value').setDescription('Volume (1-200)'),
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        if (!(await requireDJRoleInGuild(interaction, 'requireGuild'))) return

        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        if (!(await requireSameVoiceChannel(queue, interaction))) return
        if (!(await requireQueue(queue, interaction))) return

        if (!(await requireCurrentTrack(queue, interaction))) return
        if (!(await requireIsPlaying(queue, interaction))) return

        const value = interaction.options.getInteger('value')
        if (isVolumeOutOfRange(value)) {
            const t = await translatorForInteraction(interaction)
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.common.error'),
                            t('music.commands.volume.outOfRange'),
                        ),
                    ],
                },
            })
            return
        }

        if (value === null) {
            await showCurrentVolume(queue ?? null, interaction)
        } else {
            if (queue) {
                await setVolume(queue, value, interaction)
            }
        }
    },
})
