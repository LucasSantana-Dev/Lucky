import { ChatInputCommandInteraction, ColorResolvable } from 'discord.js'
import { recommendationFeedbackService } from '../../../../services/musicRecommendation/feedbackService'
import {
    createEmbed,
    createErrorEmbed,
    EMBED_COLORS,
    EMOJIS,
} from '../../../../utils/general/embeds'
import { errorLog } from '@lucky/shared/utils'
import { interactionReply } from '../../../../utils/general/interactionReply'
import { translatorForInteraction } from '../../../../i18n/translatorForInteraction'

export async function handleAutoplayArtist(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const userId = interaction.user.id
    const guildId = interaction.guildId
    if (!guildId) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.guildNotFound'),
                        t('music.common.guildNotFoundDetail'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const subcommandName = interaction.options.getSubcommand()
    const artistName = interaction.options.getString('artist')

    try {
        switch (subcommandName) {
            case 'prefer': {
                if (!artistName) {
                    await interactionReply({
                        interaction,
                        content: {
                            embeds: [
                                createErrorEmbed(
                                    t('music.common.missingInput'),
                                    t('music.commands.autoplay.artistMissing'),
                                ),
                            ],
                            ephemeral: true,
                        },
                    })
                    return
                }

                await recommendationFeedbackService.setArtistFeedback(
                    guildId,
                    userId,
                    artistName,
                    'prefer',
                )

                const preferEmbed = createEmbed({
                    title: t('music.commands.autoplay.artistPreferredTitle'),
                    description: t('music.commands.autoplay.artistPreferred', {
                        artist: artistName,
                    }),
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                })

                await interactionReply({
                    interaction,
                    content: {
                        embeds: [preferEmbed],
                        ephemeral: true,
                    },
                })
                break
            }

            case 'block': {
                if (!artistName) {
                    await interactionReply({
                        interaction,
                        content: {
                            embeds: [
                                createErrorEmbed(
                                    t('music.common.missingInput'),
                                    t('music.commands.autoplay.artistMissing'),
                                ),
                            ],
                            ephemeral: true,
                        },
                    })
                    return
                }

                await recommendationFeedbackService.setArtistFeedback(
                    guildId,
                    userId,
                    artistName,
                    'block',
                )

                const blockEmbed = createEmbed({
                    title: t('music.commands.autoplay.artistBlockedTitle'),
                    description: t('music.commands.autoplay.artistBlocked', {
                        artist: artistName,
                    }),
                    color: EMBED_COLORS.ERROR as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                })

                await interactionReply({
                    interaction,
                    content: {
                        embeds: [blockEmbed],
                        ephemeral: true,
                    },
                })
                break
            }

            case 'remove': {
                if (!artistName) {
                    await interactionReply({
                        interaction,
                        content: {
                            embeds: [
                                createErrorEmbed(
                                    t('music.common.missingInput'),
                                    t('music.commands.autoplay.artistMissing'),
                                ),
                            ],
                            ephemeral: true,
                        },
                    })
                    return
                }

                await recommendationFeedbackService.removeArtistFeedback(
                    guildId,
                    userId,
                    artistName,
                )

                const removeEmbed = createEmbed({
                    title: t('music.commands.autoplay.artistRemovedTitle'),
                    description: t('music.commands.autoplay.artistRemoved', {
                        artist: artistName,
                    }),
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                })

                await interactionReply({
                    interaction,
                    content: {
                        embeds: [removeEmbed],
                        ephemeral: true,
                    },
                })
                break
            }

            case 'list': {
                const summary =
                    await recommendationFeedbackService.getArtistFeedbackSummary(
                        guildId,
                        userId,
                    )

                const preferredText =
                    summary.preferred.length > 0
                        ? summary.preferred
                              .map((a: string) => `⭐ ${a}`)
                              .join('\n')
                        : t('music.commands.autoplay.artistNonePreferred')

                const blockedText =
                    summary.blocked.length > 0
                        ? summary.blocked
                              .map((a: string) => `🚫 ${a}`)
                              .join('\n')
                        : t('music.commands.autoplay.artistNoneBlocked')

                const listEmbed = createEmbed({
                    title: t('music.commands.autoplay.artistListTitle'),
                    description: t('music.commands.autoplay.artistList', {
                        preferredCount: summary.preferred.length,
                        preferred: preferredText,
                        blockedCount: summary.blocked.length,
                        blocked: blockedText,
                    }),
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                })

                await interactionReply({
                    interaction,
                    content: {
                        embeds: [listEmbed],
                        ephemeral: true,
                    },
                })
                break
            }

            default:
                await interactionReply({
                    interaction,
                    content: {
                        embeds: [
                            createErrorEmbed(
                                t('music.common.unknownSubcommand'),
                                t(
                                    'music.commands.autoplay.artistUnknownSubcommand',
                                ),
                            ),
                        ],
                        ephemeral: true,
                    },
                })
        }
    } catch (error) {
        errorLog({
            message: 'Failed to handle artist preference',
            error,
            data: { guildId, userId, subcommandName },
        })
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.error'),
                        t('music.commands.autoplay.artistFailed'),
                    ),
                ],
                ephemeral: true,
            },
        })
    }
}
