import { SlashCommandBuilder } from '@discordjs/builders'
import { debugLog, errorLog } from '@lucky/shared/utils'
import { replyNotPlaying } from '../../../utils/music/replyNotPlaying'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createErrorEmbed,
    createSuccessEmbed,
} from '../../../utils/general/embeds'
import { buildCommandTrackEmbed } from '../../../utils/general/responseEmbeds'
import {
    acknowledgeAndTranslate,
    deferSafely,
} from '../../../i18n/acknowledgeAndTranslate'
import {
    requireGuild,
    requireDJRoleInGuild,
    requireQueue,
    requireCurrentTrack,
    requireIsPlaying,
    requireSameVoiceChannel,
} from '../../../utils/command/commandValidations'
import { clearSessionMoodCache } from '../../../services/musicRecommendation/autoplay/replenisher'
import type { CommandExecuteParams } from '../../../types/CommandData'
import type { ChatInputCommandInteraction } from 'discord.js'
import type { GuildQueue } from 'discord-player'
import { playRepeatQueuePrevious } from '../../../utils/music/repeatQueuePrevious'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'

async function playPreviousTrack(
    queue: GuildQueue,
    guildId: string,
): Promise<boolean> {
    // discord-player's history.previous() throws NoResultError when history is empty
    // Per #1239: when no previous track, restart current track from beginning
    let historyWasEmpty = queue.history.isEmpty()
    // A repeating queue never keeps a history: the song before is the last
    // one in the queue.
    if (historyWasEmpty && (await playRepeatQueuePrevious(queue))) {
        historyWasEmpty = false
        debugLog({
            message: `Played previous track of a repeating queue in guild ${guildId}`,
        })
    } else if (historyWasEmpty) {
        const currentTrack = queue.currentTrack
        if (currentTrack) {
            await queue.node.seek(0)
            debugLog({
                message: `Restarted current track in guild ${guildId}`,
            })
        }
    } else {
        await queue.history.previous(true)
        debugLog({
            message: `Played previous track in guild ${guildId}`,
        })
    }

    clearSessionMoodCache(guildId)

    setTimeout(() => {
        void (async () => {
            if (!queue.isPlaying()) {
                if (queue.tracks.size > 0) {
                    await queue.node.play()
                } else if (queue.currentTrack) {
                    await queue.node.play(queue.currentTrack, { queue: false })
                }
            }
        })().catch((error: unknown) => {
            errorLog({
                message: `Failed to resume playback after previous in guild ${guildId}`,
                error,
            })
        })
    }, 500)

    return historyWasEmpty
}

async function sendPreviousSuccess(
    interaction: ChatInputCommandInteraction,
    queue: GuildQueue,
    historyWasEmpty: boolean,
): Promise<void> {
    const currentTrack = queue.currentTrack

    if (!currentTrack) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createSuccessEmbed(
                        '⏮️ Restarting track',
                        'No previous track found. Restarting current track.',
                    ),
                ],
            },
        })
        return
    }

    const t = await acknowledgeAndTranslate(interaction)
    const title = historyWasEmpty
        ? t('music.messages.statusRestarting')
        : t('music.messages.statusPrevious')
    const trackEmbed = buildCommandTrackEmbed(
        currentTrack,
        title,
        interaction.user,
        'previous',
    )
    await interactionReply({ interaction, content: { embeds: [trackEmbed] } })
}

async function handlePreviousError(
    error: unknown,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    errorLog({ message: 'Error in previous command:', error })
    await interactionReply({
        interaction,
        content: {
            embeds: [
                createErrorEmbed(
                    'Error',
                    'An error occurred while trying to play the previous track.',
                ),
            ],
        },
    })
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('previous')
        .setDescription(
            '⏮️ Play the previous track or restart the current one.',
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        if (!(await requireDJRoleInGuild(interaction, 'requireGuild'))) return

        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        if (!(await requireSameVoiceChannel(queue, interaction))) return

        if (!(await requireQueue(queue, interaction))) return
        if (!(await requireCurrentTrack(queue, interaction))) return
        if (!(await requireIsPlaying(queue, interaction))) return

        if (!queue?.isPlaying()) {
            await replyNotPlaying(interaction)
            return
        }

        // Opening the previous song's stream can outlast Discord's 3 s window.
        const acknowledged = deferSafely(interaction)
        try {
            const historyWasEmpty = await playPreviousTrack(
                queue,
                interaction.guildId ?? '',
            )
            await acknowledged
            await sendPreviousSuccess(interaction, queue, historyWasEmpty)
        } catch (error) {
            await acknowledged
            await handlePreviousError(error, interaction)
        }
    },
})
