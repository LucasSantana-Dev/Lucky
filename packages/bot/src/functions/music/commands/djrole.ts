import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createEmbed,
    createErrorEmbed,
    createSuccessEmbed,
} from '../../../utils/general/embeds'
import { guildSettingsService } from '@lucky/shared/services'
import { requireGuild } from '../../../utils/command/commandValidations'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { assertDefined } from '@lucky/shared/utils/guards'
import { MessageFlags, PermissionFlagsBits } from 'discord.js'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('djrole')
        .setDescription('🎧 Choose who controls the music: a DJ role.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
            sub
                .setName('set')
                .setDescription(
                    'Only this role (and server managers) control the music',
                )
                .addRoleOption((opt) =>
                    opt
                        .setName('role')
                        .setDescription('The DJ role')
                        .setRequired(true),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('clear')
                .setDescription(
                    'Let everyone in voice control the music again',
                ),
        )
        .addSubcommand((sub) =>
            sub.setName('show').setDescription('Show the current DJ role'),
        ),
    category: 'music',
    execute: async ({ interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        const guildId = assertDefined(
            interaction.guildId,
            'Guild ID required after requireGuild check',
        )
        const sub = interaction.options.getSubcommand()

        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
        const t = await translatorForInteraction(interaction)

        if (sub === 'set') {
            const role = interaction.options.getRole('role', true)
            const persisted = await guildSettingsService.setGuildSettings(
                guildId,
                {
                    djRoleId: role.id,
                },
            )
            if (!persisted) {
                await interactionReply({
                    interaction,
                    content: {
                        embeds: [
                            createErrorEmbed(
                                t('music.common.error'),
                                t('music.commands.djrole.setFailed'),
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
                            t('music.commands.djrole.setTitle'),
                            t('music.commands.djrole.set', {
                                role: `<@&${role.id}>`,
                            }),
                        ),
                    ],
                },
            })
        } else if (sub === 'clear') {
            // null clears the column; undefined would be omitted and leave the old role.
            const persisted = await guildSettingsService.setGuildSettings(
                guildId,
                {
                    djRoleId: null,
                },
            )
            if (!persisted) {
                await interactionReply({
                    interaction,
                    content: {
                        embeds: [
                            createErrorEmbed(
                                t('music.common.error'),
                                t('music.commands.djrole.clearFailed'),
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
                            t('music.commands.djrole.clearTitle'),
                            t('music.commands.djrole.clear'),
                        ),
                    ],
                },
            })
        } else {
            const settings =
                await guildSettingsService.getGuildSettings(guildId)
            const djRoleId = settings?.djRoleId
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createEmbed({
                            title: t('music.commands.djrole.showTitle'),
                            description: djRoleId
                                ? t('music.commands.djrole.showSet', {
                                      role: `<@&${djRoleId}>`,
                                  })
                                : t('music.commands.djrole.showNone'),
                            timestamp: true,
                        }),
                    ],
                },
            })
        }
    },
})
