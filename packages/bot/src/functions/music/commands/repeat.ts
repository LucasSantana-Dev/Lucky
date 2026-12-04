import { SlashCommandBuilder } from '@discordjs/builders'
import { QueueRepeatMode } from 'discord-player'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import { createSuccessEmbed } from '../../../utils/general/embeds'
import type { CommandExecuteParams } from '../../../types/CommandData'
import {
    requireQueue,
    requireSameVoiceChannel,
    requireDJRole,
} from '../../../utils/command/commandValidations'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { scheduleNowPlayingRefresh } from '../../../handlers/player/nowPlayingDisplay'
import { resumeAutoplay } from '../../../handlers/player/autoplayFailureStreak'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

const REPEAT_MODES: Record<string, { mode: QueueRepeatMode; key: string }> = {
    track: { mode: QueueRepeatMode.TRACK, key: 'track' },
    queue: { mode: QueueRepeatMode.QUEUE, key: 'queue' },
    infinite: { mode: QueueRepeatMode.AUTOPLAY, key: 'infinite' },
}

const REPEAT_OFF = { mode: QueueRepeatMode.OFF, key: 'off' }

export default new Command({
    data: new SlashCommandBuilder()
        .setName('repeat')
        .setDescription('🔁 Set the repeat mode.')
        .addStringOption((option) =>
            option
                .setName('mode')
                .setDescription('Repeat type')
                .setRequired(true)
                .addChoices(
                    { name: 'off - Turn off', value: 'off' },
                    { name: 'track - Repeat current song', value: 'track' },
                    { name: 'queue - Repeat queue', value: 'queue' },
                    {
                        name: 'infinite - Repeat infinitely',
                        value: 'infinite',
                    },
                ),
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        if (!(await requireSameVoiceChannel(queue, interaction))) return
        if (
            interaction.guildId &&
            !(await requireDJRole(interaction, interaction.guildId))
        )
            return
        const mode = interaction.options.getString('mode', true)

        if (!(await requireQueue(queue, interaction))) return

        const guildId = interaction.guildId ?? ''
        const { mode: repeatMode, key } = REPEAT_MODES[mode] ?? REPEAT_OFF

        queue?.setRepeatMode(repeatMode)
        if (repeatMode === QueueRepeatMode.AUTOPLAY) resumeAutoplay(guildId)
        if (queue) scheduleNowPlayingRefresh(queue)

        const t = await translatorForInteraction(interaction)
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createSuccessEmbed(
                        t('music.commands.repeat.title'),
                        t(`music.commands.repeat.${key}`),
                    ),
                ],
            },
        })
    },
})
