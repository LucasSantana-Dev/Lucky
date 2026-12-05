import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    type ButtonInteraction,
    type GuildMember,
} from 'discord.js'
import type { TFunction } from 'i18next'
import { errorLog, telemetryLog } from '@lucky/shared/utils'
import {
    languageForInteraction,
    translatorForInteraction,
} from '../../i18n/translatorForInteraction'
import {
    MIN_PORTRAIT_PLAYS,
    renderPortrait,
    type PortraitResult,
} from '@lucky/shared/services/render/portraitCard'
import { portraitLanguage } from '@lucky/shared/services/render/portraitText'
import { isRecapRenderEnabled } from '../../config/featureFlags'
import {
    recallPortrait,
    rememberPortrait,
} from '../../services/portrait/portraitCache'

export { RECAP_YEAR_MINE_BUTTON_ID } from '../../services/recap/recapYear'

/** "Share in the channel" on the private "my retrospective" card. */
export const RECAP_YEAR_MINE_SHARE_ID = 'recap_year_mine_share'
export const YEAR_MINE_FILE = 'minha-retrospectiva.jpg'

/** The portrait cache is per member and guild: keep these cards apart. */
const cacheGuild = (guildId: string, year: number) => `year${year}:${guildId}`

/** Private messages whose share is running: a double click posts once. */
const sharing = new Set<string>()

/**
 * The retrospective's year: the year the clicked message was posted in, so a
 * click in January on December's post still means December's year.
 */
export function yearOfPost(interaction: ButtonInteraction): number {
    const posted = interaction.message?.createdAt ?? new Date()
    return posted.getUTCFullYear()
}

function shareRow(t: TFunction): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(RECAP_YEAR_MINE_SHARE_ID)
            .setLabel(t('music.portrait.shareButton'))
            .setEmoji('📣')
            .setStyle(ButtonStyle.Primary),
    )
}

function failureText(
    t: TFunction,
    result: Extract<PortraitResult, { ok: false }>,
    year: number,
): string {
    return result.reason === 'not_enough'
        ? t('music.recap.yearMineNotEnough', {
              count: result.plays,
              min: MIN_PORTRAIT_PLAYS,
              year,
          })
        : t('music.portrait.unavailable')
}

async function render(
    interaction: ButtonInteraction,
    guildId: string,
    year: number,
): Promise<PortraitResult> {
    const member = interaction.member as GuildMember | null
    return renderPortrait(
        interaction.user.id,
        member?.displayName ?? interaction.user.displayName,
        guildId,
        portraitLanguage(await languageForInteraction(interaction)),
        { renderEnabled: isRecapRenderEnabled(), year: { year, guildId } },
    )
}

/**
 * "My retrospective": the member's own requests in this server this year,
 * as far back as track history goes, drawn on the portrait card. Free for
 * everyone (no vote), private until they share it.
 */
export async function handleYearMineButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const guildId = interaction.guildId
    if (!guildId) return
    // Rendering can outlast Discord's 3 s window.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral })
    const t = await translatorForInteraction(interaction)
    const year = yearOfPost(interaction)
    const result = await render(interaction, guildId, year)
    if (!result.ok) {
        telemetryLog('recap_year_mine', { guildId, kind: result.reason })
        await interaction.editReply({
            content: failureText(t, result, year),
            allowedMentions: { parse: [] },
        })
        return
    }
    rememberPortrait(
        interaction.user.id,
        cacheGuild(guildId, year),
        result.jpeg,
    )
    telemetryLog('recap_year_mine', { guildId, kind: 'rendered' })
    await interaction.editReply({
        content: t('music.recap.yearMineReady', { year }),
        files: [new AttachmentBuilder(result.jpeg, { name: YEAR_MINE_FILE })],
        components: [shareRow(t)],
        allowedMentions: { parse: [] },
    })
}

/**
 * "Share in the channel" on the private card: posts it in the channel,
 * naming the member without pinging them. The private message loses its
 * button so the card is shared once.
 */
export async function handleYearMineShareButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const guildId = interaction.guildId
    if (!guildId) return
    const messageId = interaction.message?.id ?? interaction.id
    if (sharing.has(messageId)) {
        await interaction.deferUpdate().catch(() => undefined)
        return
    }
    sharing.add(messageId)
    try {
        await interaction.deferUpdate()
        await share(interaction, guildId)
    } finally {
        sharing.delete(messageId)
    }
}

async function share(
    interaction: ButtonInteraction,
    guildId: string,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const reply = (content: string) =>
        interaction.followUp({ content, flags: MessageFlags.Ephemeral })
    const userId = interaction.user.id
    const year = yearOfPost(interaction)

    let jpeg = recallPortrait(userId, cacheGuild(guildId, year))
    if (!jpeg) {
        // The card expired from memory: render it again.
        const result = await render(interaction, guildId, year)
        if (!result.ok) {
            telemetryLog('recap_year_mine', { guildId, kind: result.reason })
            await reply(failureText(t, result, year))
            return
        }
        jpeg = result.jpeg
    }

    const channel = interaction.channel
    if (!channel?.isSendable()) {
        await reply(t('music.portrait.shareFailed'))
        return
    }
    try {
        await channel.send({
            content: t('music.recap.yearMineShared', {
                user: `<@${userId}>`,
                year,
            }),
            files: [new AttachmentBuilder(jpeg, { name: YEAR_MINE_FILE })],
            allowedMentions: { parse: [] },
        })
    } catch (error) {
        errorLog({
            message: 'recap year mine share: send failed',
            error,
            data: { guildId },
        })
        await reply(t('music.portrait.shareFailed'))
        return
    }
    telemetryLog('recap_year_mine', { guildId, kind: 'shared' })
    await interaction.editReply({ components: [] }).catch(() => undefined)
}
