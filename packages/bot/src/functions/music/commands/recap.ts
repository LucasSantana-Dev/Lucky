import { SlashCommandBuilder } from '@discordjs/builders'
import { ChannelType, MessageFlags, PermissionFlagsBits } from 'discord.js'
import { errorLog, infoLog } from '@lucky/shared/utils'
import Command from '../../../models/Command'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { interactionReply } from '../../../utils/general/interactionReply'
import { requireGuild } from '../../../utils/command/commandValidations'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'
import { disableRecap, enableRecap } from '../../../services/recap/recapStore'
import { resolveRecapChannel } from '../../../services/recap/recapScheduler'
import { getWeeklyRecap, getYearRecap } from '@lucky/shared/services'
import { recapIdentity } from '../../../services/recap/recapIdentity'
import { latestRecapBoundary } from '../../../services/recap/recapWindow'
import {
    buildYearRecapMessage,
    YEAR_RECAP_MIN_PLAYS,
} from '../../../services/recap/recapYear'
import { renderYearCards } from '../../../services/recap/recapYearCards'
import { mixYear } from '../recapMixButton'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('recap')
        .setDescription('📅 Weekly recap of what this server listened to')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
            sub
                .setName('channel')
                .setDescription(
                    'Post the recap in a channel every Sunday at 18:00 UTC',
                )
                .addChannelOption((option) =>
                    option
                        .setName('channel')
                        .setDescription('Text channel for the weekly recap')
                        .addChannelTypes(
                            ChannelType.GuildText,
                            ChannelType.GuildVoice,
                        )
                        .setRequired(true),
                ),
        )
        .addSubcommand((sub) =>
            sub.setName('off').setDescription('Stop the weekly recap'),
        )
        .addSubcommand((sub) =>
            sub
                .setName('year')
                .setDescription(
                    "Preview this server's year in music, posted in December",
                ),
        ),
    category: 'music',
    execute: async ({ interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        const guild = interaction.guild
        if (!guild) return
        // Acknowledge first: the work below can outlast Discord's 3 s window.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
        const t = await translatorForInteraction(interaction)
        const reply = (content: string) =>
            interactionReply({
                interaction,
                content: {
                    content,
                    allowedMentions: { parse: [] },
                    ephemeral: true,
                },
            })

        // Default member permissions can be overridden per role, so check again.
        if (
            !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
        ) {
            await reply(t('music.recap.needManageGuild'))
            return
        }

        try {
            if (interaction.options.getSubcommand() === 'year') {
                // A private preview: the public post goes out in December.
                const now = new Date()
                const year = mixYear(now)
                const current = await getWeeklyRecap(
                    guild.id,
                    latestRecapBoundary(now),
                    now,
                    recapIdentity,
                )
                const recap = await getYearRecap(
                    guild.id,
                    year,
                    new Date(Date.UTC(year + 1, 0, 1)),
                    recapIdentity,
                    [current],
                )
                if (recap.plays < YEAR_RECAP_MIN_PLAYS) {
                    await reply(t('music.recap.yearNotEnough', { year }))
                    return
                }
                const cards = await renderYearCards(recap, t, now)
                await interaction.editReply({
                    ...buildYearRecapMessage(recap, t, cards),
                    allowedMentions: { parse: [] },
                })
                return
            }
            if (interaction.options.getSubcommand() === 'off') {
                const wasOn = await disableRecap(guild.id)
                await reply(
                    t(
                        wasOn
                            ? 'music.recap.disabled'
                            : 'music.recap.alreadyOff',
                    ),
                )
                return
            }

            const picked = interaction.options.getChannel('channel', true)
            const target = await resolveRecapChannel(guild, picked.id)
            if ('reason' in target) {
                await reply(
                    target.reason === 'missing_channel' ||
                        target.reason === 'unsupported_channel_type'
                        ? t('music.recap.notTextChannel')
                        : t('music.recap.missingPermissions', {
                              channel: picked.id,
                          }),
                )
                return
            }

            await enableRecap(guild.id, target.channel.id, new Date())
            infoLog({
                message: 'recap: enabled',
                data: { guildId: guild.id, channelId: target.channel.id },
            })
            await reply(
                t('music.recap.enabled', { channel: target.channel.id }),
            )
        } catch (error) {
            errorLog({ message: 'recap: command failed', error })
            await reply(t('music.recap.failed'))
        }
    },
})
