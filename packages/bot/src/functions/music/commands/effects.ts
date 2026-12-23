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
import { guildSettingsService } from '@lucky/shared/services'
import {
    isTransitionFadeGloballyDisabled,
    setTransitionFadePreference,
    stopTransitionFade,
} from '../../../handlers/player/transitionFade'

const BASS_BOOST_LEVELS: Record<number, (keyof QueueFilters)[]> = {
    0: [],
    1: ['bassboost_low'],
    2: ['bassboost_low'],
    3: ['bassboost'],
    4: ['bassboost'],
    5: ['bassboost_high'],
}
const BASS_FILTERS = new Set<string>(Object.values(BASS_BOOST_LEVELS).flat())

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
        // A filter change restarts the stream (3 to 10 s in production):
        // acknowledge before Discord's 3 s window closes.
        await interaction.deferReply()
        // Set, not toggled: asking for the level already on must keep it, and
        // a new level replaces the old one instead of stacking on it.
        const { ffmpeg } = queue.filters
        const others = ffmpeg.filters.filter((f) => !BASS_FILTERS.has(f))
        await ffmpeg.setFilters([
            ...others,
            ...(BASS_BOOST_LEVELS[level] ?? []),
        ])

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
        await interaction.deferReply()
        await queue.filters.ffmpeg.setFilters([])
        // Not toggled: that turned nightcore on when it was off.
        queue.filters.resampler?.setFilter(null)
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

/**
 * Smooth transitions are a server setting, not an effect on the current
 * track, so this works with nothing playing. Turning it off also ends a
 * ramp in progress and puts the chosen volume back.
 */
async function handleFade(
    guildId: string,
    enabled: boolean,
    queue: GuildQueue | null | undefined,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    // Acknowledge first: the settings write can outlast Discord's 3 s window.
    await interaction.deferReply()
    const saved = await guildSettingsService.updateGuildSettings(guildId, {
        transitionFade: enabled,
    })
    if (!saved) {
        await replyError(interaction, 'fadeFailed')
        return
    }
    setTransitionFadePreference(guildId, enabled)
    if (!enabled) stopTransitionFade(guildId, queue ?? undefined)

    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            embeds: [
                createSuccessEmbed(
                    t('music.commands.effects.fadeTitle'),
                    !enabled
                        ? t('music.commands.effects.fadeOff')
                        : isTransitionFadeGloballyDisabled()
                          ? t('music.commands.effects.fadeOnGloballyOff')
                          : t('music.commands.effects.fadeOn'),
                ),
            ],
        },
    })
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('effects')
        .setDescription(
            '🎵 Audio effects and smooth transitions between tracks',
        )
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
        )
        .addSubcommand((sub) =>
            sub
                .setName('fade')
                .setDescription(
                    'Turn smooth transitions between tracks on or off for this server',
                )
                .addBooleanOption((opt) =>
                    opt
                        .setName('enabled')
                        .setDescription('Fade tracks in and out')
                        .setRequired(true),
                ),
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        if (!(await requireDJRoleInGuild(interaction, 'requireGuild'))) return

        const { queue } = resolveGuildQueue(client, interaction.guildId ?? '')
        const subcommand = interaction.options.getSubcommand()

        if (subcommand === 'fade') {
            await handleFade(
                assertDefined(
                    interaction.guildId,
                    'guild id after requireGuild',
                ),
                interaction.options.getBoolean('enabled', true),
                queue,
                interaction,
            )
            return
        }

        if (!(await requireSameVoiceChannel(queue, interaction))) return
        if (!(await requireQueue(queue, interaction))) return
        if (!(await requireIsPlaying(queue, interaction))) return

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
