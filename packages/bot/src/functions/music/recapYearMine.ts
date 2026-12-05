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

/** "Share in the channel" on the private card; the year follows a colon. */
export const RECAP_YEAR_MINE_SHARE_ID = 'recap_year_mine_share'
export const YEAR_MINE_FILE = 'minha-retrospectiva.jpg'

/** The portrait cache is per member and guild: keep these cards apart. */
const cacheGuild = (guildId: string, year: number) => `year${year}:${guildId}`

/** Private messages whose share is running: a double click posts once. */
const sharing = new Set<string>()
/**
 * Private messages already shared: if removing the button fails after the
 * post, a later click still does not post the card again.
 */
const shared = new Set<string>()
const SHARED_LIMIT = 1000

/**
 * The retrospective's year: the year the clicked message was posted in, so a
 * click in January on December's post still means December's year.
 */
export function yearOfPost(interaction: ButtonInteraction): number {
    const posted = interaction.message?.createdAt ?? new Date()
    return posted.getUTCFullYear()
}

/**
 * The share button carries the retrospective's year: the private card is
 * created at the click, so its own date can be a year later than the post.
 */
export function yearMineShareId(year: number): string {
    return `${RECAP_YEAR_MINE_SHARE_ID}:${year}`
}

/** Whether a button custom id is this share button, for any year. */
export function isYearMineShareId(id: string): boolean {
    return (
        id === RECAP_YEAR_MINE_SHARE_ID ||
        id.startsWith(`${RECAP_YEAR_MINE_SHARE_ID}:`)
    )
}

/** The year carried by the share button; the post's date when absent. */
function yearOfShare(interaction: ButtonInteraction): number {
    const raw = interaction.customId?.split(':')[1]
    const year = raw ? Number(raw) : NaN
    return Number.isInteger(year) ? year : yearOfPost(interaction)
}

function shareRow(
    t: TFunction,
    year: number,
): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(yearMineShareId(year))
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
        components: [shareRow(t, year)],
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
    if (sharing.has(messageId) || shared.has(messageId)) {
        await interaction.deferUpdate().catch(() => undefined)
        return
    }
    sharing.add(messageId)
    try {
        await interaction.deferUpdate()
        if (await share(interaction, guildId)) {
            if (shared.size >= SHARED_LIMIT) shared.clear()
            shared.add(messageId)
        }
    } finally {
        sharing.delete(messageId)
    }
}

/** Posts the card in the channel; true once it was posted. */
async function share(
    interaction: ButtonInteraction,
    guildId: string,
): Promise<boolean> {
    const t = await translatorForInteraction(interaction)
    const reply = (content: string) =>
        interaction.followUp({ content, flags: MessageFlags.Ephemeral })
    const userId = interaction.user.id
    const year = yearOfShare(interaction)

    let jpeg = recallPortrait(userId, cacheGuild(guildId, year))
    if (!jpeg) {
        // The card expired from memory: render it again.
        const result = await render(interaction, guildId, year)
        if (!result.ok) {
            telemetryLog('recap_year_mine', { guildId, kind: result.reason })
            await reply(failureText(t, result, year))
            return false
        }
        jpeg = result.jpeg
    }

    const channel = interaction.channel
    if (!channel?.isSendable()) {
        await reply(t('music.portrait.shareFailed'))
        return false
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
        return false
    }
    telemetryLog('recap_year_mine', { guildId, kind: 'shared' })
    await interaction.editReply({ components: [] }).catch(() => undefined)
    return true
}

/** Test hook. */
export function resetYearMineShares(): void {
    sharing.clear()
    shared.clear()
}
