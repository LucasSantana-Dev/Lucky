import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import type { CommandExecuteParams } from '../../../types/CommandData'
import {
    requireGuild,
    requireQueue,
    requireCurrentTrack,
    requireIsPlaying,
    requireSameVoiceChannel,
} from '../../../utils/command/commandValidations'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createErrorEmbed,
    createSuccessEmbed,
} from '../../../utils/general/embeds'
import {
    addVote,
    clearVotes,
    hasVoted,
} from '../../../services/musicManagement/voteSkipStore'
import { guildSettingsService } from '@lucky/shared/services'
import { debugLog } from '@lucky/shared/utils'
import { assertDefined } from '@lucky/shared/utils/guards'
import type { GuildMember } from 'discord.js'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

const DEFAULT_THRESHOLD = 50

export default new Command({
    data: new SlashCommandBuilder()
        .setName('voteskip')
        .setDescription('🗳️ Vote to skip the current track'),
    category: 'music',
    execute: async ({
        client,
        interaction,
    }: CommandExecuteParams): Promise<void> => {
        if (!(await requireGuild(interaction))) return

        const guildId = assertDefined(
            interaction.guildId,
            'Guild ID required after requireGuild check',
        )
        const { queue } = resolveGuildQueue(client, guildId)
        if (!(await requireSameVoiceChannel(queue, interaction))) return

        if (!(await requireQueue(queue, interaction))) return
        if (!(await requireCurrentTrack(queue, interaction))) return
        if (!(await requireIsPlaying(queue, interaction))) return

        const t = await translatorForInteraction(interaction)
        const voiceChannel = queue?.channel
        if (!voiceChannel) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.common.error'),
                            t('music.common.notInVoice'),
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        const listenerIds = new Set(
            [...voiceChannel.members.entries()]
                .filter(([, m]: [string, GuildMember]) => !m.user.bot)
                .map(([id]) => id),
        )
        const eligibleCount = listenerIds.size

        if (eligibleCount === 0) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.common.error'),
                            t('music.commands.voteskip.noListeners'),
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        const userId = interaction.user.id

        if (hasVoted(guildId, userId)) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.commands.voteskip.alreadyVotedTitle'),
                            t('music.commands.voteskip.alreadyVoted'),
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        const votes = addVote(guildId, userId)
        // Only users still in the channel count; a voter who left drops out.
        const voteCount = [...votes].filter((id) => listenerIds.has(id)).length

        const settings = await guildSettingsService.getGuildSettings(guildId)
        const threshold = settings?.voteSkipThreshold ?? DEFAULT_THRESHOLD
        const required = Math.ceil((eligibleCount * threshold) / 100)

        debugLog({
            message: `Vote skip: ${voteCount}/${required} (${threshold}%) in guild ${guildId}`,
        })

        const title =
            queue?.currentTrack?.title || t('music.messages.unknownTrack')

        if (voteCount >= required) {
            clearVotes(guildId)
            assertDefined(
                queue,
                'Queue required after requireQueue check',
            ).node.skip()
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createSuccessEmbed(
                            t('music.commands.voteskip.passedTitle'),
                            t('music.commands.voteskip.passed', {
                                votes: voteCount,
                                listeners: eligibleCount,
                                title,
                            }),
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
                        t('music.commands.voteskip.recordedTitle'),
                        t('music.commands.voteskip.recorded', {
                            votes: voteCount,
                            required,
                            title,
                        }),
                    ),
                ],
            },
        })
    },
})
