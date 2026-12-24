import {
    invalidatePrewarm,
    recheckPrewarmHead,
} from '../../../handlers/player/prewarmIdentity'
import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createErrorEmbed,
    createSuccessEmbed,
} from '../../../utils/general/embeds'
import {
    requireGuild,
    requireQueue,
    requireCurrentTrack,
    requireSameVoiceChannel,
    requireDJRoleHere,
} from '../../../utils/command/commandValidations'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { smartShuffle } from '../../../utils/music/queue/smartShuffle'
import { parseIntEnv } from '@lucky/shared/utils/env'
import { scheduleNowPlayingRefresh } from '../../../handlers/player/nowPlayingDisplay'
import { assertDefined } from '@lucky/shared/utils/guards'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

const STREAK_LIMIT = parseIntEnv('SMART_SHUFFLE_STREAK_LIMIT', 2)

export default new Command({
    data: new SlashCommandBuilder()
        .setName('shuffle')
        .setDescription('Shuffle the music queue.')
        .addSubcommand((sub) =>
            sub.setName('random').setDescription('Randomly shuffle the queue.'),
        )
        .addSubcommand((sub) =>
            sub
                .setName('smart')
                .setDescription(
                    'Smart shuffle: interleaves high/low energy tracks and limits requester streaks.',
                ),
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return

        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        if (!(await requireSameVoiceChannel(queue, interaction))) return
        if (!(await requireDJRoleHere(interaction))) return
        if (!(await requireQueue(queue, interaction))) return
        if (!(await requireCurrentTrack(queue, interaction))) return

        const t = await translatorForInteraction(interaction)
        if ((queue?.tracks.size ?? 0) < 2) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            t('music.common.error'),
                            t('music.commands.shuffle.tooShort'),
                        ),
                    ],
                },
            })
            return
        }

        const subcommand = interaction.options.getSubcommand(false) ?? 'random'

        if (subcommand === 'smart') {
            const tracks = assertDefined(
                queue,
                'queue present after requireQueue guard',
            ).tracks.toArray()
            const shuffled = smartShuffle(tracks, { streakLimit: STREAK_LIMIT })
            if (queue) invalidatePrewarm(queue)
            assertDefined(
                queue,
                'queue present after requireQueue guard',
            ).tracks.clear()
            for (const track of shuffled) {
                assertDefined(
                    queue,
                    'queue present after requireQueue guard',
                ).tracks.add(track)
            }
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createSuccessEmbed(
                            t('music.commands.shuffle.smartTitle'),
                            t('music.commands.shuffle.smartDescription'),
                        ),
                    ],
                },
            })
        } else {
            queue?.tracks.shuffle()
            if (queue) recheckPrewarmHead(queue)
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createSuccessEmbed(
                            t('music.commands.shuffle.title'),
                            t('music.commands.shuffle.description'),
                        ),
                    ],
                },
            })
        }
        if (queue) scheduleNowPlayingRefresh(queue)
    },
})
