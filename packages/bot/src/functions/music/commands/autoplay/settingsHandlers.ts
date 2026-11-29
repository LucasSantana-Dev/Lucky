import { ChatInputCommandInteraction, ColorResolvable } from 'discord.js'
import {
    createEmbed,
    createErrorEmbed,
    EMBED_COLORS,
    EMOJIS,
} from '../../../../utils/general/embeds'
import {
    guildSettingsService,
    trackHistoryService,
} from '@lucky/shared/services'
import { errorLog } from '@lucky/shared/utils'
import { interactionReply } from '../../../../utils/general/interactionReply'
import { translatorForInteraction } from '../../../../i18n/translatorForInteraction'

async function handleAutoplayMode(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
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

    const mode = interaction.options.getString('mode')

    if (!mode) {
        const settings = await guildSettingsService.getGuildSettings(guildId)
        const currentMode = settings?.autoplayMode ?? 'similar'

        const modeDescriptions: Record<string, string> = {
            similar: t('music.commands.autoplay.modeSimilar'),
            discover: t('music.commands.autoplay.modeDiscover'),
            popular: t('music.commands.autoplay.modePopular'),
        }

        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createEmbed({
                        title: t('music.commands.autoplay.modeTitle'),
                        description: `${t('music.commands.autoplay.currentMode', { mode: currentMode })}\n${modeDescriptions[currentMode] || t('music.commands.autoplay.unknownMode')}`,
                        color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                        emoji: EMOJIS.AUTOPLAY,
                        timestamp: true,
                    }),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const success = await guildSettingsService.updateGuildSettings(guildId, {
        autoplayMode: mode as 'similar' | 'discover' | 'popular',
    })

    if (!success) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.error'),
                        t('music.commands.autoplay.modeFailed'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const modeEmojis: Record<string, string> = {
        similar: '🎵',
        discover: '🔭',
        popular: '🔥',
    }

    await interactionReply({
        interaction,
        content: {
            embeds: [
                createEmbed({
                    title: t('music.commands.autoplay.modeUpdatedTitle'),
                    description: `${modeEmojis[mode]} ${t('music.commands.autoplay.modeUpdated', { mode })}`,
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                }),
            ],
            ephemeral: true,
        },
    })
}

async function handleAutoplayGenreAdd(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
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

    const tag = interaction.options.getString('tag')
    if (!tag) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.missingTagTitle'),
                        t('music.commands.autoplay.missingTag'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const settings = await guildSettingsService.getGuildSettings(guildId)
    const genres = settings?.autoplayGenres ?? []

    if (genres.length >= 5) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.genreLimitTitle'),
                        t('music.commands.autoplay.genreLimit'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const lowerTag = tag.toLowerCase().trim()
    if (genres.includes(lowerTag)) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.genreExistsTitle'),
                        t('music.commands.autoplay.genreExists', {
                            genre: lowerTag,
                        }),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const updated = await guildSettingsService.updateGuildSettings(guildId, {
        autoplayGenres: [...genres, lowerTag],
    })

    if (!updated) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.error'),
                        t('music.commands.autoplay.genreAddFailed'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    await interactionReply({
        interaction,
        content: {
            embeds: [
                createEmbed({
                    title: t('music.commands.autoplay.genreAddedTitle'),
                    description: t('music.commands.autoplay.genreAdded', {
                        genre: lowerTag,
                    }),
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                }),
            ],
            ephemeral: true,
        },
    })
}

async function handleAutoplayGenreRemove(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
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

    const tag = interaction.options.getString('tag')
    if (!tag) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.missingTagTitle'),
                        t('music.commands.autoplay.missingTag'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const settings = await guildSettingsService.getGuildSettings(guildId)
    const genres = settings?.autoplayGenres ?? []

    const lowerTag = tag.toLowerCase().trim()
    if (!genres.includes(lowerTag)) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.genreMissingTitle'),
                        t('music.commands.autoplay.genreMissing', {
                            genre: lowerTag,
                        }),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const updated = await guildSettingsService.updateGuildSettings(guildId, {
        autoplayGenres: genres.filter((g: string) => g !== lowerTag),
    })

    if (!updated) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.error'),
                        t('music.commands.autoplay.genreRemoveFailed'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    await interactionReply({
        interaction,
        content: {
            embeds: [
                createEmbed({
                    title: t('music.commands.autoplay.genreRemovedTitle'),
                    description: t('music.commands.autoplay.genreRemoved', {
                        genre: lowerTag,
                    }),
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                }),
            ],
            ephemeral: true,
        },
    })
}

async function handleAutoplayGenreList(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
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

    const settings = await guildSettingsService.getGuildSettings(guildId)
    const genres = settings?.autoplayGenres ?? []

    const description =
        genres.length > 0
            ? genres.map((g: string, i: number) => `${i + 1}. ${g}`).join('\n')
            : t('music.commands.autoplay.genreNone')

    await interactionReply({
        interaction,
        content: {
            embeds: [
                createEmbed({
                    title: t('music.commands.autoplay.genreListTitle'),
                    description,
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                }),
            ],
            ephemeral: true,
        },
    })
}

async function handleAutoplayGenreClear(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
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

    const settings = await guildSettingsService.getGuildSettings(guildId)
    const genres = settings?.autoplayGenres ?? []

    if (genres.length === 0) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.genreNoneTitle'),
                        t('music.commands.autoplay.genreNothingToClear'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const updated = await guildSettingsService.updateGuildSettings(guildId, {
        autoplayGenres: [],
    })

    if (!updated) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.error'),
                        t('music.commands.autoplay.genreClearFailed'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    await interactionReply({
        interaction,
        content: {
            embeds: [
                createEmbed({
                    title: t('music.commands.autoplay.genreClearedTitle'),
                    description: t('music.commands.autoplay.genreCleared'),
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                }),
            ],
            ephemeral: true,
        },
    })
}

async function handleAutoplayAnalytics(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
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

    try {
        const stats = await trackHistoryService.getAutoplayStats(guildId, 200)

        if (stats.total === 0) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createEmbed({
                            title: t('music.commands.autoplay.analyticsTitle'),
                            description: t(
                                'music.commands.autoplay.analyticsEmpty',
                            ),
                            color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                            emoji: EMOJIS.AUTOPLAY,
                            timestamp: true,
                        }),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        const artistsText =
            stats.topAutoplayArtists.length > 0
                ? stats.topAutoplayArtists
                      .map(
                          (a, i) =>
                              `${i + 1}. ${a.artist}: ${t('music.commands.autoplay.analyticsPlays', { count: a.count })}`,
                      )
                      .join('\n')
                : t('music.commands.autoplay.analyticsNoAutoplay')

        const analyticsEmbed = createEmbed({
            title: t('music.commands.autoplay.analyticsTitle'),
            description: t('music.commands.autoplay.analytics', {
                total: stats.total,
                autoplay: stats.autoplayCount,
                percent: stats.autoplayPercent,
                artists: artistsText,
            }),
            color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
            emoji: EMOJIS.AUTOPLAY,
            timestamp: true,
        })

        await interactionReply({
            interaction,
            content: {
                embeds: [analyticsEmbed],
                ephemeral: true,
            },
        })
    } catch (error) {
        errorLog({
            message: 'Failed to fetch autoplay analytics',
            error,
        })
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.error'),
                        t('music.commands.autoplay.analyticsFailed'),
                    ),
                ],
                ephemeral: true,
            },
        })
    }
}

async function handleAutoplayGenre(
    interaction: ChatInputCommandInteraction,
    subcommand: string | null,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    switch (subcommand) {
        case 'add':
            return handleAutoplayGenreAdd(interaction)
        case 'remove':
            return handleAutoplayGenreRemove(interaction)
        case 'list':
            return handleAutoplayGenreList(interaction)
        case 'clear':
            return handleAutoplayGenreClear(interaction)
        default:
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.common.unknownSubcommand'),
                            t('music.commands.autoplay.genreUnknownSubcommand'),
                        ),
                    ],
                    ephemeral: true,
                },
            })
    }
}

async function handleAutoplaySertanejo(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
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

    const block = interaction.options.getBoolean('block')

    if (block === null) {
        const settings = await guildSettingsService.getGuildSettings(guildId)
        const currentBlock = settings?.blockSertanejo ?? true

        const description = currentBlock
            ? t('music.commands.autoplay.sertanejoBlockedInfo')
            : t('music.commands.autoplay.sertanejoAllowedInfo')

        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createEmbed({
                        title: t('music.commands.autoplay.sertanejoTitle'),
                        description: `${t('music.commands.autoplay.sertanejoCurrent', { setting: currentBlock ? t('music.commands.autoplay.sertanejoBlocked') : t('music.commands.autoplay.sertanejoAllowed') })}\n${description}`,
                        color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                        emoji: EMOJIS.AUTOPLAY,
                        timestamp: true,
                    }),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const success = await guildSettingsService.updateGuildSettings(guildId, {
        blockSertanejo: block,
    })

    if (!success) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.error'),
                        t('music.commands.autoplay.sertanejoFailed'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const statusText = block
        ? t('music.commands.autoplay.sertanejoNowBlocked')
        : t('music.commands.autoplay.sertanejoNowAllowed')

    await interactionReply({
        interaction,
        content: {
            embeds: [
                createEmbed({
                    title: t('music.commands.autoplay.sertanejoUpdatedTitle'),
                    description: statusText,
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                }),
            ],
            ephemeral: true,
        },
    })
}

export {
    handleAutoplayMode,
    handleAutoplayGenre,
    handleAutoplayAnalytics,
    handleAutoplaySertanejo,
}
