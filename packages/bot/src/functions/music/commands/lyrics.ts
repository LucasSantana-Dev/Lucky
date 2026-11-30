import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createErrorEmbed,
    musicEmbed,
    createWarningEmbed,
} from '../../../utils/general/embeds'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { requireCurrentTrack } from '../../../utils/command/commandValidations'
import { featureToggleService, lyricsService } from '@lucky/shared/services'
import { errorLog } from '@lucky/shared/utils'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('lyrics')
        .setDescription(
            '📄 Show the lyrics of the current song or a specified song.',
        )
        .addStringOption((option) =>
            option
                .setName('song')
                .setDescription(
                    'Song name, or "Artist - Title" for best results (optional)',
                ),
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        const context = {
            userId: interaction.user.id,
            guildId: interaction.guildId ?? undefined,
        }
        const isEnabled = await featureToggleService.isEnabled(
            'LYRICS',
            context,
        )

        const t = await translatorForInteraction(interaction)
        if (!isEnabled) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createWarningEmbed(
                            t('music.common.featureUnavailable'),
                            t('music.commands.lyrics.disabled'),
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        const query = interaction.options.getString('song')
        let title = query
        let artist: string | undefined

        if (title === null || title === '') {
            const guildId = interaction.guildId
            if (!guildId) {
                await interactionReply({
                    interaction,
                    content: {
                        embeds: [
                            createErrorEmbed(
                                'Server only',
                                'This command can only be used in a server.',
                            ),
                        ],
                        ephemeral: true,
                    },
                })
                return
            }

            const { queue } = resolveGuildQueue(client, guildId)
            const track = queue?.currentTrack

            if (!(await requireCurrentTrack(queue, interaction))) return

            title = track?.title ?? 'Unknown'
            artist = track?.author
        }

        await interaction.deferReply()

        try {
            const result = await lyricsService.searchLyrics(title, artist)

            if ('error' in result) {
                await interactionReply({
                    interaction,
                    content: {
                        embeds: [
                            createErrorEmbed(
                                t('music.commands.lyrics.notFound'),
                                result.message,
                            ),
                        ],
                    },
                })
                return
            }

            const pages = lyricsService.splitLyrics(result.lyrics)
            const pageTitle = t('music.commands.lyrics.title', {
                title: result.title,
            })
            const footer = (page: number): string =>
                t('music.commands.lyrics.footer', {
                    source: result.source,
                    page,
                    total: pages.length,
                })
            const firstEmbed = musicEmbed(pageTitle, pages[0]).setFooter({
                text: footer(1),
            })

            await interactionReply({
                interaction,
                content: { embeds: [firstEmbed] },
            })

            for (let i = 1; i < pages.length; i++) {
                const pageEmbed = musicEmbed(pageTitle, pages[i]).setFooter({
                    text: footer(i + 1),
                })

                await interaction.followUp({
                    embeds: [pageEmbed],
                    ephemeral: false,
                })
            }
        } catch (error) {
            errorLog({
                message: 'Failed to fetch lyrics',
                error,
                data: {
                    guildId: interaction.guildId ?? undefined,
                    userId: interaction.user.id,
                },
            })
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.commands.lyrics.errorTitle'),
                            t('music.commands.lyrics.errorDescription'),
                        ),
                    ],
                },
            })
        }
    },
})
