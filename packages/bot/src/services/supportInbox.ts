import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    EmbedBuilder,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ThreadAutoArchiveDuration,
    type ButtonInteraction,
    type Client,
    type Message,
    type ModalSubmitInteraction,
    type TextChannel,
} from 'discord.js'
import type { TFunction } from 'i18next'
import { SUPPORT_GUILD_ID } from '@lucky/shared/constants'
import { SupportReportService } from '@lucky/shared/services'
import { errorLog, infoLog, warnLog } from '@lucky/shared/utils'
import { translatorForInteraction } from '../i18n/translatorForInteraction'

// Everything users send the team lands in the dashboard's support inbox
// (/admin/support): `/feedback` submissions and the requests people open in
// the support server's help channel, next to the web bug reports.
//
// The help channel works through a pinned "Ask for help" button and a form,
// not by reading what people type there: reading message text needs the
// privileged Message Content intent, which Discord only grants this bot after
// a review. The bot opens a thread per request so the team can answer there.

const CONTEXT_MAX_LENGTH = 4000
const RECENT_MESSAGES_TO_CHECK = 50
const SUBJECT_MAX_LENGTH = 90
const DETAILS_MAX_LENGTH = 1500
const MODAL_TIMEOUT_MS = 10 * 60 * 1000
const BRAND_COLOR = 0x8b5cf6

export const HELP_REQUEST_BUTTON_ID = 'help_request'
const SUBJECT_FIELD_ID = 'help_request_subject'
const DETAILS_FIELD_ID = 'help_request_details'

let service: SupportReportService | null = null
function inbox(): SupportReportService {
    service ??= new SupportReportService()
    return service
}

export type FeedbackInboxEntry = {
    feedbackId: string
    guildId: string
    category: string
    text: string
    sentryEventId?: string
}

/** Mirrors a `/feedback` submission into the inbox. Best-effort: the feedback
 * row is already saved, so a failure here only logs. */
export async function recordFeedbackInInbox(
    entry: FeedbackInboxEntry,
): Promise<void> {
    try {
        await inbox().create({
            context: entry.text.slice(0, CONTEXT_MAX_LENGTH),
            guildId: entry.guildId,
            surface: 'bot',
            errorCategory: `feedback:${entry.category}`,
            correlationId: entry.sentryEventId,
            submissionKey: `feedback:${entry.feedbackId}`,
        })
    } catch (error) {
        errorLog({ message: 'support inbox: feedback mirror failed', error })
    }
}

function isHelpChannel(channel: unknown): channel is TextChannel {
    return (
        (channel as { type?: unknown } | null)?.type === ChannelType.GuildText
    )
}

/** SUPPORT_HELP_CHANNEL_ID when set, otherwise the support server text
 * channel whose name contains "help". Null when the bot cannot see one. */
export async function resolveHelpChannel(
    client: Client,
): Promise<TextChannel | null> {
    const explicitId = process.env.SUPPORT_HELP_CHANNEL_ID?.trim()
    if (explicitId) {
        const channel = await client.channels
            .fetch(explicitId)
            .catch(() => null)
        return isHelpChannel(channel) ? channel : null
    }
    const guild = client.guilds.cache.get(SUPPORT_GUILD_ID)
    if (!guild) return null
    const channel = guild.channels.cache.find(
        (c) => isHelpChannel(c) && c.name.includes('help'),
    )
    return isHelpChannel(channel) ? channel : null
}

/** The pinned message in the help channel, in the support server's language
 * (its bot language setting, else its Discord locale). */
export function buildHelpPanel(t: TFunction): {
    embeds: EmbedBuilder[]
    components: ActionRowBuilder<ButtonBuilder>[]
} {
    const embed = new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle(t('helpDesk.panel.title'))
        .setDescription(
            [
                t('helpDesk.panel.howItWorks'),
                t('helpDesk.panel.thread'),
                '',
                t('helpDesk.panel.tips'),
            ].join('\n'),
        )
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(HELP_REQUEST_BUTTON_ID)
            .setLabel(t('helpDesk.panel.button'))
            .setEmoji('🆘')
            .setStyle(ButtonStyle.Primary),
    )
    return { embeds: [embed], components: [row] }
}

function isHelpPanel(message: Message, botId: string): boolean {
    if (message.author.id !== botId) return false
    return message.components.some((row) =>
        'components' in row
            ? row.components.some(
                  (c) =>
                      'customId' in c && c.customId === HELP_REQUEST_BUTTON_ID,
              )
            : false,
    )
}

/** On boot, posts and pins the "Ask for help" panel in the help channel
 * unless it is already there. Best-effort: a failure only logs. */
export async function ensureHelpPanel(client: Client): Promise<void> {
    try {
        const channel = await resolveHelpChannel(client)
        const botId = client.user?.id
        if (!channel || !botId) return

        const [pinned, recent] = await Promise.all([
            channel.messages.fetchPinned().catch(() => null),
            channel.messages
                .fetch({ limit: RECENT_MESSAGES_TO_CHECK })
                .catch(() => null),
        ])
        const existing = [
            ...(pinned?.values() ?? []),
            ...(recent?.values() ?? []),
        ].find((message) => isHelpPanel(message, botId))
        if (existing) return

        const t = await translatorForInteraction({
            guildId: channel.guildId,
            guild: channel.guild,
        })
        const panel = await channel.send(buildHelpPanel(t))
        await panel.pin().catch((error: unknown) => {
            warnLog({
                message: 'support inbox: could not pin the help panel',
                data: { channelId: channel.id },
                error,
            })
        })
        infoLog({
            message: 'support inbox: help panel posted',
            data: { channelId: channel.id },
        })
    } catch (error) {
        errorLog({ message: 'support inbox: help panel failed', error })
    }
}

export function buildHelpRequestModal(
    customId: string,
    t: TFunction,
): ModalBuilder {
    return new ModalBuilder()
        .setCustomId(customId)
        .setTitle(t('helpDesk.modal.title'))
        .addLabelComponents(
            new LabelBuilder()
                .setLabel(t('helpDesk.modal.subjectLabel'))
                .setTextInputComponent(
                    new TextInputBuilder()
                        .setCustomId(SUBJECT_FIELD_ID)
                        .setStyle(TextInputStyle.Short)
                        .setRequired(true)
                        .setMaxLength(SUBJECT_MAX_LENGTH),
                ),
            new LabelBuilder()
                .setLabel(t('helpDesk.modal.detailsLabel'))
                .setTextInputComponent(
                    new TextInputBuilder()
                        .setCustomId(DETAILS_FIELD_ID)
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(true)
                        .setMaxLength(DETAILS_MAX_LENGTH),
                ),
        )
}

export type HelpRequest = {
    subject: string
    details: string
    displayName: string
    username: string
    threadUrl?: string
}

export function buildHelpRequestContext(request: HelpRequest): string {
    const lines = [
        `# ${request.subject}`,
        `${request.displayName} (@${request.username}):`,
        request.details,
    ]
    if (request.threadUrl) lines.push(request.threadUrl)
    return lines.join('\n').slice(0, CONTEXT_MAX_LENGTH)
}

/** Opens a public thread for the request in the channel the button lives
 * in and posts the request there. Null when the thread cannot be made. */
async function openRequestThread(
    submit: ModalSubmitInteraction,
    request: HelpRequest,
): Promise<string | null> {
    const channel = submit.channel
    if (!isHelpChannel(channel)) return null
    try {
        const thread = await channel.threads.create({
            name: request.subject.slice(0, SUBJECT_MAX_LENGTH),
            autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
            type: ChannelType.PublicThread,
            reason: `Help request from ${request.username}`,
        })
        await thread.send({
            content: `<@${submit.user.id}>`,
            embeds: [
                new EmbedBuilder()
                    .setColor(BRAND_COLOR)
                    .setTitle(request.subject)
                    .setDescription(request.details)
                    .setFooter({
                        text: `${request.displayName} · @${request.username}`,
                    }),
            ],
            allowedMentions: { users: [submit.user.id] },
        })
        return thread.url
    } catch (error) {
        warnLog({
            message: 'support inbox: help thread failed',
            data: { channelId: channel.id },
            error,
        })
        return null
    }
}

async function saveHelpRequest(
    submit: ModalSubmitInteraction,
    request: HelpRequest,
): Promise<boolean> {
    try {
        await inbox().create({
            context: buildHelpRequestContext(request),
            guildId: submit.guildId ?? undefined,
            surface: 'discord',
            errorCategory: 'help-channel',
            submissionKey: `help-request:${submit.id}`,
        })
        return true
    } catch (error) {
        errorLog({ message: 'support inbox: help request save failed', error })
        return false
    }
}

/** "Ask for help" button: shows the form, opens a thread with the request
 * and saves it to the inbox. */
export async function handleHelpRequestButton(
    interaction: ButtonInteraction,
): Promise<void> {
    if (!interaction.guildId) return
    const t = await translatorForInteraction(interaction)

    const customId = `help_request_modal_${interaction.id}`
    await interaction.showModal(buildHelpRequestModal(customId, t))
    const submit = await interaction
        .awaitModalSubmit({
            filter: (i) =>
                i.user.id === interaction.user.id && i.customId === customId,
            time: MODAL_TIMEOUT_MS,
        })
        .catch(() => null)
    if (!submit) return

    await submit.deferReply({ flags: MessageFlags.Ephemeral })
    const request: HelpRequest = {
        subject: submit.fields.getTextInputValue(SUBJECT_FIELD_ID).trim(),
        details: submit.fields.getTextInputValue(DETAILS_FIELD_ID).trim(),
        displayName:
            (submit.member && 'displayName' in submit.member
                ? submit.member.displayName
                : undefined) ??
            submit.user.globalName ??
            submit.user.username,
        username: submit.user.username,
    }
    request.threadUrl = (await openRequestThread(submit, request)) ?? undefined
    const saved = await saveHelpRequest(submit, request)

    if (!request.threadUrl && !saved) {
        await submit.editReply(t('helpDesk.failed'))
        return
    }
    await submit.editReply(
        request.threadUrl
            ? t('helpDesk.threadOpened', { url: request.threadUrl })
            : t('helpDesk.received'),
    )
}
