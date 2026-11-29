import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createErrorEmbed,
    createSuccessEmbed,
} from '../../../utils/general/embeds'
import type { CommandExecuteParams } from '../../../types/CommandData'
import type { ChatInputCommandInteraction } from 'discord.js'
import type { GuildQueue, QueueFilters } from 'discord-player'
import {
    requireGuild,
    requireQueue,
    requireIsPlaying,
    requireDJRoleInGuild,
    requireSameVoiceChannel,
} from '../../../utils/command/commandValidations'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { assertDefined } from '@lucky/shared/utils/guards'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

const BASS_BOOST_LEVELS: Record<number, (keyof QueueFilters)[]> = {
    0: [],
    1: ['bassboost_low'],
    2: ['bassboost_low'],
    3: ['bassboost'],
    4: ['bassboost'],
    5: ['bassboost_high'],
}

async function replyError(
    interaction: ChatInputCommandInteraction,
    key: string,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            embeds: [
                createErrorEmbed(
                    t('music.common.error'),
                    t(`music.commands.effects.${key}`),
                ),
            ],
        },
    })
}

async function handleBassBoost(
    queue: GuildQueue,
    level: number,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    if (level < 0 || level > 5) {
        await replyError(interaction, 'bassBoostOutOfRange')
        return
    }

    try {
        const filters = BASS_BOOST_LEVELS[level] ?? []
        if (filters.length > 0) {
            await queue.filters.ffmpeg.toggle(filters)
        } else {
            await queue.filters.ffmpeg.toggle(['bassboost_high'])
            await queue.filters.ffmpeg.toggle(['bassboost_high'])
        }

        const t = await translatorForInteraction(interaction)
        const message =
            level === 0
                ? t('music.commands.effects.bassBoostOff')
                : t('music.commands.effects.bassBoostSet', { level })
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createSuccessEmbed(
                        t('music.commands.effects.bassBoostTitle'),
                        `🔊 ${message}`,
                    ),
                ],
            },
        })
    } catch {
        await replyError(interaction, 'bassBoostFailed')
    }
}

async function handleNightcore(
    queue: GuildQueue,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    try {
        const enabled =
            queue.filters.resampler?.toggleFilter('nightcore') ?? false
        const t = await translatorForInteraction(interaction)
        const message = enabled
            ? t('music.commands.effects.nightcoreOn')
            : t('music.commands.effects.nightcoreOff')
        await interactionReply({
            interaction,
            content: {
                embeds: [createSuccessEmbed('Nightcore', `🎵 ${message}`)],
            },
        })
    } catch {
        await replyError(interaction, 'nightcoreFailed')
    }
}

async function handleReset(
    queue: GuildQueue,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    try {
        await queue.filters.ffmpeg.setFilters([])
        queue.filters.resampler?.toggleFilter('nightcore')
        const t = await translatorForInteraction(interaction)
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createSuccessEmbed(
                        t('music.commands.effects.resetTitle'),
                        t('music.commands.effects.resetDescription'),
                    ),
                ],
            },
        })
    } catch {
        await replyError(interaction, 'resetFailed')
    }
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('effects')
        .setDescription('🎵 Apply audio effects to the current track')
        .addSubcommand((sub) =>
            sub
                .setName('bassboost')
                .setDescription('Set bass boost level (0-5)')
                .addIntegerOption((opt) =>
                    opt
                        .setName('level')
                        .setDescription('Bass boost level')
                        .setRequired(true)
                        .setMinValue(0)
                        .setMaxValue(5),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('nightcore')
                .setDescription('Toggle nightcore audio effect'),
        )
        .addSubcommand((sub) =>
            sub.setName('reset').setDescription('Clear all audio effects'),
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        if (!(await requireDJRoleInGuild(interaction, 'requireGuild'))) return

        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        if (!(await requireSameVoiceChannel(queue, interaction))) return
        if (!(await requireQueue(queue, interaction))) return
        if (!(await requireIsPlaying(queue, interaction))) return

        const subcommand = interaction.options.getSubcommand()

        if (subcommand === 'bassboost') {
            const level = interaction.options.getInteger('level', true)
            await handleBassBoost(
                assertDefined(queue, 'queue present after requireQueue guard'),
                level,
                interaction,
            )
        } else if (subcommand === 'nightcore') {
            await handleNightcore(
                assertDefined(queue, 'queue present after requireQueue guard'),
                interaction,
            )
        } else if (subcommand === 'reset') {
            await handleReset(
                assertDefined(queue, 'queue present after requireQueue guard'),
                interaction,
            )
        }
    },
})
