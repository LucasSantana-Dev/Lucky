import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createInfoEmbed,
    createSuccessEmbed,
    createWarningEmbed,
} from '../../../utils/general/embeds'
import type { CommandExecuteParams } from '../../../types/CommandData'
import {
    requireGuild,
    requireMusicManager,
} from '../../../utils/command/commandValidations'
import { featureToggleService } from '@lucky/shared/services'
import { collaborativePlaylistService } from '../../../services/musicRecommendation/collaborativePlaylist'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('playlist')
        .setDescription('📚 Playlist collaboration controls')
        .addSubcommand((subcommand) =>
            subcommand
                .setName('collaborative')
                .setDescription('Manage collaborative queue mode')
                .addStringOption((option) =>
                    option
                        .setName('action')
                        .setDescription('Action to perform')
                        .setRequired(true)
                        .addChoices(
                            { name: 'Enable', value: 'enable' },
                            { name: 'Disable', value: 'disable' },
                            { name: 'Status', value: 'status' },
                            { name: 'Reset contributions', value: 'reset' },
                        ),
                )
                .addIntegerOption((option) =>
                    option
                        .setName('per_user_limit')
                        .setDescription(
                            'Max tracks per user while collaborative mode is enabled',
                        )
                        .setRequired(false)
                        .setMinValue(1)
                        .setMaxValue(25),
                ),
        ),
    category: 'music',
    execute: async ({ interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return

        const guildId = interaction.guildId
        if (!guildId) return

        const action = interaction.options.getString('action', true)
        const limit = interaction.options.getInteger('per_user_limit')

        if (action === 'status') {
            const state = collaborativePlaylistService.getState(guildId)
            const contributions = Object.entries(state.contributions)
                .map(([userId, count]) => `• <@${userId}>: ${count}`)
                .join('\n')

            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createInfoEmbed(
                            'Collaborative playlist status',
                            `Enabled: ${state.enabled ? 'yes' : 'no'}\nPer-user limit: ${state.perUserLimit}\nContributions:\n${contributions || 'No contributions yet.'}`,
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        // Status is read-only; the rest change a limit that applies to
        // everyone else, so they need the DJ role or Manage Server (#3269).
        if (!(await requireMusicManager(interaction, guildId))) return

        if (action === 'reset') {
            collaborativePlaylistService.resetContributions(guildId)
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createWarningEmbed(
                            'Contributions reset',
                            'Collaborative playlist contribution counters were reset.',
                        ),
                    ],
                },
            })
            return
        }

        if (action === 'enable') {
            // Only turning it on is gated: with the flag off a server that
            // already had it on can still check, reset and disable it.
            const allowed = await featureToggleService.isEnabled(
                'COLLABORATIVE_PLAYLIST',
                { guildId, userId: interaction.user.id },
            )
            if (!allowed) {
                const t = await translatorForInteraction(interaction)
                await interactionReply({
                    interaction,
                    content: {
                        content: t('general.errors.featureDisabled'),
                        ephemeral: true,
                    },
                })
                return
            }
            const state = collaborativePlaylistService.setMode(
                guildId,
                true,
                limit ?? undefined,
            )
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createSuccessEmbed(
                            'Collaborative mode enabled',
                            `Per-user queue contribution limit set to ${state.perUserLimit}.`,
                        ),
                    ],
                },
            })
            return
        }

        collaborativePlaylistService.setMode(guildId, false)
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createWarningEmbed(
                        'Collaborative mode disabled',
                        'Per-user queue contribution limits are no longer enforced.',
                    ),
                ],
            },
        })
    },
})
