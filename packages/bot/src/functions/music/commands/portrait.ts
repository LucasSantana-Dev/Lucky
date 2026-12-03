import { SlashCommandBuilder } from '@discordjs/builders'
import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    type ChatInputCommandInteraction,
} from 'discord.js'
import type { TFunction } from 'i18next'
import { TOP_GG_VOTE_URL } from '@lucky/shared/constants'
import { telemetryLog } from '@lucky/shared/utils'
import Command from '../../../models/Command'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { requireGuild } from '../../../utils/command/commandValidations'
import {
    languageForInteraction,
    translatorForInteraction,
} from '../../../i18n/translatorForInteraction'
import {
    MIN_PORTRAIT_PLAYS,
    renderPortrait,
} from '@lucky/shared/services/render/portraitCard'
import { portraitLanguage } from '@lucky/shared/services/render/portraitText'
import { isRecapRenderEnabled } from '../../../config/featureFlags'
import { portraitUnlockedUntil } from '@lucky/shared/services/render/portraitAccess'
import { rememberPortrait } from '../../../services/portrait/portraitCache'

export const PORTRAIT_SHARE_BUTTON_ID = 'portrait_share'
export const PORTRAIT_FILE_NAME = 'lucky-portrait.jpg'

function stamp(date: Date, style: 'R' | 't'): string {
    return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`
}

export function voteRow(t: TFunction): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setURL(TOP_GG_VOTE_URL)
            .setLabel(t('music.portrait.voteButton'))
            .setEmoji('💛')
            .setStyle(ButtonStyle.Link),
    )
}

export function shareRow(t: TFunction): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(PORTRAIT_SHARE_BUTTON_ID)
            .setLabel(t('music.portrait.shareButton'))
            .setEmoji('📣')
            .setStyle(ButtonStyle.Primary),
    )
}

/** Why the card could not be drawn, for the member. */
export function portraitFailureText(
    t: TFunction,
    result: { reason: 'not_enough' | 'unavailable'; plays: number },
): string {
    return result.reason === 'not_enough'
        ? t('music.portrait.notEnough', {
              count: result.plays,
              min: MIN_PORTRAIT_PLAYS,
          })
        : t('music.portrait.unavailable')
}

async function sendPortrait(
    interaction: ChatInputCommandInteraction,
    t: TFunction,
    until: Date,
): Promise<void> {
    const guildId = interaction.guildId as string
    const displayName =
        interaction.member && 'displayName' in interaction.member
            ? interaction.member.displayName
            : interaction.user.displayName
    const result = await renderPortrait(
        interaction.user.id,
        displayName,
        guildId,
        portraitLanguage(await languageForInteraction(interaction)),
        { renderEnabled: isRecapRenderEnabled() },
    )
    if (!result.ok) {
        telemetryLog('portrait', { guildId, kind: result.reason })
        await interaction.editReply({
            content: portraitFailureText(t, result),
            allowedMentions: { parse: [] },
        })
        return
    }
    rememberPortrait(interaction.user.id, guildId, result.jpeg)
    telemetryLog('portrait', { guildId, kind: 'rendered' })
    await interaction.editReply({
        content: t('music.portrait.ready', { until: stamp(until, 't') }),
        files: [
            new AttachmentBuilder(result.jpeg, { name: PORTRAIT_FILE_NAME }),
        ],
        components: [shareRow(t)],
        allowedMentions: { parse: [] },
    })
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('portrait')
        .setDescription(
            '🖼️ Your music portrait: your artists and songs of the last 30 days',
        ),
    category: 'music',
    execute: async ({ interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        // Acknowledge first: rendering can outlast Discord's 3 s window.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
        const t = await translatorForInteraction(interaction)

        const until = await portraitUnlockedUntil(interaction.user.id)
        if (!until) {
            telemetryLog('portrait', {
                guildId: interaction.guildId ?? undefined,
                kind: 'locked',
            })
            await interaction.editReply({
                content: t('music.portrait.locked'),
                components: [voteRow(t)],
                allowedMentions: { parse: [] },
            })
            return
        }
        await sendPortrait(interaction, t, until)
    },
})
