import {
    ActionRowBuilder,
    DiscordAPIError,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    type Client,
    type Guild,
    type ModalSubmitInteraction,
    type StringSelectMenuInteraction,
} from 'discord.js'
import type { TFunction } from 'i18next'
import {
    SUPPORT_GUILD_ID,
    buildBotInviteUrl,
    coerceBotLanguage,
} from '@lucky/shared/constants'
import { recordActivationEvent } from '@lucky/shared/services'
import { getPrismaClient, infoLog, warnLog } from '@lucky/shared/utils'
import { translatorFor } from '../../i18n'
import { languageForInteraction } from '../../i18n/translatorForInteraction'
import { buildTrackedInviteUrl } from '../../utils/general/trackedInviteUrl'
import { getInternalGuildIds } from '../musicManagement/internalGuilds'
import { deliverFeedback, type FeedbackCategoryValue } from '../feedbackService'

/**
 * When a guild removes the bot, one DM to its owner asking why, with fixed
 * reasons in a menu and "Other" opening a short form. Discord does not say
 * who removed the bot (the audit log is gone with the guild), so the owner
 * stands in: the text says "if it was you or your team".
 *
 * Written in the bot's own voice. Asked for by the owner of the project on 2026-12-06, a second exception to
 * the no-DM rule of decisions/2026-06-18-in-bot-growth.md, after the one in
 * dormantDm.ts. Kept narrow: one survey per person per guild ever, none if
 * the same person got one in the last 30 days, never for the project's own
 * guilds or the support server, and nothing retried. Discord only delivers a
 * DM when the person still shares a server with the bot, so most attempts
 * end as `undeliverable`; that rate is logged and kept per row.
 * REMOVAL_SURVEY_ENABLED=false turns it off.
 */

const DAY_MS = 24 * 60 * 60 * 1000
/** A person gets at most one survey in this many days, whatever the guild. */
export const REMOVAL_SURVEY_COOLDOWN_DAYS = 30
export const REMOVAL_SURVEY_SELECT_PREFIX = 'removal_survey:'
const COMMENT_FIELD_ID = 'removal_survey_comment'
const COMMENT_MAX_LENGTH = 500
const MODAL_TIMEOUT_MS = 15 * 60 * 1000

export const REMOVAL_REASONS = [
    'audio',
    'missing',
    'other_bot',
    'too_many_messages',
    'testing',
    'not_me',
    'other',
] as const
export type RemovalReason = (typeof REMOVAL_REASONS)[number]

/** Where each answer lands in the feedback inbox. */
const REASON_CATEGORY: Record<RemovalReason, FeedbackCategoryValue> = {
    audio: 'bug',
    missing: 'idea',
    other_bot: 'other',
    too_many_messages: 'other',
    testing: 'other',
    not_me: 'other',
    other: 'other',
}

const REASON_KEY: Record<RemovalReason, string> = {
    audio: 'removalSurvey.reasonAudio',
    missing: 'removalSurvey.reasonMissing',
    other_bot: 'removalSurvey.reasonOtherBot',
    too_many_messages: 'removalSurvey.reasonTooManyMessages',
    testing: 'removalSurvey.reasonTesting',
    not_me: 'removalSurvey.reasonNotMe',
    other: 'removalSurvey.reasonOther',
}

export function isRemovalSurveyEnabled(): boolean {
    const value = process.env.REMOVAL_SURVEY_ENABLED?.trim().toLowerCase()
    return value !== 'false' && value !== '0'
}

export function isRemovalReason(value: unknown): value is RemovalReason {
    return (REMOVAL_REASONS as readonly unknown[]).includes(value)
}

/** The link to add the bot back, tracked when the backend is configured. */
function reinviteUrl(): string {
    return buildTrackedInviteUrl('bot', 'removal_survey') ?? buildBotInviteUrl()
}

export function buildRemovalSurvey(
    t: TFunction,
    guildId: string,
    serverName: string,
): {
    content: string
    components: ActionRowBuilder<StringSelectMenuBuilder>[]
} {
    const menu = new StringSelectMenuBuilder()
        .setCustomId(`${REMOVAL_SURVEY_SELECT_PREFIX}${guildId}`)
        .setPlaceholder(t('removalSurvey.placeholder'))
        .addOptions(
            REMOVAL_REASONS.map((reason) => ({
                label: t(REASON_KEY[reason]),
                value: reason,
            })),
        )
    return {
        content: t('removalSurvey.body', {
            server: serverName,
            interpolation: { escapeValue: false },
        }),
        components: [
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
        ],
    }
}

/** Discord refusing the DM: DMs closed (50007), no shared server (50278). */
const CANNOT_DM: ReadonlySet<unknown> = new Set([50007, 50278])

export type RemovalSurveyOutcome =
    'sent' | 'undeliverable' | 'failed' | 'skipped' | 'claimed'

type LeavingGuild = Pick<Guild, 'id' | 'name' | 'ownerId'> & {
    available?: boolean
    preferredLocale?: string | null
}

/**
 * Called on guild leave. Claims the (person, guild) pair first, so two bot
 * processes never send twice, then sends. Never throws.
 */
export async function sendRemovalSurvey(
    client: Client,
    guild: LeavingGuild,
    now: Date = new Date(),
): Promise<RemovalSurveyOutcome> {
    try {
        if (!isRemovalSurveyEnabled()) return 'skipped'
        if (guild.available === false) return 'skipped'
        const userId = guild.ownerId
        if (!userId || userId === client.user?.id) return 'skipped'
        if (getInternalGuildIds().has(guild.id)) return 'skipped'
        if (guild.id === SUPPORT_GUILD_ID) return 'skipped'

        // Two guilds of the same owner leaving together would both pass the
        // cooldown check below: one survey per person at a time here.
        if (inFlight.has(userId)) return 'claimed'
        inFlight.add(userId)
        try {
            return await claimAndSend(client, guild, userId, now)
        } finally {
            inFlight.delete(userId)
        }
    } catch (error) {
        warnLog({
            message: 'removal survey: skipped after error',
            error,
            data: { guildId: guild.id },
        })
        return 'failed'
    }
}

/** Owners with a survey being sent in this process. */
const inFlight = new Set<string>()

/** Prisma's unique constraint violation: another process claimed the pair. */
function isUniqueViolation(error: unknown): boolean {
    return (
        typeof error === 'object' &&
        error !== null &&
        (error as { code?: unknown }).code === 'P2002'
    )
}

async function claimAndSend(
    client: Client,
    guild: LeavingGuild,
    userId: string,
    now: Date,
): Promise<RemovalSurveyOutcome> {
    const prisma = getPrismaClient()
    // The language of the guild that removed the bot (its saved choice,
    // else its Discord locale, else English), kept on the row so the
    // replies to the menu use it too. Read before the leave bookkeeping
    // clears the guild's settings.
    const language = await languageForInteraction({
        guildId: guild.id,
        guild,
    })
    const since = new Date(
        now.getTime() - REMOVAL_SURVEY_COOLDOWN_DAYS * DAY_MS,
    )
    const recent = await prisma.removalSurvey.findFirst({
        where: { userId, sentAt: { gte: since } },
        select: { id: true },
    })
    if (recent) return 'skipped'
    try {
        await prisma.removalSurvey.create({
            data: {
                userId,
                guildId: guild.id,
                guildName: guild.name.slice(0, 100),
                language,
                status: 'claimed',
            },
        })
    } catch (error) {
        if (isUniqueViolation(error)) return 'claimed'
        throw error
    }

    const t = translatorFor(language)
    let status: 'sent' | 'undeliverable' | 'failed' = 'sent'
    try {
        await client.users.send(userId, {
            ...buildRemovalSurvey(t, guild.id, guild.name),
            allowedMentions: { parse: [] },
        })
    } catch (error) {
        const code = error instanceof DiscordAPIError ? error.code : undefined
        status = CANNOT_DM.has(code) ? 'undeliverable' : 'failed'
        if (status === 'failed') {
            warnLog({
                message: 'removal survey: send failed',
                error,
                data: { guildId: guild.id, discordCode: code },
            })
        }
    }
    await prisma.removalSurvey
        .update({
            where: { userId_guildId: { userId, guildId: guild.id } },
            data: { status },
        })
        .catch((error: unknown) =>
            warnLog({ message: 'removal survey: status not saved', error }),
        )
    await recordActivationEvent(guild.id, 'removal_survey_sent', status)
    infoLog({
        message: `removal survey: ${status}`,
        data: { guildId: guild.id },
    })
    return status
}

function parseCustomId(customId: string): string | null {
    if (!customId.startsWith(REMOVAL_SURVEY_SELECT_PREFIX)) return null
    const guildId = customId.slice(REMOVAL_SURVEY_SELECT_PREFIX.length)
    return /^\d{17,20}$/.test(guildId) ? guildId : null
}

export function buildRemovalCommentModal(
    customId: string,
    t: TFunction,
): ModalBuilder {
    return new ModalBuilder()
        .setCustomId(customId)
        .setTitle(t('removalSurvey.modalTitle'))
        .addLabelComponents(
            new LabelBuilder()
                .setLabel(t('removalSurvey.commentLabel'))
                .setTextInputComponent(
                    new TextInputBuilder()
                        .setCustomId(COMMENT_FIELD_ID)
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(true)
                        .setMaxLength(COMMENT_MAX_LENGTH),
                ),
        )
}

/**
 * Claims the answer: only the first one per survey wins (a double click, or
 * a second pick while the "Other" form is open, finds answeredAt set).
 * Resolves to false when the survey was already answered or is missing.
 */
async function claimAnswer(
    userId: string,
    guildId: string,
    reason: RemovalReason,
    comment: string,
): Promise<boolean> {
    try {
        const { count } = await getPrismaClient().removalSurvey.updateMany({
            where: { userId, guildId, answeredAt: null },
            data: { reason, comment: comment || null, answeredAt: new Date() },
        })
        return count === 1
    } catch (error) {
        warnLog({ message: 'removal survey: answer not saved', error })
        return false
    }
}

/** Sends a claimed answer to the feedback channel and logs it. */
async function forwardAnswer(
    client: StringSelectMenuInteraction['client'],
    guildId: string,
    reason: RemovalReason,
    comment: string,
    locale: string,
): Promise<void> {
    await deliverFeedback(client, {
        guildId,
        category: REASON_CATEGORY[reason],
        text: comment
            ? `[removal survey] ${reason}\n\n${comment}`
            : `[removal survey] ${reason}`,
        context: { source: 'removal_survey', locale },
    })
    await recordActivationEvent(guildId, 'removal_survey_answer', reason)
    infoLog({ message: 'removal survey: answered', data: { guildId, reason } })
}

/** The answered DM: the question stays, the menu goes, the thanks shows. */
function answeredContent(
    t: TFunction,
    original: string,
    reason: RemovalReason,
): string {
    return `${original}\n\n${t('removalSurvey.answered', {
        reason: t(REASON_KEY[reason]),
        url: reinviteUrl(),
        interpolation: { escapeValue: false },
    })}`
}

/** The menu on the DM. Works in DMs, where there is no guild. */
export async function handleRemovalSurveySelect(
    interaction: StringSelectMenuInteraction,
): Promise<void> {
    const guildId = parseCustomId(interaction.customId)
    if (!guildId) return
    const reason = interaction.values[0]
    if (!isRemovalReason(reason)) return
    const userId = interaction.user.id

    const row = await getPrismaClient()
        .removalSurvey.findUnique({
            where: { userId_guildId: { userId, guildId } },
        })
        .catch(() => null)
    // Same language as the DM: the guild's, English when unknown.
    const t = translatorFor(coerceBotLanguage(row?.language))
    if (!row || row.answeredAt) {
        await interaction.reply({
            content: t('removalSurvey.alreadyAnswered'),
            flags: MessageFlags.Ephemeral,
        })
        return
    }

    if (reason !== 'other') {
        if (!(await claimAnswer(userId, guildId, reason, ''))) {
            await interaction.reply({
                content: t('removalSurvey.alreadyAnswered'),
                flags: MessageFlags.Ephemeral,
            })
            return
        }
        await interaction.update({
            content: answeredContent(t, interaction.message.content, reason),
            components: [],
        })
        await forwardAnswer(
            interaction.client,
            guildId,
            reason,
            '',
            interaction.locale,
        )
        return
    }

    // "Other" is claimed only when the form is sent, so closing the form
    // leaves the menu usable.
    const customId = `removal_survey_modal_${interaction.id}`
    await interaction.showModal(buildRemovalCommentModal(customId, t))
    const submit: ModalSubmitInteraction | null = await interaction
        .awaitModalSubmit({
            filter: (i) => i.user.id === userId && i.customId === customId,
            time: MODAL_TIMEOUT_MS,
        })
        .catch(() => null)
    if (!submit) return
    const comment = submit.fields
        .getTextInputValue(COMMENT_FIELD_ID)
        .trim()
        .slice(0, COMMENT_MAX_LENGTH)
    if (!(await claimAnswer(userId, guildId, reason, comment))) {
        await submit.reply({
            content: t('removalSurvey.alreadyAnswered'),
            flags: MessageFlags.Ephemeral,
        })
        return
    }
    if (submit.isFromMessage()) {
        await submit.update({
            content: answeredContent(t, interaction.message.content, reason),
            components: [],
        })
    } else {
        await submit.reply({
            content: t('removalSurvey.thanks'),
            flags: MessageFlags.Ephemeral,
        })
    }
    await forwardAnswer(
        interaction.client,
        guildId,
        reason,
        comment,
        submit.locale,
    )
}
