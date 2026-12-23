import { clearStatusBeforeLeaving } from '../../../handlers/player/voiceChannelStatusService'
import { markSessionEnd } from '../../../services/musicManagement/sessionEndReason'
import { SlashCommandBuilder } from '@discordjs/builders'
import { debugLog, errorLog, infoLog } from '@lucky/shared/utils'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createErrorEmbed,
    createSuccessEmbed,
} from '../../../utils/general/embeds'
import {
    requireGuild,
    requireQueue,
    requireSameVoiceChannel,
    requireDJRoleHere,
} from '../../../utils/command/commandValidations'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { musicWatchdogService } from '../../../services/musicManagement/watchdog'
import { collaborativePlaylistService } from '../../../services/musicRecommendation/collaborativePlaylist'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'
import { disarmEndLeaveNotice } from '../../../services/musicManagement/leaveNotice'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('leave')
        .setDescription('🚪 Leave the voice channel and clear the queue.'),
    category: 'music',
    execute: async ({
        client,
        interaction,
    }: CommandExecuteParams): Promise<void> => {
        if (!(await requireGuild(interaction))) return

        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        if (!(await requireSameVoiceChannel(queue, interaction))) return
        if (!(await requireDJRoleHere(interaction))) return
        if (!(await requireQueue(queue, interaction))) return
        const t = await translatorForInteraction(interaction)

        try {
            infoLog({
                message: `Executing leave command for ${interaction.user.tag}`,
            })
            debugLog({
                message: 'Exiting voice channel',
                data: { guildId: interaction.guildId },
            })
            if (queue) {
                musicWatchdogService.markIntentionalStop(queue.guild.id)
                markSessionEnd(queue.guild.id, 'leave')
                collaborativePlaylistService.clearGuildState(queue.guild.id)
                // A leave on purpose: never read this as the queue-end leave.
                disarmEndLeaveNotice(queue.guild.id)
                await clearStatusBeforeLeaving(queue)
            }
            queue?.delete()
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createSuccessEmbed(
                            t('music.commands.leave.title'),
                            t('music.commands.leave.description'),
                        ),
                    ],
                },
            })
        } catch (error) {
            errorLog({ message: 'Error in leave command:', error })
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.common.error'),
                            t('music.commands.leave.failed'),
                        ),
                    ],
                    ephemeral: true,
                },
            })
        }
    },
})
