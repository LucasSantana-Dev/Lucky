import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    RESTJSONErrorCodes,
    type ButtonInteraction,
    type Client,
} from 'discord.js'
import {
    getPrismaClient,
    infoLog,
    warnLog,
    errorLog,
} from '@lucky/shared/utils'
import { translatorForInteraction } from '../i18n/translatorForInteraction'
import { resolveBotVersion } from '../utils/general/botVersion'

/**
 * Fix notices for feedback authors.
 *
 * 1. The author opts in on the feedback modal ("tell me when it is fixed").
 *    Only then are their user id and the channel id stored.
 * 2. Whoever ships the fix presses "Mark fixed" on the report in the private
 *    feedback channel. The row records the version running at that moment.
 * 3. On the first boot of a different version (the batch deploy that carries
 *    the fix), the bot tells each opted-in author, once: a DM, or a mention in
 *    the channel they wrote from when their DMs are closed.
 *
 * The DM is solicited (the author asked for it on the form), one per report,
 * and carries no invite or vote call to action, which keeps it inside
 * decisions/2026-06-18-in-bot-growth.md (that ADR rejects unsolicited DMs).
 */

export const FEEDBACK_FIXED_BUTTON_PREFIX = 'feedback_fixed:'

/** Cap per boot, so a long backlog can never turn into a burst of DMs. */
export const FIX_NOTICE_BATCH_LIMIT = 25
const FIX_NOTICE_SEND_GAP_MS = 1000
const FEEDBACK_EXCERPT_MAX_LENGTH = 120

export function buildFeedbackFixedButtonRow(
    feedbackId: string,
    options: { disabled?: boolean; label?: string } = {},
): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(`${FEEDBACK_FIXED_BUTTON_PREFIX}${feedbackId}`)
            .setLabel(options.label ?? 'Mark fixed')
            .setStyle(
                options.disabled ? ButtonStyle.Secondary : ButtonStyle.Success,
            )
            .setDisabled(options.disabled ?? false),
    )
}

export function parseFeedbackFixedCustomId(customId: string): string | null {
    if (!customId.startsWith(FEEDBACK_FIXED_BUTTON_PREFIX)) return null
    const id = customId.slice(FEEDBACK_FIXED_BUTTON_PREFIX.length)
    return id || null
}

type FeedbackDelegate = {
    updateMany(args: unknown): Promise<{ count: number }>
    findMany(args: unknown): Promise<unknown[]>
}

function feedbackTable(): FeedbackDelegate {
    return (getPrismaClient() as unknown as { userFeedback: FeedbackDelegate })
        .userFeedback
}

async function replyEphemeral(
    interaction: ButtonInteraction,
    content: string,
): Promise<void> {
    await interaction.reply({
        content,
        ephemeral: true,
        allowedMentions: { parse: [] },
    })
}

/**
 * "Mark fixed" on a report in the feedback channel. Only works inside that
 * channel (it is private to the team), so nobody in another server can mark a
 * report fixed with a forged custom id.
 */
export async function handleFeedbackFixedButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const feedbackId = parseFeedbackFixedCustomId(interaction.customId)
    const feedbackChannelId = process.env.FEEDBACK_CHANNEL_ID
    if (
        !feedbackId ||
        !feedbackChannelId ||
        interaction.channelId !== feedbackChannelId
    ) {
        await replyEphemeral(
            interaction,
            'This button only works in the feedback channel.',
        )
        return
    }

    const version = resolveBotVersion()
    if (!version) {
        await replyEphemeral(
            interaction,
            'Cannot read the running bot version, so the notice could not be scheduled. Try again after the next deploy.',
        )
        return
    }

    const result = await feedbackTable().updateMany({
        where: { id: feedbackId, status: 'open' },
        data: { status: 'fixed', fixedAt: new Date(), fixedOnVersion: version },
    })

    if (result.count === 0) {
        await replyEphemeral(
            interaction,
            'Already marked fixed (or the report no longer exists).',
        )
        return
    }

    infoLog({
        message: 'feedback fix notice: marked fixed',
        data: { feedbackId, fixedOnVersion: version },
    })
    await interaction.update({
        components: [
            buildFeedbackFixedButtonRow(feedbackId, {
                disabled: true,
                label: `Marked fixed on v${version}`,
            }),
        ],
    })
}

type PendingNotice = {
    id: string
    guildId: string
    text: string
    notifyUserId: string
    notifyChannelId: string | null
}

function excerpt(text: string): string {
    const firstLine = text.split('\n')[0]?.trim() ?? ''
    return firstLine.length > FEEDBACK_EXCERPT_MAX_LENGTH
        ? `${firstLine.slice(0, FEEDBACK_EXCERPT_MAX_LENGTH - 1)}…`
        : firstLine
}

/** Only "this user does not accept DMs from the bot" moves the notice to the
 * origin channel. Any other failure (user gone, a transient Discord error) is
 * logged as undeliverable: a public mention there would be noise. */
function isDmClosedError(error: unknown): boolean {
    return (
        (error as { code?: unknown } | null)?.code ===
        RESTJSONErrorCodes.CannotSendMessagesToThisUser
    )
}

type NoticeMessages = { dm: string; channel: string }

async function deliverNotice(
    client: Client,
    notice: PendingNotice,
    messages: NoticeMessages,
): Promise<'dm' | 'channel' | 'undeliverable'> {
    try {
        const user = await client.users.fetch(notice.notifyUserId)
        await user.send({
            content: messages.dm,
            allowedMentions: { parse: [] },
        })
        return 'dm'
    } catch (error) {
        if (!isDmClosedError(error)) return 'undeliverable'
    }

    if (!notice.notifyChannelId) return 'undeliverable'
    try {
        const channel = await client.channels
            .fetch(notice.notifyChannelId)
            .catch(() => null)
        if (!channel || !channel.isSendable()) return 'undeliverable'
        // No excerpt here: the report text stays private to its author.
        await channel.send({
            content: `<@${notice.notifyUserId}> ${messages.channel}`,
            allowedMentions: { users: [notice.notifyUserId] },
        })
        return 'channel'
    } catch {
        return 'undeliverable'
    }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Runs once on boot. Sends the notice for every opted-in report marked fixed
 * on an older version than the one now running. Each row is claimed (fixed to
 * notified) before sending, so two boots can never notify twice; a send that
 * fails after the claim is logged and not retried.
 */
export async function notifyFixedFeedbackAuthors(
    client: Client,
    options: { sendGapMs?: number } = {},
): Promise<number> {
    const version = resolveBotVersion()
    if (!version) {
        warnLog({
            message: 'feedback fix notice: unknown bot version, skipping',
        })
        return 0
    }

    const table = feedbackTable()
    const pending = (await table.findMany({
        where: {
            status: 'fixed',
            notifyUserId: { not: null },
            fixedOnVersion: { not: version },
        },
        orderBy: { fixedAt: 'asc' },
        take: FIX_NOTICE_BATCH_LIMIT,
        select: {
            id: true,
            guildId: true,
            text: true,
            notifyUserId: true,
            notifyChannelId: true,
        },
    })) as PendingNotice[]

    let sent = 0
    for (const notice of pending) {
        const claim = await table.updateMany({
            where: { id: notice.id, status: 'fixed' },
            data: {
                status: 'notified',
                notifiedAt: new Date(),
                notifiedVersion: version,
            },
        })
        if (claim.count === 0) continue

        try {
            const t = await translatorForInteraction({
                guildId: notice.guildId,
                guild: client.guilds.cache.get(notice.guildId) ?? null,
            })
            const via = await deliverNotice(client, notice, {
                dm: t('feedback.fixNotice', {
                    version,
                    excerpt: excerpt(notice.text),
                }),
                channel: t('feedback.fixNoticeChannel', { version }),
            })
            if (via === 'undeliverable') {
                warnLog({
                    message: 'feedback fix notice: undeliverable',
                    data: { feedbackId: notice.id },
                })
            } else {
                sent++
                infoLog({
                    message: 'feedback fix notice: sent',
                    data: { feedbackId: notice.id, via, version },
                })
            }
        } catch (error) {
            errorLog({
                message: 'feedback fix notice: failed',
                error,
                data: { feedbackId: notice.id },
            })
        }

        await sleep(options.sendGapMs ?? FIX_NOTICE_SEND_GAP_MS)
    }
    return sent
}
