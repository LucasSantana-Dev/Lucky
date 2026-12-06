import { markSessionEnd } from '../../../services/musicManagement/sessionEndReason'
import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import { clearSessionMoodCache } from '../../../services/musicRecommendation/autoplay/replenisher'
import type { CommandExecuteParams } from '../../../types/CommandData'
import {
    requireGuild,
    requireQueue,
    requireDJRoleInGuild,
    requireSameVoiceChannel,
} from '../../../utils/command/commandValidations'
import {
    captureAutoplayTrack,
    maybePromptAutoplayFeedback,
} from '../../../services/musicRecommendation/autoplayFeedbackPrompt'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { createSuccessEmbed } from '../../../utils/general/embeds'
import { musicWatchdogService } from '../../../services/musicManagement/watchdog'
import { musicSessionSnapshotService } from '../../../services/musicRecommendation/sessionSnapshots'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'
import { disarmEndLeaveNotice } from '../../../services/musicManagement/leaveNotice'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('stop')
        .setDescription('⏹️ Stop playback and clear the queue.'),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return

        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        if (!(await requireSameVoiceChannel(queue, interaction))) return

        if (!(await requireQueue(queue, interaction))) return
        if (!(await requireDJRoleInGuild(interaction, 'requireGuild'))) return

        // Before queue.delete(): the track is gone afterwards.
        const stoppedAutoplay = captureAutoplayTrack(queue?.currentTrack)

        if (queue) {
            musicWatchdogService.markIntentionalStop(queue.guild.id)
            markSessionEnd(queue.guild.id, 'stop')
            await musicSessionSnapshotService.deleteSnapshot(queue.guild.id)
            clearSessionMoodCache(queue.guild.id)
            // A stop on purpose: never read this teardown as the queue-end leave.
            disarmEndLeaveNotice(queue.guild.id)
        }
        // delete() swallows the playerFinish this stop would cause, so the
        // interrupted play is written to track_history by the queueDelete
        // handler in trackEventHandlers, not here.
        queue?.node.stop()
        queue?.clear()
        queue?.delete()

        const t = await translatorForInteraction(interaction)
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createSuccessEmbed(
                        t('music.commands.stop.title'),
                        t('music.commands.stop.description'),
                    ),
                ],
            },
        })
        await maybePromptAutoplayFeedback(interaction, stoppedAutoplay)
    },
})
