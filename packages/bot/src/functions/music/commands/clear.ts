import { capturePlayClear } from '../../../utils/monitoring/playRequest'
import { invalidatePrewarm } from '../../../handlers/player/prewarmIdentity'
import { SlashCommandBuilder } from '@discordjs/builders'
import {
    createErrorEmbed,
    createSuccessEmbed,
} from '../../../utils/general/embeds'
import { interactionReply } from '../../../utils/general/interactionReply'
import { debugLog, errorLog } from '@lucky/shared/utils'
import Command from '../../../models/Command'
import {
    requireGuild,
    requireQueue,
    requireSameVoiceChannel,
    requireDJRoleHere,
} from '../../../utils/command/commandValidations'
import type { CommandExecuteParams } from '../../../types/CommandData'
import type { ChatInputCommandInteraction } from 'discord.js'
import type { GuildQueue } from 'discord-player'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { setReplenishSuppressed } from '../../../services/musicManagement/replenishSuppressionStore'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

async function handleEmptyQueue(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            embeds: [
                createErrorEmbed(
                    t('music.common.emptyQueue'),
                    t('music.common.queueAlreadyEmpty'),
                ),
            ],
            ephemeral: true,
        },
    })
}

async function clearQueueAndRespond(
    queue: GuildQueue,
    trackCount: number,
    interaction: ChatInputCommandInteraction,
    guildId: string,
): Promise<void> {
    invalidatePrewarm(queue)
    const cancelled = capturePlayClear(queue)
    queue.clear()
    cancelled()
    // Suppress autoplay refill so the still-playing current track's natural
    // end doesn't silently undo this /clear (#1957). The real lift happens
    // when the next explicit (non-autoplay) track starts playing (see
    // trackHandlers.ts's playerStart handler, #1998) — this duration is
    // just a safety ceiling for the case nothing else ever plays, capped at
    // the suppression store's own documented 1h TTL upper bound.
    setReplenishSuppressed(guildId, 60 * 60 * 1_000)

    debugLog({
        message: `Cleared ${trackCount} tracks from queue in guild ${guildId}`,
    })

    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            embeds: [
                createSuccessEmbed(
                    t('music.commands.clear.title'),
                    t('music.commands.clear.description', {
                        count: trackCount,
                    }),
                ),
            ],
        },
    })
}

async function handleClearError(
    error: unknown,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    errorLog({ message: 'Error in clear command:', error })
    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            embeds: [
                createErrorEmbed(
                    t('music.common.error'),
                    t('music.commands.clear.failed'),
                ),
            ],
            ephemeral: true,
        },
    })
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('clear')
        .setDescription('🗑️ Clear the music queue'),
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

        try {
            if (queue?.tracks.size === 0) {
                await handleEmptyQueue(interaction)
                return
            }

            const trackCount = queue?.tracks.size ?? 0
            if (!queue) {
                await handleEmptyQueue(interaction)
                return
            }
            await clearQueueAndRespond(
                queue,
                trackCount,
                interaction,
                interaction.guildId ?? '',
            )
        } catch (error) {
            await handleClearError(error, interaction)
        }
    },
})
