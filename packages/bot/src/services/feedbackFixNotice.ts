import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    PermissionFlagsBits,
    RESTJSONErrorCodes,
    escapeMarkdown,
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

async function followUpEphemeral(
    interaction: ButtonInteraction,
    content: string,
): Promise<void> {
    await interaction.followUp({
        content,
        ephemeral: true,
        allowedMentions: { parse: [] },
    })
}

/** Only staff of the support server mark reports fixed: the feedback channel
 * plus Manage Messages there, so a forged custom id elsewhere does nothing. */
function canMarkFixed(interaction: ButtonInteraction): boolean {
    const feedbackChannelId = process.env.FEEDBACK_CHANNEL_ID
    return (
        Boolean(feedbackChannelId) &&
        interaction.channelId === feedbackChannelId &&
        interaction.memberPermissions?.has(
            PermissionFlagsBits.ManageMessages,
        ) === true
    )
}

/** "Mark fixed" on a report in the feedback channel. Acknowledged first
 * (deferUpdate), so a slow database never expires the interaction. */
export async function handleFeedbackFixedButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const feedbackId = parseFeedbackFixedCustomId(interaction.customId)
    await interaction.deferUpdate()

    if (!feedbackId || !canMarkFixed(interaction)) {
        await followUpEphemeral(
            interaction,
            'Only the team can mark reports fixed, in the feedback channel.',
        )
        return
    }

    const version = resolveBotVersion()
    if (!version) {
        await followUpEphemeral(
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
        await followUpEphemeral(
            interaction,
            'Already marked fixed (or the report no longer exists).',
        )
        return
    }

    infoLog({
        message: 'feedback fix notice: marked fixed',
        data: { feedbackId, fixedOnVersion: version },
    })
    await interaction.editReply({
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
    fixedOnVersion: string | null
}

function excerpt(text: string): string {
    const firstLine = text.split('\n')[0]?.trim() ?? ''
    return firstLine.length > FEEDBACK_EXCERPT_MAX_LENGTH
        ? `${firstLine.slice(0, FEEDBACK_EXCERPT_MAX_LENGTH - 1)}…`
        : firstLine
}

function parseVersion(version: string): number[] | null {
    const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim())
    return match ? match.slice(1, 4).map(Number) : null
}

/** True when `running` is a later release than `fixedOn`. A rollback to an
 * older release (or an unparseable version) never sends the notice. */
export function isLaterVersion(running: string, fixedOn: string): boolean {
    const a = parseVersion(running)
    const b = parseVersion(fixedOn)
    if (!a || !b) return false
    for (let i = 0; i < 3; i++) {
        if (a[i] !== b[i]) return a[i] > b[i]
    }
    return false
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
type Delivery = 'dm' | 'channel' | 'undeliverable'

async function sendDm(
    client: Client,
    userId: string,
    content: string,
): Promise<'dm' | 'closed' | 'failed'> {
    try {
        const user = await client.users.fetch(userId)
        await user.send({ content, allowedMentions: { parse: [] } })
        return 'dm'
    } catch (error) {
        return isDmClosedError(error) ? 'closed' : 'failed'
    }
}

async function sendChannelMention(
    client: Client,
    channelId: string,
    userId: string,
    content: string,
): Promise<boolean> {
    try {
        const channel = await client.channels.fetch(channelId).catch(() => null)
        if (!channel || !channel.isSendable()) return false
        await channel.send({
            content: `<@${userId}> ${content}`,
            allowedMentions: { users: [userId] },
        })
        return true
    } catch {
        return false
    }
}

async function deliverNotice(
    client: Client,
    notice: PendingNotice,
    messages: NoticeMessages,
): Promise<Delivery> {
    const dm = await sendDm(client, notice.notifyUserId, messages.dm)
    if (dm === 'dm') return 'dm'
    if (dm === 'failed' || !notice.notifyChannelId) return 'undeliverable'
    // No excerpt in the channel: the report text stays private to its author.
    const posted = await sendChannelMention(
        client,
        notice.notifyChannelId,
        notice.notifyUserId,
        messages.channel,
    )
    return posted ? 'channel' : 'undeliverable'
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function findPendingNotices(version: string): Promise<PendingNotice[]> {
    const rows = (await feedbackTable().findMany({
        where: {
            status: 'fixed',
            notifyUserId: { not: null },
            fixedOnVersion: { not: version },
        },
        // No `take` here: the version order is checked below, and a cap
        // before that filter would let rows waiting on a rollback starve the
        // eligible ones. The set is tiny (opted-in, fixed, not yet notified).
        orderBy: { fixedAt: 'asc' },
        select: {
            id: true,
            guildId: true,
            text: true,
            notifyUserId: true,
            notifyChannelId: true,
            fixedOnVersion: true,
        },
    })) as PendingNotice[]
    return rows
        .filter(
            (row) =>
                row.fixedOnVersion !== null &&
                isLaterVersion(version, row.fixedOnVersion),
        )
        .slice(0, FIX_NOTICE_BATCH_LIMIT)
}

/** Claims the row (fixed to notified) and drops the stored ids in the same
 * write: the notice is their only use. The caller already holds them. */
async function claimNotice(id: string, version: string): Promise<boolean> {
    const claim = await feedbackTable().updateMany({
        where: { id, status: 'fixed' },
        data: {
            status: 'notified',
            notifiedAt: new Date(),
            notifiedVersion: version,
            notifyUserId: null,
            notifyChannelId: null,
        },
    })
    return claim.count > 0
}

async function sendNotice(
    client: Client,
    notice: PendingNotice,
    version: string,
): Promise<boolean> {
    try {
        const t = await translatorForInteraction({
            guildId: notice.guildId,
            guild: client.guilds.cache.get(notice.guildId) ?? null,
        })
        const via = await deliverNotice(client, notice, {
            dm: t('feedback.fixNotice', {
                version,
                excerpt: escapeMarkdown(excerpt(notice.text)),
            }),
            channel: t('feedback.fixNoticeChannel', { version }),
        })
        if (via === 'undeliverable') {
            warnLog({
                message: 'feedback fix notice: undeliverable',
                data: { feedbackId: notice.id },
            })
            return false
        }
        infoLog({
            message: 'feedback fix notice: sent',
            data: { feedbackId: notice.id, via, version },
        })
        return true
    } catch (error) {
        errorLog({
            message: 'feedback fix notice: failed',
            error,
            data: { feedbackId: notice.id },
        })
        return false
    }
}

/**
 * Runs once on boot. Sends the notice for every opted-in report marked fixed
 * on an older release than the one now running. Each row is claimed before
 * sending, so two boots can never notify twice; a send that fails after the
 * claim is logged and not retried.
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

    let sent = 0
    for (const notice of await findPendingNotices(version)) {
        if (!(await claimNotice(notice.id, version))) continue
        if (await sendNotice(client, notice, version)) sent++
        await sleep(options.sendGapMs ?? FIX_NOTICE_SEND_GAP_MS)
    }
    return sent
}
