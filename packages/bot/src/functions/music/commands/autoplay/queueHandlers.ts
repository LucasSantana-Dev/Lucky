import { interactionReply } from '../../../../utils/general/interactionReply'
import { replenishQueue } from '../../../../services/musicManagement/queueOperations'
import {
    dropQueuedAutoplayPicksByArtist,
    rejectAutoplayPick,
} from '../../../../handlers/player/autoplayRejection'
import {
    createEmbed,
    createErrorEmbed,
    EMBED_COLORS,
    EMOJIS,
} from '../../../../utils/general/embeds'
import { debugLog } from '@lucky/shared/utils'
import { lastFmLinkService } from '@lucky/shared/services'
import type { ChatInputCommandInteraction, ColorResolvable } from 'discord.js'
import { QueueRepeatMode, type GuildQueue, type Track } from 'discord-player'
import type { QueueMetadata } from '../../../../types/QueueMetadata'
import { translatorForInteraction } from '../../../../i18n/translatorForInteraction'

function isAutoplayTrack(track: Track | null | undefined): boolean {
    return (track?.metadata as { isAutoplay?: boolean })?.isAutoplay === true
}

async function handleSkipAutoplayTrack(
    interaction: ChatInputCommandInteraction,
    queue: GuildQueue,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    if (queue.tracks.size === 0) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.queueEmptyTitle'),
                        t('music.commands.autoplay.nothingToSkip'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    let skipped = false
    for (let i = 0; i < queue.tracks.size; i++) {
        const track = queue.tracks.at(i)
        if (track && isAutoplayTrack(track)) {
            queue.removeTrack(i)
            // Only a listener's skip is the room's feedback.
            if (queue.channel?.members.has(interaction.user.id)) {
                rejectAutoplayPick(queue, track, 1)
                dropQueuedAutoplayPicksByArtist(queue, track)
            }
            skipped = true
            debugLog({
                message: 'Skipped autoplay track',
                data: {
                    guildId: queue.guild.id,
                    trackTitle: track.title,
                },
            })
            break
        }
    }

    if (!skipped) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.noTracksTitle'),
                        t('music.commands.autoplay.noTracks'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    try {
        await replenishQueue(queue)
    } catch (_error) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.replenishFailedTitle'),
                        t('music.commands.autoplay.skipReplenishFailed'),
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
                    title: t('music.commands.autoplay.skippedTitle'),
                    description: t('music.commands.autoplay.skipped'),
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                }),
            ],
            ephemeral: true,
        },
    })
}

async function handleClearAutoplayTracks(
    interaction: ChatInputCommandInteraction,
    queue: GuildQueue,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const autoplayTracks: number[] = []
    for (let i = 0; i < queue.tracks.size; i++) {
        const track = queue.tracks.at(i)
        if (track && isAutoplayTrack(track)) {
            autoplayTracks.push(i)
        }
    }

    if (autoplayTracks.length === 0) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.noTracksTitle'),
                        t('music.commands.autoplay.noTracks'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    autoplayTracks.reverse().forEach((index) => {
        const track = queue.tracks.at(index)
        if (track && isAutoplayTrack(track)) {
            queue.removeTrack(index)
        }
    })

    try {
        await replenishQueue(queue)
    } catch (_error) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.commands.autoplay.replenishFailedTitle'),
                        t('music.commands.autoplay.clearReplenishFailed'),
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
                    title: t('music.commands.autoplay.clearedTitle'),
                    description: t('music.commands.autoplay.cleared', {
                        count: autoplayTracks.length,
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

async function handleAutoplayStatus(
    interaction: ChatInputCommandInteraction,
    queue: GuildQueue,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const metadata = (queue.metadata as QueueMetadata) || {}
    const autoplayEnabled = queue.repeatMode === QueueRepeatMode.AUTOPLAY

    let autoplayCount = 0
    for (let i = 0; i < queue.tracks.size; i++) {
        const track = queue.tracks.at(i)
        if (track && isAutoplayTrack(track)) {
            autoplayCount++
        }
    }

    const fields: Array<{ name: string; value: string; inline: boolean }> = [
        {
            name: t('music.commands.autoplay.statusField'),
            value: autoplayEnabled
                ? `${EMOJIS.AUTOPLAY} ${t('music.commands.autoplay.enabled')}`
                : t('music.commands.autoplay.disabled'),
            inline: true,
        },
        {
            name: t('music.commands.autoplay.queueField'),
            value: t('music.commands.autoplay.queueCount', {
                count: autoplayCount,
                total: queue.tracks.size,
            }),
            inline: true,
        },
    ]

    const vcMemberIds = metadata?.vcMemberIds ?? []
    if (vcMemberIds.length > 1) {
        try {
            const linkedUsers = await Promise.all(
                vcMemberIds.map(async (id) => {
                    const link = await lastFmLinkService.getByDiscordId(id)
                    return link?.lastFmUsername ? id : null
                }),
            )
            const linkedCount = linkedUsers.filter((id) => id !== null).length
            if (linkedCount > 1) {
                fields.push({
                    name: t('music.commands.autoplay.blendField'),
                    value: t('music.commands.autoplay.blend', {
                        count: linkedCount,
                    }),
                    inline: false,
                })
            }
        } catch {
            // best-effort; Blend field is cosmetic, skip it on failure
        }
    }

    await interactionReply({
        interaction,
        content: {
            embeds: [
                createEmbed({
                    title: t('music.commands.autoplay.statusTitle'),
                    fields,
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
    isAutoplayTrack,
    handleSkipAutoplayTrack,
    handleClearAutoplayTracks,
    handleAutoplayStatus,
}
