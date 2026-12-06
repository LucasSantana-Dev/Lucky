import { SlashCommandBuilder } from '@discordjs/builders'
import {
    ChannelType,
    MessageFlags,
    PermissionFlagsBits,
    TextDisplayBuilder,
} from 'discord.js'
import { errorLog, infoLog } from '@lucky/shared/utils'
import Command from '../../../models/Command'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { interactionReply } from '../../../utils/general/interactionReply'
import { requireGuild } from '../../../utils/command/commandValidations'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'
import type { Guild } from 'discord.js'
import type { TFunction } from 'i18next'
import {
    disableRecap,
    enableRecap,
    getRecapSettings,
} from '../../../services/recap/recapStore'
import {
    getPreviousRecap,
    loadRecapHighlights,
    recapMinPlaysFor,
    resolveRecapChannel,
} from '../../../services/recap/recapScheduler'
import {
    getWeeklyRecap,
    getYearRecap,
    recordActivationEvent,
} from '@lucky/shared/services'
import { recapIdentity } from '@lucky/shared/services/render/recapIdentity'
import {
    latestRecapBoundary,
    nextRecapBoundary,
    yearRecapDue,
} from '../../../services/recap/recapWindow'
import { buildRecapContainer } from '../../../services/recap/recapMessage'
import { scheduledRecapSend } from '../../../services/recap/recapSendTime'
import { isRecapRenderEnabled } from '../../../config/featureFlags'
import {
    buildYearRecapMessage,
    YEAR_RECAP_MIN_PLAYS,
} from '../../../services/recap/recapYear'
import { renderYearCards } from '../../../services/recap/recapYearCards'
import { mixYear } from '../recapMixButton'

/** A Discord timestamp: each reader sees it in their own time zone. */
function stamp(date: Date, style: 'F' | 'R'): string {
    return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`
}

/**
 * /recap status: where the recap posts, when it goes out next, and anything
 * that would stop it. A broken channel is said here because the scheduler
 * clears the opt-in the next time it finds one.
 */
async function recapStatus(guild: Guild, t: TFunction, now: Date) {
    const settings = await getRecapSettings(guild.id)
    if (!settings.channelId) return t('music.recap.statusOff')

    const latest = latestRecapBoundary(now)
    const due = !settings.lastPostedAt || settings.lastPostedAt < latest
    const boundary = due ? latest : nextRecapBoundary(now)
    // The same send time the scheduler uses: the guild's listening hour.
    const sendAt = await scheduledRecapSend(
        guild.id,
        boundary,
        due ? latest : now,
    )
    const lines = [
        t('music.recap.statusOn', { channel: settings.channelId }),
        due && sendAt <= now
            ? t('music.recap.statusDueNow')
            : t('music.recap.statusNext', {
                  date: stamp(sendAt, 'F'),
                  relative: stamp(sendAt, 'R'),
              }),
    ]
    const year = yearRecapDue(boundary)
    if (
        year !== null &&
        (settings.yearPostedFor === null || settings.yearPostedFor < year)
    ) {
        lines.push(t('music.recap.statusYearNext', { year }))
    }

    const target = await resolveRecapChannel(guild, settings.channelId)
    if ('reason' in target) {
        lines.push(t('music.recap.statusChannelBroken'))
    } else if (!target.canAttach && isRecapRenderEnabled()) {
        lines.push(t('music.recap.statusNoAttach'))
    }

    const soFar = await getWeeklyRecap(guild.id, latest, now, recapIdentity)
    lines.push(
        t('music.recap.statusSoFar', {
            plays: soFar.plays,
            min: recapMinPlaysFor(
                guild.joinedTimestamp,
                nextRecapBoundary(now),
            ),
        }),
    )
    return lines.join('\n')
}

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
                .setName('preview')
                .setDescription("Privately preview this week's recap so far"),
        )
        .addSubcommand((sub) =>
            sub
                .setName('status')
                .setDescription(
                    'Show where the recap posts and when it goes out next',
                ),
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
            const sub = interaction.options.getSubcommand()
            if (sub === 'status') {
                await reply(await recapStatus(guild, t, new Date()))
                return
            }
            if (sub === 'preview') {
                // The week in progress, compared with the same days of the
                // week before, so a Wednesday preview is not set against a
                // whole week.
                const now = new Date()
                const window = { from: latestRecapBoundary(now), to: now }
                const recap = await getWeeklyRecap(
                    guild.id,
                    window.from,
                    window.to,
                    recapIdentity,
                )
                // The same minimum the scheduler applies on the coming
                // Sunday, so a new guild is not told it needs 5 plays.
                const min = recapMinPlaysFor(
                    guild.joinedTimestamp,
                    nextRecapBoundary(now),
                )
                if (recap.plays < min) {
                    await reply(
                        t('music.recap.previewNotEnough', {
                            plays: recap.plays,
                            min,
                        }),
                    )
                    return
                }
                const previous = await getPreviousRecap(
                    guild.id,
                    window,
                    guild.joinedTimestamp,
                )
                const highlights = await loadRecapHighlights(
                    guild.id,
                    window,
                    recap.plays,
                )
                const closes = nextRecapBoundary(now)
                // The text version of the post (no card, no ideas), under
                // the intro: the cards are rendered only on Sunday.
                await interaction.editReply({
                    components: [
                        new TextDisplayBuilder().setContent(
                            t('music.recap.previewIntro', {
                                date: stamp(closes, 'F'),
                                relative: stamp(closes, 'R'),
                            }),
                        ),
                        buildRecapContainer({
                            recap,
                            t,
                            guildName: guild.name,
                            previous,
                            highlights,
                            cardFile: null,
                        }),
                    ],
                    flags: MessageFlags.IsComponentsV2,
                    allowedMentions: { parse: [] },
                })
                return
            }
            if (sub === 'year') {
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
            if (sub === 'off') {
                const wasOn = await disableRecap(guild.id)
                if (wasOn) {
                    infoLog({
                        message: 'recap: disabled with /recap off',
                        data: { guildId: guild.id },
                    })
                    void recordActivationEvent(
                        guild.id,
                        'recap_disabled',
                        'command',
                    )
                }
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
