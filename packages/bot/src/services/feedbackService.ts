import {
    ModalBuilder,
    LabelBuilder,
    TextInputBuilder,
    TextInputStyle,
    StringSelectMenuBuilder,
    type ChatInputCommandInteraction,
    type ButtonInteraction,
    type ModalSubmitInteraction,
} from 'discord.js'
import type { TFunction } from 'i18next'
import {
    getPrismaClient,
    createEmbed,
    warnLog,
    errorLog,
    infoLog,
    EMBED_COLORS,
} from '@lucky/shared/utils'
import type { Prisma } from '@lucky/shared/utils'
import { DatabaseService } from '@lucky/shared/services'
import {
    SUPPORT_SERVER_INVITE_URL,
    DEFAULT_BOT_LANGUAGE,
} from '@lucky/shared/constants'
import { interactionReply } from '../utils/general/interactionReply'
import { translatorForInteraction } from '../i18n/translatorForInteraction'
import { translatorFor } from '../i18n'
import { buildFeedbackFixedButtonRow } from './feedbackFixNotice'
import { recordFeedbackInInbox } from './supportInbox'

// Two entry points (`/feedback`, and the "Report this" button on a command
// error — see commandsHandler.ts) funnel into this one module (#2477).

export const FEEDBACK_TEXT_MAX_LENGTH = 1000
export const FEEDBACK_RATE_LIMIT = 3
export const FEEDBACK_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000

const FEEDBACK_WHAT_HAPPENED_FIELD_ID = 'feedback_what_happened'
const FEEDBACK_EXPECTED_FIELD_ID = 'feedback_expected'
const FEEDBACK_CATEGORY_FIELD_ID = 'feedback_category'
const FEEDBACK_NOTIFY_FIELD_ID = 'feedback_notify'
const FEEDBACK_NOTIFY_YES = 'yes'
const FEEDBACK_NOTIFY_NO = 'no'

/** Prefix for the "Report this" button's custom id. Parsed by
 * feedbackButtonHandler.ts; built by commandsHandler.ts's error reply. */
export const FEEDBACK_REPORT_BUTTON_PREFIX = 'feedback_report:'

/** Command name recorded for answers to the admin prompt
 * (adminFeedbackPrompt.ts). Its button asks "What's missing?", so its form
 * asks only that and the answer is stored as an idea. */
export const ADMIN_PROMPT_FEEDBACK_SOURCE = 'admin_prompt'

// Lazy singleton, not a module-scope instantiation: buildFeedbackReportCustomId
// (a pure function) is imported by commandsHandler.ts just to build the
// "Report this" button, and that import must not have the side effect of
// constructing a DatabaseService.
let databaseServiceInstance: DatabaseService | null = null
function getFeedbackDatabaseService(): DatabaseService {
    if (!databaseServiceInstance) {
        databaseServiceInstance = new DatabaseService()
    }
    return databaseServiceInstance
}

export type FeedbackCategoryValue = 'bug' | 'idea' | 'other'
const FEEDBACK_CATEGORY_VALUES: readonly FeedbackCategoryValue[] = [
    'bug',
    'idea',
    'other',
]
function isFeedbackCategoryValue(
    value: string | undefined,
): value is FeedbackCategoryValue {
    return (FEEDBACK_CATEGORY_VALUES as readonly string[]).includes(value ?? '')
}

export type FeedbackSubmissionContext = {
    commandName?: string
    sentryEventId?: string
}

type ModalSourceInteraction = ChatInputCommandInteraction | ButtonInteraction

const TRANSLATOR_RESOLUTION_DEADLINE_MS = 1500

/**
 * Resolves the interaction's translator with a hard deadline, falling back to
 * the bot's default-language translator if resolution doesn't finish in time.
 * `translatorForInteraction` is cached per guild but occasionally does a real
 * database read on a cold cache; both /feedback and the "Report this" button
 * must call `showModal()` inside Discord's ~3s interaction-ack window, so a
 * slow lookup here must never eat into that budget (#2477 review).
 */
export async function resolveFeedbackTranslator(
    interaction: Parameters<typeof translatorForInteraction>[0],
): Promise<TFunction> {
    const timeout = new Promise<TFunction>((resolve) => {
        setTimeout(
            () => resolve(translatorFor(DEFAULT_BOT_LANGUAGE)),
            TRANSLATOR_RESOLUTION_DEADLINE_MS,
        )
    })
    return Promise.race([translatorForInteraction(interaction), timeout])
}

/** Builds the `feedback_report:<commandName>:<sentryEventId>` custom id for the
 * "Report this" button. `sentryEventId` is omitted (empty segment) when Sentry
 * is disabled or capture failed. */
export function buildFeedbackReportCustomId(
    commandName: string,
    sentryEventId?: string,
): string {
    return `${FEEDBACK_REPORT_BUTTON_PREFIX}${commandName}:${sentryEventId ?? ''}`
}

/** Parses a `feedback_report:` custom id back into its command name and
 * (optional) Sentry event id. Returns `null` for a malformed id. */
export function parseFeedbackReportCustomId(
    customId: string,
): { commandName: string; sentryEventId?: string } | null {
    if (!customId.startsWith(FEEDBACK_REPORT_BUTTON_PREFIX)) return null
    const rest = customId.slice(FEEDBACK_REPORT_BUTTON_PREFIX.length)
    const [commandName, sentryEventId] = rest.split(':')
    if (!commandName) return null
    return {
        commandName,
        sentryEventId: sentryEventId ? sentryEventId : undefined,
    }
}

/** Builds the `/feedback` modal: a required "what happened" paragraph, an
 * optional "what did you expect" paragraph, and a bug/idea/other category
 * select. Category is a real select menu (not a text field) via LabelBuilder
 * — discord.js 14.27 / @discordjs/builders support a StringSelectMenuBuilder
 * wrapped in a LabelBuilder inside a modal (ModalSubmitFields.getStringSelectValues). */
export function buildFeedbackModal(
    customId: string,
    t: TFunction,
): ModalBuilder {
    return new ModalBuilder()
        .setCustomId(customId)
        .setTitle(t('feedback.modal.title'))
        .addLabelComponents(
            new LabelBuilder()
                .setLabel(t('feedback.modal.whatHappenedLabel'))
                .setTextInputComponent(
                    new TextInputBuilder()
                        .setCustomId(FEEDBACK_WHAT_HAPPENED_FIELD_ID)
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(true)
                        .setMaxLength(FEEDBACK_TEXT_MAX_LENGTH),
                ),
            new LabelBuilder()
                .setLabel(t('feedback.modal.expectedLabel'))
                .setTextInputComponent(
                    new TextInputBuilder()
                        .setCustomId(FEEDBACK_EXPECTED_FIELD_ID)
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(false)
                        .setMaxLength(FEEDBACK_TEXT_MAX_LENGTH),
                ),
            new LabelBuilder()
                .setLabel(t('feedback.modal.categoryLabel'))
                .setStringSelectMenuComponent(
                    new StringSelectMenuBuilder()
                        .setCustomId(FEEDBACK_CATEGORY_FIELD_ID)
                        .addOptions(
                            {
                                label: t('feedback.categories.bug'),
                                value: 'bug',
                            },
                            {
                                label: t('feedback.categories.idea'),
                                value: 'idea',
                            },
                            {
                                label: t('feedback.categories.other'),
                                value: 'other',
                            },
                        ),
                ),
            // Opt-in for the fix notice. Optional and with no default: an
            // untouched field means "no", so no user id is stored (#2477).
            new LabelBuilder()
                .setLabel(t('feedback.modal.notifyLabel'))
                .setStringSelectMenuComponent(
                    new StringSelectMenuBuilder()
                        .setCustomId(FEEDBACK_NOTIFY_FIELD_ID)
                        .setRequired(false)
                        .addOptions(
                            {
                                label: t('feedback.modal.notifyYes'),
                                value: FEEDBACK_NOTIFY_YES,
                            },
                            {
                                label: t('feedback.modal.notifyNo'),
                                value: FEEDBACK_NOTIFY_NO,
                            },
                        ),
                ),
        )
}

/** The admin prompt's form: the question its button asked and nothing else.
 * The full form opens with "What happened?" and requires a bug/idea/other
 * pick, which does not fit someone who was asked what is missing. */
function buildAdminPromptModal(customId: string, t: TFunction): ModalBuilder {
    return new ModalBuilder()
        .setCustomId(customId)
        .setTitle(t('feedback.modal.title'))
        .addLabelComponents(
            new LabelBuilder()
                .setLabel(t('music.adminPrompt.feedbackButton'))
                .setTextInputComponent(
                    new TextInputBuilder()
                        .setCustomId(FEEDBACK_WHAT_HAPPENED_FIELD_ID)
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(true)
                        .setMaxLength(FEEDBACK_TEXT_MAX_LENGTH),
                ),
        )
}

/** Prefix of the feedback modal's custom id. The modal's submit is routed by
 * eventHandler.ts on this prefix, so a submit is handled however long the
 * person took to write it, and by whichever bot process receives it. */
export const FEEDBACK_MODAL_PREFIX = 'feedback_modal'

// Discord caps a custom id at 100 characters.
const CUSTOM_ID_MAX_LENGTH = 100

/** Builds `feedback_modal:<commandName>:<sentryEventId>`, carrying the
 * report's context inside the modal itself instead of in a collector. */
export function buildFeedbackModalCustomId(
    context: FeedbackSubmissionContext = {},
): string {
    const id = `${FEEDBACK_MODAL_PREFIX}:${context.commandName ?? ''}:${context.sentryEventId ?? ''}`
    return id.length <= CUSTOM_ID_MAX_LENGTH
        ? id
        : `${FEEDBACK_MODAL_PREFIX}:${context.commandName ?? ''}:`.slice(
              0,
              CUSTOM_ID_MAX_LENGTH,
          )
}

/** Reads the context back from a feedback modal's custom id. Returns `null`
 * for any other custom id, including the older `feedback_modal_<id>` form:
 * that one is still owned by the old process's collector during a deploy,
 * and handling it here too could store the report twice. */
export function parseFeedbackModalCustomId(
    customId: string,
): FeedbackSubmissionContext | null {
    if (!customId.startsWith(FEEDBACK_MODAL_PREFIX)) return null
    const rest = customId.slice(FEEDBACK_MODAL_PREFIX.length)
    if (!rest.startsWith(':')) return null
    const [commandName, sentryEventId] = rest.slice(1).split(':')
    return {
        ...(commandName ? { commandName } : {}),
        ...(sentryEventId ? { sentryEventId } : {}),
    }
}

/** Shows the feedback modal on `source` (a slash command or a button). The
 * submit is not awaited here: it arrives as its own interaction and is
 * handled by handleFeedbackModalSubmit (feedbackButtonHandler.ts). Waiting
 * on a collector lost every submit sent after its 5 minute window, or after
 * a restart or a guild handover between bot processes, with nothing logged
 * (11/12: 1 of 4 reports from one person reached the channel). */
export async function openFeedbackModal(
    source: ModalSourceInteraction,
    t: TFunction,
    context: FeedbackSubmissionContext = {},
): Promise<void> {
    const buildModal =
        context.commandName === ADMIN_PROMPT_FEEDBACK_SOURCE
            ? buildAdminPromptModal
            : buildFeedbackModal
    await source.showModal(buildModal(buildFeedbackModalCustomId(context), t))
    infoLog({
        message: 'feedback: modal opened',
        data: {
            guildId: source.guildId,
            source: context.commandName ?? 'feedback_command',
        },
    })
}

type FeedbackChannelPayload = {
    feedbackId?: string
    wantsFixNotice: boolean
    guildId: string
    category: FeedbackCategoryValue
    text: string
    context: Record<string, unknown>
}

/** Posts the feedback embed to FEEDBACK_CHANNEL_ID. No-ops with a warning log
 * when the env var is unset (#2477 acceptance) or the channel can't be
 * reached — a delivery failure here must never block persistence or the
 * user-facing thank-you reply. */
async function postFeedbackToChannel(
    client: ModalSubmitInteraction['client'],
    payload: FeedbackChannelPayload,
): Promise<boolean> {
    const channelId = process.env.FEEDBACK_CHANNEL_ID
    if (!channelId) {
        warnLog({
            message:
                'FEEDBACK_CHANNEL_ID not configured; skipping feedback channel post',
        })
        return false
    }

    try {
        const channel = await client.channels.fetch(channelId).catch(() => null)
        if (!channel || !channel.isSendable()) {
            warnLog({
                message: 'Feedback channel unavailable',
                data: { channelId },
            })
            return false
        }

        const fields = [
            { name: 'Guild', value: payload.guildId, inline: true },
            {
                name: 'Members',
                value: String(payload.context.guildMemberCount ?? 'unknown'),
                inline: true,
            },
            {
                name: 'Locale',
                value: String(payload.context.locale ?? 'unknown'),
                inline: true,
            },
            ...(payload.context.command
                ? [
                      {
                          name: 'Command',
                          value: String(payload.context.command),
                          inline: true,
                      },
                  ]
                : []),
            ...(payload.context.sentryEventId
                ? [
                      {
                          name: 'Sentry',
                          value: String(payload.context.sentryEventId),
                          inline: true,
                      },
                  ]
                : []),
            {
                name: 'Fix notice',
                value: payload.wantsFixNotice ? 'yes' : 'no',
                inline: true,
            },
            ...(payload.feedbackId
                ? [{ name: 'ID', value: payload.feedbackId, inline: true }]
                : []),
            { name: 'Feedback', value: payload.text.slice(0, 1024) },
        ]

        const embed = createEmbed({
            title: `New ${payload.category} report`,
            fields,
            color: EMBED_COLORS.INFO,
            timestamp: true,
        })

        await channel.send({
            embeds: [embed],
            components: payload.feedbackId
                ? [buildFeedbackFixedButtonRow(payload.feedbackId)]
                : [],
            allowedMentions: { parse: [] },
        })
        return true
    } catch (error) {
        warnLog({ message: 'Failed to post feedback to channel', error })
        return false
    }
}

/** Every user-facing reply from this pipeline is ephemeral with mentions
 * suppressed — factored out so submitFeedback reads as named pipeline steps
 * instead of five near-identical interactionReply blocks. */
async function replyEphemeral(
    modalSubmit: ModalSubmitInteraction,
    content: string,
): Promise<void> {
    await interactionReply({
        interaction: modalSubmit,
        content: { content, ephemeral: true, allowedMentions: { parse: [] } },
    })
}

/** 3/hour/user, fail-open on a database error (a rate-limit check that can't
 * reach the database must never block a real submission). */
async function isWithinFeedbackRateLimit(userId: string): Promise<boolean> {
    const result = await getFeedbackDatabaseService().checkRateLimit(
        `feedback:${userId}`,
        FEEDBACK_RATE_LIMIT,
        FEEDBACK_RATE_LIMIT_WINDOW_MS,
    )
    if (result.isFailure()) {
        errorLog({
            message: 'Feedback rate limit check failed; proceeding (fail-open)',
            error: result.getError(),
        })
        return true
    }
    return result.getData() !== false
}

type ParsedFeedbackFields = {
    category: FeedbackCategoryValue
    text: string
    wantsFixNotice: boolean
}

function readFixNoticeOptIn(modalSubmit: ModalSubmitInteraction): boolean {
    try {
        return (
            modalSubmit.fields.getStringSelectValues(
                FEEDBACK_NOTIFY_FIELD_ID,
            )[0] === FEEDBACK_NOTIFY_YES
        )
    } catch {
        // Left empty, or a modal from before this field existed.
        return false
    }
}

function readCategory(
    modalSubmit: ModalSubmitInteraction,
    context: FeedbackSubmissionContext,
): string | undefined {
    try {
        return modalSubmit.fields.getStringSelectValues(
            FEEDBACK_CATEGORY_FIELD_ID,
        )[0]
    } catch (error) {
        // The admin prompt's form has no category field.
        if (context.commandName === ADMIN_PROMPT_FEEDBACK_SOURCE) return 'idea'
        throw error
    }
}

/** Parses and validates the modal's fields. Returns `null` when the category
 * is outside bug/idea/other — a forged/replayed interaction is not bound by
 * the modal's own select options (#2477 review). */
function extractFeedbackFields(
    modalSubmit: ModalSubmitInteraction,
    context: FeedbackSubmissionContext,
): ParsedFeedbackFields | null {
    const rawCategory = readCategory(modalSubmit, context)
    if (!isFeedbackCategoryValue(rawCategory)) return null

    const whatHappened = modalSubmit.fields.getTextInputValue(
        FEEDBACK_WHAT_HAPPENED_FIELD_ID,
    )
    let expected: string
    try {
        expected = modalSubmit.fields.getTextInputValue(
            FEEDBACK_EXPECTED_FIELD_ID,
        )
    } catch {
        expected = ''
    }

    return {
        category: rawCategory,
        text: expected
            ? `${whatHappened}\n\nExpected: ${expected}`
            : whatHappened,
        wantsFixNotice: readFixNoticeOptIn(modalSubmit),
    }
}

function buildFeedbackContext(
    modalSubmit: ModalSubmitInteraction,
    context: FeedbackSubmissionContext,
): Record<string, unknown> {
    return {
        guildMemberCount: modalSubmit.guild?.memberCount,
        locale: modalSubmit.locale,
        ...(context.commandName ? { command: context.commandName } : {}),
        ...(context.sentryEventId
            ? { sentryEventId: context.sentryEventId }
            : {}),
    }
}

/** The two delivery side effects: the durable row, then the (best-effort)
 * channel post. Resolves to whether the report reached the feedback channel
 * with its "Mark fixed" button (no button, no fix notice). */
async function persistFeedback(
    modalSubmit: ModalSubmitInteraction,
    guildId: string,
    fields: ParsedFeedbackFields,
    feedbackContext: Record<string, unknown>,
): Promise<boolean> {
    const prisma = getPrismaClient()
    const created = (await prisma.userFeedback.create({
        data: {
            guildId,
            category: fields.category,
            text: fields.text,
            context: feedbackContext as unknown as Prisma.InputJsonValue,
            // Only with the author's opt-in: who to tell when it is fixed.
            ...(fields.wantsFixNotice
                ? {
                      notifyUserId: modalSubmit.user.id,
                      notifyChannelId: modalSubmit.channelId ?? null,
                  }
                : {}),
        },
    })) as { id?: string } | null

    if (created?.id) {
        await recordFeedbackInInbox({
            feedbackId: created.id,
            guildId,
            category: fields.category,
            text: fields.text,
            sentryEventId: feedbackContext.sentryEventId as string | undefined,
        })
    }

    const posted = await postFeedbackToChannel(modalSubmit.client, {
        feedbackId: created?.id,
        wantsFixNotice: fields.wantsFixNotice,
        guildId,
        category: fields.category,
        text: fields.text,
        context: feedbackContext,
    })
    const canNotify = posted && Boolean(created?.id)
    if (fields.wantsFixNotice && !canNotify && created?.id) {
        // No "Mark fixed" button exists for this report, so the stored ids
        // could never be used: drop them right away.
        await prisma.userFeedback
            .update({
                where: { id: created.id },
                data: { notifyUserId: null, notifyChannelId: null },
            })
            .catch((error: unknown) =>
                warnLog({ message: 'Failed to clear fix-notice ids', error }),
            )
    }
    return canNotify
}

/**
 * Stores and delivers feedback that did not come through the /feedback modal
 * (the one-time DM to a quiet guild, dormantDm.ts): the durable row, the
 * support inbox and the feedback channel post. No fix notice is offered, so
 * no user id is kept. Never throws; resolves to whether the channel got it.
 */
export async function deliverFeedback(
    client: ModalSubmitInteraction['client'],
    payload: {
        guildId: string
        category: FeedbackCategoryValue
        text: string
        context: Record<string, unknown>
    },
): Promise<boolean> {
    try {
        const created = (await getPrismaClient().userFeedback.create({
            data: {
                guildId: payload.guildId,
                category: payload.category,
                text: payload.text,
                context: payload.context as unknown as Prisma.InputJsonValue,
            },
        })) as { id?: string } | null
        if (created?.id) {
            await recordFeedbackInInbox({
                feedbackId: created.id,
                guildId: payload.guildId,
                category: payload.category,
                text: payload.text,
            })
        }
        return await postFeedbackToChannel(client, {
            wantsFixNotice: false,
            ...payload,
        })
    } catch (error) {
        warnLog({ message: 'Failed to deliver feedback', error })
        return false
    }
}

/** Core submission path shared by both entry points: rate limit, persist,
 * deliver to the feedback channel, reply with thanks + the support invite.
 * Stores no user id (#2477 acceptance) unless the author opts in to the fix
 * notice in the modal; then only their id and the channel id, used once to tell
 * them the fix shipped (see feedbackFixNotice.ts). */
export async function submitFeedback(
    modalSubmit: ModalSubmitInteraction,
    context: FeedbackSubmissionContext,
    t: TFunction,
): Promise<void> {
    const guildId = modalSubmit.guildId
    if (!guildId) {
        await replyEphemeral(modalSubmit, t('feedback.errors.guildOnly'))
        return
    }

    if (!(await isWithinFeedbackRateLimit(modalSubmit.user.id))) {
        await replyEphemeral(modalSubmit, t('feedback.errors.rateLimited'))
        return
    }

    const fields = extractFeedbackFields(modalSubmit, context)
    if (!fields) {
        await replyEphemeral(modalSubmit, t('feedback.errors.invalidCategory'))
        return
    }

    const feedbackContext = buildFeedbackContext(modalSubmit, context)
    const posted = await persistFeedback(
        modalSubmit,
        guildId,
        fields,
        feedbackContext,
    )

    infoLog({
        message: 'feedback: submitted',
        data: {
            guildId,
            category: fields.category,
            source: context.commandName ?? 'feedback_command',
            postedToChannel: posted,
        },
    })

    const thankYou = t('feedback.thankYou', { url: SUPPORT_SERVER_INVITE_URL })
    await replyEphemeral(
        modalSubmit,
        fields.wantsFixNotice && posted
            ? `${thankYou}\n${t('feedback.fixNoticePromise')}`
            : thankYou,
    )
}
