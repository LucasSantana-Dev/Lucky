import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    DiscordAPIError,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    type ButtonInteraction,
    type Client,
    type Message,
    type ModalSubmitInteraction,
} from 'discord.js'
import type { TFunction } from 'i18next'
import {
    SUPPORT_GUILD_ID,
    SUPPORT_SERVER_INVITE_URL,
} from '@lucky/shared/constants'
import { recordActivationEvent } from '@lucky/shared/services'
import {
    errorLog,
    getPrismaClient,
    infoLog,
    warnLog,
} from '@lucky/shared/utils'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { IntervalScheduler } from '../../utils/general/IntervalScheduler'
import { buildTrackedCommunityUrl } from '../../utils/general/trackedInviteUrl'
import { getInternalGuildIds } from '../musicManagement/internalGuilds'
import { deliverFeedback, type FeedbackCategoryValue } from '../feedbackService'

/**
 * One DM, once per person ever, to whoever asked for the most songs in a
 * guild that played a lot and then went quiet. Signed by the owner, it asks
 * how it went and invites them to the support server, with a short form for
 * those who would rather not join one more server.
 *
 * This is an exception, chosen by the owner on 2026-12-06, to the no-DM rule
 * of decisions/2026-06-18-in-bot-growth.md. Discord's Developer Policy asks
 * for no unsolicited DMs beyond improving the app, so the rules here stay
 * narrow: one DM per person forever (the user id is the table's key), at
 * most one per guild every 30 days, a pilot cap, a daily cap, both people
 * still in the guild, and nothing retried after a failure. On by default
 * (owner, 2026-12-06); DORMANT_DM_ENABLED=false turns it off.
 */

const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000
/** A guild must have played this much in the lookback to count as a user. */
export const DORMANT_MIN_PLAYS = 50
export const DORMANT_LOOKBACK_DAYS = 30
/** And nothing at all in this many days. */
export const DORMANT_QUIET_DAYS = 7
/** Pilot: stop after this many DMs in total, then read the results. */
export const DORMANT_PILOT_CAP = 30
export const DORMANT_DAILY_CAP = 5
/** Sends once a day, at this UTC hour (17h in Brazil, afternoon in the Americas). */
export const DORMANT_SEND_HOUR_UTC = 20

export const DORMANT_DM_BUTTON_PREFIX = 'dormant_dm:'
const JOIN = 'join'
const TELL = 'tell'
const OPT_OUT = 'optout'
const REASON_FIELD_ID = 'dormant_dm_reason'
const COME_BACK_FIELD_ID = 'dormant_dm_come_back'
const TEXT_MAX_LENGTH = 500
const MODAL_TIMEOUT_MS = 15 * 60 * 1000

const REASONS = ['stuck', 'missing', 'pause'] as const
type Reason = (typeof REASONS)[number]
const REASON_CATEGORY: Record<Reason, FeedbackCategoryValue> = {
    stuck: 'bug',
    missing: 'idea',
    pause: 'other',
}

export function isDormantDmEnabled(): boolean {
    const value = process.env.DORMANT_DM_ENABLED?.trim().toLowerCase()
    return value !== 'false' && value !== '0'
}

export type DormantCandidate = { guildId: string; userId: string }

/**
 * Guilds that played at least DORMANT_MIN_PLAYS songs in the lookback and
 * none in the quiet window, with the person who asked for the most songs
 * there (autoplay picks are nobody's). Leaves out the owner's guilds, the
 * support server, guilds DMed in the lookback and people already DMed.
 */
export async function findDormantCandidates(
    now: Date,
): Promise<DormantCandidate[]> {
    const from = new Date(now.getTime() - DORMANT_LOOKBACK_DAYS * DAY_MS)
    const quietSince = new Date(now.getTime() - DORMANT_QUIET_DAYS * DAY_MS)
    const excluded = [...getInternalGuildIds(), SUPPORT_GUILD_ID]
    const rows = await getPrismaClient().$queryRaw<
        Array<{ guildId: string; userId: string }>
    >`
        WITH dormant AS (
            SELECT "guildId"
            FROM "track_history"
            WHERE "playedAt" >= ${from}
            GROUP BY "guildId"
            HAVING COUNT(*) >= ${DORMANT_MIN_PLAYS}
               AND MAX("playedAt") < ${quietSince}
        ),
        requesters AS (
            SELECT th."guildId", th."playedBy" AS "userId", COUNT(*) AS plays,
                   ROW_NUMBER() OVER (
                       PARTITION BY th."guildId"
                       ORDER BY COUNT(*) DESC, th."playedBy"
                   ) AS rank
            FROM "track_history" th
            JOIN dormant d ON d."guildId" = th."guildId"
            WHERE th."playedAt" >= ${from}
              AND th."playedBy" IS NOT NULL
              AND th."isAutoplay" = false
              AND th."playedBy" NOT IN (SELECT "userId" FROM "dormant_dms")
            GROUP BY th."guildId", th."playedBy"
        )
        SELECT r."guildId", r."userId"
        FROM requesters r
        WHERE r.rank = 1
          AND r."guildId" <> ALL(${excluded})
          AND NOT EXISTS (
              SELECT 1 FROM "dormant_dms" dm
              WHERE dm."guildId" = r."guildId" AND dm."sentAt" >= ${from}
          )
        ORDER BY r.plays DESC
    `
    return rows
}

/** DMs sent so far (any outcome) and today, for the caps. */
async function sentCounts(
    now: Date,
): Promise<{ total: number; today: number }> {
    const prisma = getPrismaClient()
    const dayStart = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    )
    const [total, today] = await Promise.all([
        prisma.dormantDm.count(),
        prisma.dormantDm.count({ where: { sentAt: { gte: dayStart } } }),
    ])
    return { total, today }
}

export function buildDormantDm(
    t: TFunction,
    guildId: string,
    serverName: string,
): { content: string; components: ActionRowBuilder<ButtonBuilder>[] } {
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(`${DORMANT_DM_BUTTON_PREFIX}${JOIN}:${guildId}`)
            .setLabel(t('dormantDm.joinButton'))
            .setEmoji('🤝')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`${DORMANT_DM_BUTTON_PREFIX}${TELL}:${guildId}`)
            .setLabel(t('dormantDm.tellButton'))
            .setEmoji('💬')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`${DORMANT_DM_BUTTON_PREFIX}${OPT_OUT}:${guildId}`)
            .setLabel(t('dormantDm.optOutButton'))
            .setEmoji('🔕')
            .setStyle(ButtonStyle.Secondary),
    )
    return {
        content: t('dormantDm.body', {
            server: serverName,
            interpolation: { escapeValue: false },
        }),
        components: [row],
    }
}

/** Discord's "Cannot send messages to this user" (DMs closed). */
const CANNOT_DM = 50007

export type DormantSendOutcome =
    'sent' | 'undeliverable' | 'failed' | 'gone' | 'claimed'

/**
 * Claims the person (the row goes in first, keyed by user), then sends. A
 * claim another process already holds skips; any failure is recorded and
 * never retried, so a person can never get two.
 */
export async function sendDormantDm(
    client: Client,
    candidate: DormantCandidate,
): Promise<DormantSendOutcome> {
    const { guildId, userId } = candidate
    const guild = client.guilds.cache.get(guildId)
    if (!guild) return 'gone'
    const member = await guild.members.fetch(userId).catch(() => null)
    if (!member || member.user.bot) return 'gone'

    const prisma = getPrismaClient()
    try {
        await prisma.dormantDm.create({
            data: { userId, guildId, status: 'claimed' },
        })
    } catch {
        return 'claimed'
    }

    const t = await translatorForInteraction({ guildId, guild })
    let status: 'sent' | 'undeliverable' | 'failed' = 'sent'
    try {
        await member.send({
            ...buildDormantDm(t, guildId, guild.name),
            allowedMentions: { parse: [] },
        })
    } catch (error) {
        status =
            error instanceof DiscordAPIError && error.code === CANNOT_DM
                ? 'undeliverable'
                : 'failed'
        if (status === 'failed') {
            warnLog({
                message: 'dormant dm: send failed',
                error,
                data: { guildId },
            })
        }
    }
    await prisma.dormantDm
        .update({ where: { userId }, data: { status } })
        .catch((error: unknown) =>
            warnLog({ message: 'dormant dm: status not saved', error }),
        )
    await recordActivationEvent(guildId, 'dormant_dm_sent', status)
    infoLog({ message: `dormant dm: ${status}`, data: { guildId } })
    return status
}

/**
 * Once a day at DORMANT_SEND_HOUR_UTC, DMs the quiet guilds' top requesters
 * within the daily and pilot caps. Ticks hourly; a missed hour sends on the
 * next tick of the same day.
 */
export class DormantDmScheduler extends IntervalScheduler {
    private readonly clock: () => Date
    private lastRunDay: string | undefined

    constructor(options: { clock?: () => Date; tickIntervalMs?: number } = {}) {
        super(options.tickIntervalMs ?? HOUR_MS)
        this.clock = options.clock ?? (() => new Date())
    }

    protected onStart(): void {
        infoLog({
            message: `Dormant DM scheduler started (enabled: ${isDormantDmEnabled()})`,
        })
    }

    protected async execute(): Promise<void> {
        if (!isDormantDmEnabled() || !this.client) return
        const now = this.clock()
        const day = now.toISOString().slice(0, 10)
        if (now.getUTCHours() < DORMANT_SEND_HOUR_UTC) return
        if (this.lastRunDay === day) return
        this.lastRunDay = day

        const counts = await sentCounts(now)
        const room = Math.min(
            DORMANT_PILOT_CAP - counts.total,
            DORMANT_DAILY_CAP - counts.today,
        )
        if (room <= 0) {
            infoLog({ message: 'dormant dm: cap reached', data: counts })
            return
        }
        const candidates = await findDormantCandidates(now)
        const outcomes: Partial<Record<DormantSendOutcome, number>> = {}
        let sent = 0
        for (const candidate of candidates) {
            if (sent >= room) break
            const outcome = await sendDormantDm(this.client, candidate)
            outcomes[outcome] = (outcomes[outcome] ?? 0) + 1
            if (outcome !== 'gone' && outcome !== 'claimed') sent += 1
        }
        infoLog({
            message: 'dormant dm: tick',
            data: { candidates: candidates.length, outcomes, ...counts },
        })
    }

    protected handleError(error: unknown): void {
        errorLog({ message: 'dormant dm: tick failed', error })
    }
}

export const dormantDmScheduler = new DormantDmScheduler()

function parseCustomId(
    customId: string,
): { action: string; guildId: string } | null {
    if (!customId.startsWith(DORMANT_DM_BUTTON_PREFIX)) return null
    const [action, guildId] = customId
        .slice(DORMANT_DM_BUTTON_PREFIX.length)
        .split(':')
    if (!action || !guildId || !/^\d{17,20}$/.test(guildId)) return null
    return { action, guildId }
}

/** The guild's language: the DM is about that guild, in its language. */
async function translatorForGuildId(
    client: Client,
    guildId: string,
): Promise<TFunction> {
    return translatorForInteraction({
        guildId,
        guild: client.guilds.cache.get(guildId) ?? null,
    })
}

/** The artist the guild played the most in the lookback, or null. */
export async function topArtist(
    guildId: string,
    now: Date = new Date(),
): Promise<string | null> {
    const from = new Date(now.getTime() - DORMANT_LOOKBACK_DAYS * DAY_MS)
    const rows = await getPrismaClient().$queryRaw<Array<{ author: string }>>`
            SELECT "author" FROM "track_history"
            WHERE "guildId" = ${guildId} AND "playedAt" >= ${from}
              AND "author" <> ''
            GROUP BY "author"
            ORDER BY COUNT(*) DESC
            LIMIT 1
        `.catch(() => [])
    return rows[0]?.author ?? null
}

export function buildDormantFeedbackModal(
    customId: string,
    t: TFunction,
): ModalBuilder {
    return new ModalBuilder()
        .setCustomId(customId)
        .setTitle(t('dormantDm.modalTitle'))
        .addLabelComponents(
            new LabelBuilder()
                .setLabel(t('dormantDm.reasonLabel'))
                .setStringSelectMenuComponent(
                    new StringSelectMenuBuilder()
                        .setCustomId(REASON_FIELD_ID)
                        .addOptions(
                            {
                                label: t('dormantDm.reasonStuck'),
                                value: 'stuck',
                            },
                            {
                                label: t('dormantDm.reasonMissing'),
                                value: 'missing',
                            },
                            {
                                label: t('dormantDm.reasonPause'),
                                value: 'pause',
                            },
                        ),
                ),
            new LabelBuilder()
                .setLabel(t('dormantDm.comeBackLabel'))
                .setDescription(t('dormantDm.comeBackHint'))
                .setTextInputComponent(
                    new TextInputBuilder()
                        .setCustomId(COME_BACK_FIELD_ID)
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(false)
                        .setMaxLength(TEXT_MAX_LENGTH),
                ),
        )
}

/** The optional "what would bring you back" text, empty when left out. */
function readComeBack(submit: ModalSubmitInteraction): string {
    try {
        return submit.fields.getTextInputValue(COME_BACK_FIELD_ID).trim()
    } catch {
        return ''
    }
}

function isReason(value: string | undefined): value is Reason {
    return (REASONS as readonly string[]).includes(value ?? '')
}

/** The three buttons on the DM. Works in DMs, where there is no guild. */
export async function handleDormantDmButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const parsed = parseCustomId(interaction.customId)
    if (!parsed) return
    const { action, guildId } = parsed
    const t = await translatorForGuildId(interaction.client, guildId)

    if (action === JOIN) {
        const url =
            buildTrackedCommunityUrl('dormant_dm', 'dm') ??
            SUPPORT_SERVER_INVITE_URL
        await interaction.reply({
            content: t('dormantDm.joinReply', { url }),
            flags: MessageFlags.Ephemeral,
        })
        await recordActivationEvent(guildId, 'dormant_dm_action', 'join')
        return
    }

    if (action === OPT_OUT) {
        await getPrismaClient()
            .dormantDm.updateMany({
                where: { userId: interaction.user.id },
                data: { optedOutAt: new Date() },
            })
            .catch((error: unknown) =>
                warnLog({ message: 'dormant dm: opt-out not saved', error }),
            )
        await interaction.reply({
            content: t('dormantDm.optedOut'),
            flags: MessageFlags.Ephemeral,
        })
        await recordActivationEvent(guildId, 'dormant_dm_action', 'optout')
        return
    }

    if (action !== TELL) return
    const customId = `dormant_dm_modal_${interaction.id}`
    await interaction.showModal(buildDormantFeedbackModal(customId, t))
    const submit = await interaction
        .awaitModalSubmit({
            filter: (i) =>
                i.user.id === interaction.user.id && i.customId === customId,
            time: MODAL_TIMEOUT_MS,
        })
        .catch(() => null)
    if (!submit) return

    await submit.deferReply({ flags: MessageFlags.Ephemeral })
    const reason = submit.fields.getStringSelectValues(REASON_FIELD_ID)[0]
    if (!isReason(reason)) return
    const comeBack = readComeBack(submit)
    await deliverFeedback(interaction.client, {
        guildId,
        category: REASON_CATEGORY[reason],
        text: comeBack
            ? `[dormant DM] ${reason}\n\n${comeBack}`
            : `[dormant DM] ${reason}`,
        context: { source: 'dormant_dm', locale: submit.locale },
    })
    await recordActivationEvent(guildId, 'dormant_dm_action', `tell:${reason}`)
    const artist = await topArtist(guildId)
    await submit.editReply(
        artist
            ? t('dormantDm.thanksArtist', {
                  artist,
                  interpolation: { escapeValue: false },
              })
            : t('dormantDm.thanks'),
    )
}

/** People already answered in this process, so a chatty reply gets one ack. */
const acknowledged = new Set<string>()

/**
 * A reply typed straight into the DM goes to the feedback channel like the
 * form does, so no answer is lost. Only from someone this feature wrote to;
 * every other DM is ignored. Resolves to whether it was handled.
 */
export async function handleDormantDmReply(message: Message): Promise<boolean> {
    if (message.guild || message.author.bot) return false
    const text = message.content.trim()
    if (!text) return false
    const row = await getPrismaClient()
        .dormantDm.findUnique({ where: { userId: message.author.id } })
        .catch(() => null)
    if (!row || row.status !== 'sent') return false

    await deliverFeedback(message.client, {
        guildId: row.guildId,
        category: 'other',
        text: `[dormant DM reply]\n\n${text.slice(0, 1000)}`,
        context: { source: 'dormant_dm_reply' },
    })
    await recordActivationEvent(row.guildId, 'dormant_dm_action', 'reply')
    if (!acknowledged.has(message.author.id)) {
        acknowledged.add(message.author.id)
        const t = await translatorForGuildId(message.client, row.guildId)
        await message.reply(t('dormantDm.replyReceived')).catch(() => undefined)
    }
    return true
}
