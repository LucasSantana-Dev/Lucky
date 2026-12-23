import { MessageFlags, SlashCommandBuilder } from 'discord.js'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import { createErrorEmbed } from '../../../utils/general/embeds'
import { errorLog } from '@lucky/shared/utils'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import {
    requireDJRoleHere,
    requireSameVoiceChannel,
} from '../../../utils/command/commandValidations'
import {
    handleSkipAutoplayTrack,
    handleClearAutoplayTracks,
    handleAutoplayStatus,
} from './autoplay/queueHandlers'
import {
    handleAutoplayMode,
    handleAutoplayGenre,
    handleAutoplayAnalytics,
    handleAutoplaySertanejo,
} from './autoplay/settingsHandlers'
import { handleAutoplayToggle } from './autoplay/toggleHandlers'
import { handleAutoplayArtist } from './autoplay/artistHandlers'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('autoplay')
        .setDescription('🔄 Manage autoplay tracks in the queue')
        .addSubcommand((subcommand) =>
            subcommand
                .setName('on')
                .setDescription('Turn autoplay on in this server'),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('off')
                .setDescription(
                    'Turn autoplay off in this server and drop its queued songs',
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('skip')
                .setDescription(
                    'Skip the first autoplay track and replenish queue',
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('clear')
                .setDescription(
                    'Remove all autoplay tracks and replenish queue',
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('status')
                .setDescription('Show autoplay queue status'),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('analytics')
                .setDescription('Show autoplay stats and top artists'),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('mode')
                .setDescription('Get or set autoplay recommendation mode')
                .addStringOption((opt) =>
                    opt
                        .setName('mode')
                        .setDescription(
                            'similar (default) | discover | popular',
                        )
                        .addChoices(
                            {
                                name: "🎵 Similar — music like what's playing",
                                value: 'similar',
                            },
                            {
                                name: '🔭 Discover — prioritize new artists',
                                value: 'discover',
                            },
                            {
                                name: '🔥 Popular — favour your liked tracks',
                                value: 'popular',
                            },
                        )
                        .setRequired(false),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('sertanejo')
                .setDescription('Get or set sertanejo veto for this guild')
                .addBooleanOption((opt) =>
                    opt
                        .setName('block')
                        .setDescription(
                            'Block sertanejo candidates (true) or allow them (false)',
                        )
                        .setRequired(false),
                ),
        )
        .addSubcommandGroup((group) =>
            group
                .setName('genre')
                .setDescription('Configure autoplay genres and moods')
                .addSubcommand((sub) =>
                    sub
                        .setName('add')
                        .setDescription('Add a genre to autoplay (max 5)')
                        .addStringOption((opt) =>
                            opt
                                .setName('tag')
                                .setDescription(
                                    'Genre/mood tag (e.g., rock, indie, chillhop)',
                                )
                                .setRequired(true),
                        ),
                )
                .addSubcommand((sub) =>
                    sub
                        .setName('remove')
                        .setDescription('Remove a genre from autoplay')
                        .addStringOption((opt) =>
                            opt
                                .setName('tag')
                                .setDescription('Genre/mood tag to remove')
                                .setRequired(true),
                        ),
                )
                .addSubcommand((sub) =>
                    sub
                        .setName('list')
                        .setDescription('Show all configured autoplay genres'),
                )
                .addSubcommand((sub) =>
                    sub.setName('clear').setDescription('Remove all genres'),
                ),
        )
        .addSubcommandGroup((group) =>
            group
                .setName('artist')
                .setDescription('Manage artist preferences for autoplay')
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName('prefer')
                        .setDescription('Mark an artist as preferred')
                        .addStringOption((opt) =>
                            opt
                                .setName('artist')
                                .setDescription('Artist name')
                                .setRequired(true),
                        ),
                )
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName('block')
                        .setDescription('Block an artist from appearing')
                        .addStringOption((opt) =>
                            opt
                                .setName('artist')
                                .setDescription('Artist name')
                                .setRequired(true),
                        ),
                )
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName('list')
                        .setDescription(
                            'Show your preferred and blocked artists',
                        ),
                )
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName('remove')
                        .setDescription('Remove artist preference')
                        .addStringOption((opt) =>
                            opt
                                .setName('artist')
                                .setDescription('Artist name')
                                .setRequired(true),
                        ),
                ),
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        const guildId = interaction.guildId
        if (!guildId) return

        const { queue } = resolveGuildQueue(client, guildId)

        try {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral })
        } catch (error) {
            const isUnknownInteraction =
                typeof error === 'object' &&
                error !== null &&
                'code' in error &&
                (error as { code?: number }).code === 10062
            if (isUnknownInteraction) return
            throw error
        }

        const t = await translatorForInteraction(interaction)
        try {
            const subcommandGroup =
                interaction.options.getSubcommandGroup(false)
            const subcommand = interaction.options.getSubcommand(false)

            if (subcommandGroup === 'genre') {
                await handleAutoplayGenre(interaction, subcommand)
                return
            }

            if (subcommandGroup === 'artist') {
                await handleAutoplayArtist(interaction)
                return
            }

            switch (subcommand) {
                case 'on':
                case 'off':
                    if (!(await requireSameVoiceChannel(queue, interaction)))
                        return
                    if (!(await requireDJRoleHere(interaction))) return
                    await handleAutoplayToggle(
                        interaction,
                        queue,
                        guildId,
                        subcommand === 'on',
                    )
                    break
                case 'skip':
                case 'clear':
                case 'status':
                    if (
                        subcommand !== 'status' &&
                        !(await requireSameVoiceChannel(queue, interaction))
                    )
                        return
                    if (!queue) {
                        await interactionReply({
                            interaction,
                            content: {
                                embeds: [
                                    createErrorEmbed(
                                        t(
                                            'music.commands.autoplay.noQueueTitle',
                                        ),
                                        t('music.commands.autoplay.noQueue'),
                                    ),
                                ],
                                ephemeral: true,
                            },
                        })
                        return
                    }
                    if (subcommand === 'skip')
                        await handleSkipAutoplayTrack(interaction, queue)
                    else if (subcommand === 'clear')
                        await handleClearAutoplayTracks(interaction, queue)
                    else await handleAutoplayStatus(interaction, queue)
                    break
                case 'analytics':
                    await handleAutoplayAnalytics(interaction)
                    break
                case 'mode':
                    await handleAutoplayMode(interaction)
                    break
                case 'sertanejo':
                    await handleAutoplaySertanejo(interaction)
                    break
                default:
                    await interactionReply({
                        interaction,
                        content: {
                            embeds: [
                                createErrorEmbed(
                                    t('music.common.unknownSubcommand'),
                                    t(
                                        'music.commands.autoplay.unknownSubcommand',
                                    ),
                                ),
                            ],
                            ephemeral: true,
                        },
                    })
            }
        } catch (error) {
            errorLog({ message: 'Error in autoplay command:', error })
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.common.error'),
                            t('music.commands.autoplay.failed'),
                        ),
                    ],
                    ephemeral: true,
                },
            })
        }
    },
})
