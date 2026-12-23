import { clearStatusBeforeLeaving } from '../../../handlers/player/voiceChannelStatusService'
import { invalidatePrewarm } from '../../../handlers/player/prewarmIdentity'
import { markSessionEnd } from '../../../services/musicManagement/sessionEndReason'
import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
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
import { prepareIntentionalStop } from '../../../services/musicManagement/intentionalStop'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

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
            await Promise.all([
                prepareIntentionalStop(queue.guild.id),
                clearStatusBeforeLeaving(queue),
            ])
            markSessionEnd(queue.guild.id, 'stop')
        }
        // delete() swallows the playerFinish this stop would cause, so the
        // interrupted play is written to track_history by the queueDelete
        // handler in trackEventHandlers, not here.
        if (queue) invalidatePrewarm(queue)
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
