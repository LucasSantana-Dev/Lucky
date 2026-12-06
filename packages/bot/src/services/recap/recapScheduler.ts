import type { Client, Guild, TextChannel, VoiceChannel } from 'discord.js'
import { AttachmentBuilder, ChannelType, PermissionFlagsBits } from 'discord.js'
import {
    countWeekVotes,
    getRecapHighlights,
    getWeeklyRecap,
    getYearRecap,
    recordActivationEvent,
    type RecapHighlights,
    type RecapPayload,
} from '@lucky/shared/services'
import type { ActivationEventKind } from '@lucky/shared/constants'
import { debugLog, errorLog, infoLog, warnLog } from '@lucky/shared/utils'
import { IntervalScheduler } from '../../utils/general/IntervalScheduler'
import {
    languageForInteraction,
    translatorForInteraction,
} from '../../i18n/translatorForInteraction'
import { translatorFor } from '../../i18n'
import { isRecapRenderEnabled } from '../../config/featureFlags'
import {
    recapCardPostedTotal,
    renderFallbackTotal,
} from '../../utils/monitoring/prometheus'
import { renderRecapCard } from './recapCard'
import { recapIdentity } from './recapIdentity'
import { archiveRecapWeeks } from './recapArchive'
import { sweepAchievements } from '../achievements/achievementSweep'
import { buildRecapMessage, type RecapMessageInput } from './recapMessage'
import { loadRecapIdeas } from '../ideaVote/ideaVote'
import type { RenderFailureReason } from './recapRenderClient'
import {
    COMEBACK_WEEKS,
    comebackWindow,
    latestRecapBoundary,
    previousWindow,
    recapWindow,
    yearRecapDue,
} from './recapWindow'
import { buildYearRecapMessage, YEAR_RECAP_MIN_PLAYS } from './recapYear'
import { renderYearCards } from './recapYearCards'
import { buildComebackEmbed, buildComebackRow } from './recapComeback'
import { MONTH_CARD_FILE, monthCardDue, renderMonthCard } from './recapMonth'
import { scheduledRecapSend } from './recapSendTime'
import {
    claimRecapComeback,
    claimRecapWeek,
    claimRecapYear,
    disableRecap,
    listDueRecaps,
    releaseRecapWeek,
    releaseRecapYear,
} from './recapStore'
import {
    isOldLayoutRecap,
    refreshOldLayout,
    type RefreshOutcome,
} from './recapRefresh'

const HOUR_MS = 60 * 60 * 1000
const WEEK_MS = 7 * 24 * HOUR_MS
/** Below this many plays in the week the recap is skipped, not posted empty. */
export const RECAP_MIN_PLAYS = 5
/**
 * A silent week is enough for the comeback card when the four weeks before
 * had at least this many plays. A guild that tried Lucky once (three songs on
 * its first night) never reached RECAP_MIN_PLAYS in any week, so it got no
 * recap and no comeback, and never heard from Lucky again: 3 of the 8 guilds
 * that joined and played from 2026-11-25 to 2026-11-30 played 1 to 3 songs. A week with
 * a few plays still needs RECAP_MIN_PLAYS over the month, since that guild
 * did come back and the card's "quiet week" title would not fit it.
 */
export const COMEBACK_MIN_PLAYS_AFTER_SILENT_WEEK = 1
/**
 * A guild the bot joined in the week before the boundary gets its first
 * recap from one play. With RECAP_MIN_PLAYS, a guild that tried 1 to 4
 * songs heard nothing on its first Sunday, and the comeback card only came
 * a week later if it stayed fully silent (7 of 22 new guilds, 5/12).
 */
export const FIRST_WEEK_MIN_PLAYS = 1
const FIRST_WEEK_MS = 8 * 24 * HOUR_MS

export function recapMinPlaysFor(
    joinedTimestamp: number | null | undefined,
    boundary: Date,
): number {
    if (!joinedTimestamp) return RECAP_MIN_PLAYS
    const age = boundary.getTime() - joinedTimestamp
    return age >= 0 && age <= FIRST_WEEK_MS
        ? FIRST_WEEK_MIN_PLAYS
        : RECAP_MIN_PLAYS
}

type FallbackReason = RenderFailureReason | 'disabled' | 'no_attach_permission'

/** How one due guild ended in a tick, counted in the `recap: tick` line. */
type RecapOutcome =
    | 'posted'
    | 'waiting'
    | 'quiet'
    | 'comeback'
    | 'year'
    | 'not_in_cache'
    | 'channel_unusable'
    | 'claim_lost'
    | 'send_refused'
    | 'failed'

const CARD_FILE = 'recap.jpg'

/**
 * The outcomes a guild can see, stored per guild in `activation_events` so
 * "who got the recap and played again" is one SQL query (Grafana, Negócio,
 * Retenção). Sentry logs keep the same lines, but only for 30 days and only
 * as text to be read by hand. Outcomes that post nothing are left out.
 */
const OUTCOME_EVENTS: Partial<
    Record<RecapOutcome, { kind: ActivationEventKind; reason?: string }>
> = {
    posted: { kind: 'recap_posted', reason: 'week' },
    year: { kind: 'recap_posted', reason: 'year' },
    comeback: { kind: 'recap_comeback_posted' },
    channel_unusable: { kind: 'recap_disabled', reason: 'channel_unusable' },
    send_refused: { kind: 'recap_disabled', reason: 'send_refused' },
}

type MonthPortrait = { jpeg: Buffer; plays: number; name: string }

/**
 * The weekly recap, with its cards or as text only (recapMessage.ts builds
 * the layout): the mix message, then `extras` with the ideas, top.gg and the
 * off button (#2738: the recap is on by default, so turning it off must be
 * one click away). On the month's last Sunday the server portrait rides in
 * the mix message. The text retry drops both attachments, so it never
 * references a file it does not send.
 */
function recapPost(
    input: Omit<RecapMessageInput, 'cardFile' | 'month' | 'inviteMedium'>,
    card: Buffer | null,
    month: MonthPortrait | null,
) {
    const { t } = input
    const inviteMedium = month ? 'month' : 'card'
    const textOnly = () =>
        buildRecapMessage({ ...input, cardFile: null, inviteMedium }).main
    const withCards = () => {
        const files: AttachmentBuilder[] = []
        if (card) {
            files.push(
                new AttachmentBuilder(card, {
                    name: CARD_FILE,
                    description: t('music.recap.cardAlt'),
                }),
            )
        }
        if (month) {
            files.push(
                new AttachmentBuilder(month.jpeg, {
                    name: MONTH_CARD_FILE,
                    description: t('music.recap.month.cardAlt'),
                }),
            )
        }
        return {
            ...buildRecapMessage({
                ...input,
                cardFile: card ? CARD_FILE : null,
                month: month
                    ? {
                          file: MONTH_CARD_FILE,
                          title: t('music.recap.month.embedTitle', {
                              month: month.name,
                          }),
                          alt: t('music.recap.month.cardAlt'),
                      }
                    : null,
                inviteMedium,
            }).main,
            files,
        }
    }
    const extras = () =>
        buildRecapMessage({ ...input, cardFile: null, inviteMedium }).extras
    return { hasCards: Boolean(card || month), withCards, textOnly, extras }
}

/**
 * Attach Files is deliberately NOT here: it would make a channel without it
 * "unusable" and clear the opt-in. Missing it only drops the image card.
 */
export const RECAP_POST_PERMISSIONS = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks,
]

/**
 * Discord codes meaning the bot cannot post in the channel until someone acts:
 * Unknown Channel, Missing Access, Missing Permissions.
 */
const CHANNEL_GONE_CODES = new Set([10003, 50001, 50013])

function isChannelGone(error: unknown): boolean {
    return CHANNEL_GONE_CODES.has(Number((error as { code?: unknown }).code))
}

/**
 * The channel the bot can post the recap in, or why it cannot. A text channel
 * or the text chat of a voice channel qualifies (#3062). Only a definite answer
 * from Discord becomes a reason; a transient failure (5xx, rate limit, network)
 * throws so the caller retries instead of opting out.
 * `missing_channel` means it is gone or the bot cannot see it (deleted, or
 * Discord answered Unknown Channel, Missing Access or Missing Permissions);
 * `unsupported_channel_type` means it exists but cannot carry a recap
 * (category, forum, stage, thread...).
 */
export async function resolveRecapChannel(
    guild: Guild,
    channelId: string,
): Promise<
    | { channel: TextChannel | VoiceChannel; canAttach: boolean }
    | {
          reason:
              | 'missing_channel'
              | 'unsupported_channel_type'
              | 'missing_permissions'
      }
> {
    let channel
    try {
        channel = await guild.channels.fetch(channelId)
    } catch (error) {
        if (isChannelGone(error)) return { reason: 'missing_channel' }
        throw error
    }
    if (!channel) return { reason: 'missing_channel' }
    if (
        channel.type !== ChannelType.GuildText &&
        channel.type !== ChannelType.GuildVoice
    ) {
        return { reason: 'unsupported_channel_type' }
    }
    const me = guild.members.me ?? (await guild.members.fetchMe())
    const permissions = channel.permissionsFor(me)
    if (!permissions?.has(RECAP_POST_PERMISSIONS)) {
        return { reason: 'missing_permissions' }
    }
    // Attach Files is optional: without it the recap posts as text only.
    return {
        channel,
        canAttach: permissions.has(PermissionFlagsBits.AttachFiles),
    }
}

/**
 * The same days one week earlier, for the recap's comparison field. A failed
 * read only drops the comparison: the recap itself still posts.
 *
 * Left out when Lucky was not in the guild for that whole stretch: a guild
 * that joined this week (it gets a recap from one play, FIRST_WEEK_MIN_PLAYS)
 * has an empty week before it, and the field then said "music is back after
 * a quiet week" on its very first recap.
 */
export async function getPreviousRecap(
    guildId: string,
    window: { from: Date; to: Date },
    joinedTimestamp?: number | null,
): Promise<RecapPayload | undefined> {
    const { from, to } = previousWindow(window)
    if (joinedTimestamp && joinedTimestamp > from.getTime()) return undefined
    try {
        return await getWeeklyRecap(guildId, from, to, recapIdentity)
    } catch (error) {
        warnLog({
            message:
                'recap: previous week unavailable, posting without comparison',
            data: { guildId, error: String(error) },
        })
        return undefined
    }
}

/**
 * DJs and milestone of the week. Optional like the comparison: a failed read
 * posts the recap without them.
 */
export async function loadRecapHighlights(
    guildId: string,
    window: { from: Date; to: Date },
    plays: number,
): Promise<RecapHighlights | undefined> {
    try {
        return await getRecapHighlights(guildId, window.from, window.to, plays)
    } catch (error) {
        warnLog({
            message: 'recap: highlights unavailable, posting without them',
            data: { guildId, error: String(error) },
        })
        return undefined
    }
}

type RecapSchedulerOptions = {
    tickIntervalMs?: number
    clock?: () => Date
}

/**
 * Posts the weekly recap (#2678). Hourly tick; a guild is due once the most
 * recent Sunday 18:00 UTC is later than its last post, and it posts once its
 * listening hour comes around (at most 23 hours later), so a restart or a
 * missed hour posts on the next tick. Each week is claimed before it is sent, so it
 * never posts twice; a transient send failure releases the claim to retry. Guilds are processed one at a time: about 50 guilds,
 * each a few queries and one message.
 */
export class RecapScheduler extends IntervalScheduler {
    private readonly clock: () => Date
    private summarizedBoundary: number | undefined
    private archivedBoundary: number | undefined
    private votesLoggedBoundary: number | undefined
    private achievementsBoundary: number | undefined
    private refreshedBoundary: number | undefined
    /** Send time per guild for `sendAtBoundary`, read once per week. */
    private sendAt = new Map<string, Date>()
    private sendAtBoundary: number | undefined

    constructor(options: RecapSchedulerOptions = {}) {
        super(options.tickIntervalMs ?? HOUR_MS)
        this.clock = options.clock ?? (() => new Date())
    }

    protected onStart(): void {
        infoLog({
            message: `Recap scheduler started (interval: ${this.tickIntervalMs}ms)`,
        })
        void this.tick()
    }

    protected async execute(): Promise<void> {
        const boundary = latestRecapBoundary(this.clock())
        const due = await listDueRecaps(boundary)
        const outcomes: Partial<Record<RecapOutcome, number>> = {}
        for (const { guildId, channelId } of due) {
            const outcome =
                this.clock() < (await this.sendTimeFor(guildId, boundary))
                    ? 'waiting'
                    : await this.postForGuild(guildId, channelId, boundary)
            outcomes[outcome] = (outcomes[outcome] ?? 0) + 1
            const event = OUTCOME_EVENTS[outcome]
            // Never throws: a failed insert only costs the row.
            if (event) {
                await recordActivationEvent(guildId, event.kind, event.reason)
            }
        }
        // The per-guild skips are debug lines, which prod logs drop, so a
        // Sunday with no opted-in guild looked the same as one where every
        // guild was skipped (#2860). One line per boundary per process, plus
        // every tick that had guilds to process.
        if (due.length > 0 || this.summarizedBoundary !== boundary.getTime()) {
            this.summarizedBoundary = boundary.getTime()
            infoLog({
                message: 'recap: tick',
                data: {
                    boundary: boundary.toISOString(),
                    due: due.length,
                    outcomes,
                },
            })
        }
        await this.archiveWeeks(boundary)
        await this.sweepAchievements(boundary)
        await this.logWeekVotes(boundary)
        await this.refreshOldLayout(boundary)
    }

    /** Once per boundary per process; retried next tick without Redis. */
    private async refreshOldLayout(boundary: Date): Promise<void> {
        if (this.refreshedBoundary === boundary.getTime()) return
        try {
            const done = await refreshOldLayout(
                boundary,
                this.clock(),
                (guildId, channelId) =>
                    this.rebuildPosted(guildId, channelId, boundary),
            )
            if (done) this.refreshedBoundary = boundary.getTime()
        } catch (error) {
            errorLog({ message: 'recap: refresh pass failed', error })
        }
    }

    /**
     * Rewrites a recap already posted in the old layout: the same week, built
     * again, edited in place (the edit turns it into Components V2, which
     * needs the embeds cleared), then the second message under it.
     */
    async rebuildPosted(
        guildId: string,
        channelId: string,
        boundary: Date,
    ): Promise<RefreshOutcome> {
        const guild = this.client?.guilds.cache.get(guildId)
        const botId = this.client?.user?.id
        if (!guild || !botId) return 'not_in_cache'
        const target = await resolveRecapChannel(guild, channelId)
        if ('reason' in target) return 'channel_unusable'
        const recent = await target.channel.messages.fetch({ limit: 100 })
        const old = [...recent.values()].find((m) =>
            isOldLayoutRecap(m, botId, boundary),
        )
        if (!old) return 'not_found'

        const { from, to } = recapWindow(boundary)
        const recap = await getWeeklyRecap(guildId, from, to, recapIdentity)
        const card = await this.renderCard(recap, guildId, target.canAttach)
        const previous = await getPreviousRecap(
            guildId,
            { from, to },
            guild.joinedTimestamp,
        )
        const highlights = await loadRecapHighlights(
            guildId,
            { from, to },
            recap.plays,
        )
        const t = await translatorForInteraction({ guildId, guild })
        const ideas = this.client ? await loadRecapIdeas(this.client) : []
        const post = recapPost(
            {
                recap,
                t,
                guildName: guild.name,
                previous,
                highlights,
                ideas,
                joinedAt: guild.joinedTimestamp,
            },
            card,
            null,
        )
        const cleared = { content: '', embeds: [], attachments: [] }
        try {
            await old.edit({
                ...(post.hasCards ? post.withCards() : post.textOnly()),
                ...cleared,
            })
        } catch (error) {
            if (!post.hasCards) throw error
            await old.edit({ ...post.textOnly(), ...cleared, files: [] })
        }
        await target.channel.send(post.extras())
        infoLog({ message: 'recap: refreshed', data: { guildId } })
        return 'refreshed'
    }

    /**
     * The top.gg vote baseline: one line per week with the votes of the week
     * that just ended. Votes are support, not a trade, so this number is what
     * tells whether asking at good moments works. Once per boundary per
     * process; a failure is retried on the next tick.
     */
    private async logWeekVotes(boundary: Date): Promise<void> {
        if (this.votesLoggedBoundary === boundary.getTime()) return
        try {
            const { from, to } = recapWindow(boundary)
            const counts = await countWeekVotes(from, to)
            this.votesLoggedBoundary = boundary.getTime()
            infoLog({
                message: 'topgg: votes this week',
                data: {
                    from: from.toISOString(),
                    to: to.toISOString(),
                    ...counts,
                },
            })
        } catch (error) {
            warnLog({
                message: 'topgg: weekly vote count failed',
                data: { error: String(error) },
            })
        }
    }

    /**
     * When this guild's recap goes out: its listening hour after the
     * boundary (recapSendTime.ts). Cached for the week, so the hourly tick
     * reads it once per guild.
     */
    private async sendTimeFor(guildId: string, boundary: Date): Promise<Date> {
        if (this.sendAtBoundary !== boundary.getTime()) {
            this.sendAtBoundary = boundary.getTime()
            this.sendAt.clear()
        }
        const cached = this.sendAt.get(guildId)
        if (cached) return cached
        const at = await scheduledRecapSend(guildId, boundary)
        this.sendAt.set(guildId, at)
        return at
    }

    /**
     * Stores the finished weeks for the yearly retrospective, after the posts
     * so it never delays them. Once per boundary per process; a failure is
     * retried on the next tick, and the store skips weeks already kept.
     */
    private async archiveWeeks(boundary: Date): Promise<void> {
        if (this.archivedBoundary === boundary.getTime()) return
        try {
            const { written, failed } = await archiveRecapWeeks(
                boundary,
                this.clock(),
            )
            // Some guilds failed: the next tick tries them again.
            if (failed === 0) this.archivedBoundary = boundary.getTime()
            infoLog({
                message: 'recap: weeks archived',
                data: { boundary: boundary.toISOString(), written, failed },
            })
        } catch (error) {
            errorLog({ message: 'recap: archive failed', error })
        }
    }

    /**
     * DJs of the week and profile achievements, after the archive. Once per
     * boundary per process; a failed DJ week is retried on the next tick.
     */
    private async sweepAchievements(boundary: Date): Promise<void> {
        if (this.achievementsBoundary === boundary.getTime()) return
        try {
            const result = await sweepAchievements(boundary, this.clock())
            this.achievementsBoundary = boundary.getTime()
            infoLog({
                message: 'achievements: weekly sweep',
                data: { boundary: boundary.toISOString(), ...result },
            })
        } catch (error) {
            errorLog({ message: 'achievements: weekly sweep failed', error })
        }
    }

    /** The card JPEG, or null after counting and logging why it fell back. */
    private async renderCard(
        recap: RecapPayload,
        guildId: string,
        canAttach: boolean,
    ): Promise<Buffer | null> {
        let reason: FallbackReason
        if (!isRecapRenderEnabled()) {
            reason = 'disabled'
        } else if (!canAttach) {
            reason = 'no_attach_permission'
        } else {
            const result = await renderRecapCard(recap)
            if (result.ok) return result.jpeg
            reason = result.reason
        }
        renderFallbackTotal.labels(reason).inc()
        // 'disabled' is a deliberate operator choice, not worth a warning.
        if (reason !== 'disabled') {
            warnLog({
                message: 'recap: card unavailable, posting text embed',
                data: { guildId, reason },
            })
        }
        return null
    }

    /**
     * The server portrait of the month, on the month's last Sunday only.
     * Needs the card renderer and Attach Files, and a week busy enough to
     * post a recap, since it rides in the same message. Null otherwise; a
     * failure only leaves the portrait out.
     */
    private async renderMonth(
        guild: Guild,
        boundary: Date,
        weekPlays: number,
        minPlays: number,
        canAttach: boolean,
    ): Promise<MonthPortrait | null> {
        const window = monthCardDue(boundary)
        if (
            !window ||
            weekPlays < minPlays ||
            !canAttach ||
            !isRecapRenderEnabled()
        ) {
            return null
        }
        const language = await languageForInteraction({
            guildId: guild.id,
            guild,
        })
        return renderMonthCard(guild, window, translatorFor(language), language)
    }

    /**
     * A quiet week after an active month: one short card naming what the
     * guild played, with the mix button. A guild that stopped gets no recap,
     * so without this it never hears from Lucky again. A week with no play
     * at all only needs one play in the month, so a guild that tried a few
     * songs and stopped is reminded too. At most one per
     * `COMEBACK_WEEKS`, and track history keeps 30 days, so a guild that stays
     * silent is reminded once. Never throws: the week is already claimed.
     */
    private async postComeback(
        guild: Guild,
        channel: TextChannel | VoiceChannel,
        channelId: string,
        boundary: Date,
        weekPlays: number,
    ): Promise<RecapOutcome> {
        const guildId = guild.id
        try {
            const { from, to } = comebackWindow(boundary)
            const month = await getWeeklyRecap(guildId, from, to, recapIdentity)
            const minMonthPlays =
                weekPlays === 0
                    ? COMEBACK_MIN_PLAYS_AFTER_SILENT_WEEK
                    : RECAP_MIN_PLAYS
            if (month.plays < minMonthPlays) return 'quiet'
            const now = this.clock()
            const since = new Date(now.getTime() - COMEBACK_WEEKS * WEEK_MS)
            if (!(await claimRecapComeback(guildId, channelId, since, now))) {
                return 'quiet'
            }
            const t = await translatorForInteraction({ guildId, guild })
            await channel.send({
                embeds: [buildComebackEmbed(month, t)],
                components: [buildComebackRow(t)],
                allowedMentions: { parse: [] },
            })
            infoLog({
                message: 'recap: comeback posted',
                data: { guildId, monthPlays: month.plays },
            })
            return 'comeback'
        } catch (error) {
            if (isChannelGone(error)) {
                await disableRecap(guildId, channelId).catch(() => undefined)
                warnLog({
                    message: 'recap: comeback refused, opt-in cleared',
                    data: { guildId, channelId },
                })
                return 'send_refused'
            }
            errorLog({
                message: 'recap: comeback failed',
                error,
                data: { guildId },
            })
            return 'quiet'
        }
    }

    /**
     * The yearly retrospective, in place of the weekly recap on a December
     * Sunday, so the guild still gets one message. Returns null when it is
     * not due, too quiet or already posted, and the weekly flow goes on.
     * Throws on a transient send failure after handing the year and the
     * week back.
     */
    private async postYear(
        guild: Guild,
        channel: TextChannel | VoiceChannel,
        channelId: string,
        boundary: Date,
        week: RecapPayload,
        claimedAt: Date,
        canAttach: boolean,
    ): Promise<RecapOutcome | null> {
        const year = yearRecapDue(boundary)
        if (year === null) return null
        const guildId = guild.id
        let claimed = false
        try {
            // The archive stores this week after the posts: pass it along.
            const recap = await getYearRecap(
                guildId,
                year,
                boundary,
                recapIdentity,
                [week],
            )
            if (recap.plays < YEAR_RECAP_MIN_PLAYS) return null
            claimed = await claimRecapYear(guildId, channelId, year)
            if (!claimed) return null
            const t = await translatorForInteraction({ guildId, guild })
            // Cards need Attach Files; without it the post is text only.
            const cards = canAttach
                ? await renderYearCards(recap, t, this.clock())
                : { hero: null, sound: null, grid: null }
            await channel.send({
                ...buildYearRecapMessage(recap, t, cards),
                allowedMentions: { parse: [] },
            })
            infoLog({
                message: 'recap: year posted',
                data: { guildId, year, plays: recap.plays, weeks: recap.weeks },
            })
            return 'year'
        } catch (error) {
            if (isChannelGone(error)) {
                // Lost access since the check: like a refused weekly send.
                await disableRecap(guildId, channelId)
                warnLog({
                    message: 'recap: year refused, opt-in cleared',
                    data: { guildId, channelId },
                })
                return 'send_refused'
            }
            // Transient: hand back the year and the week to retry next tick.
            if (claimed) await releaseRecapYear(guildId, year)
            await releaseRecapWeek(guildId, claimedAt)
            throw error
        }
    }

    private async postForGuild(
        guildId: string,
        channelId: string,
        boundary: Date,
    ): Promise<RecapOutcome> {
        try {
            const guild = this.client?.guilds.cache.get(guildId)
            if (!guild) {
                debugLog({
                    message: 'recap: guild not in cache, skipping',
                    data: { guildId },
                })
                return 'not_in_cache'
            }

            const target = await resolveRecapChannel(guild, channelId)
            if ('reason' in target) {
                await disableRecap(guildId, channelId)
                warnLog({
                    message: 'recap: channel unusable, opt-in cleared',
                    data: { guildId, channelId, reason: target.reason },
                })
                return 'channel_unusable'
            }

            const { from, to } = recapWindow(boundary)
            const recap = await getWeeklyRecap(guildId, from, to, recapIdentity)
            const minPlays = recapMinPlaysFor(guild.joinedTimestamp, boundary)
            // The card is built before the claim: a crash in the slow render
            // window then leaves the week unclaimed to retry, and a lost claim
            // only wastes the render. A render failure is never a send failure.
            const card =
                recap.plays >= minPlays
                    ? await this.renderCard(recap, guildId, target.canAttach)
                    : null
            const month = await this.renderMonth(
                guild,
                boundary,
                recap.plays,
                minPlays,
                target.canAttach,
            )
            // Claimed even when the week is too quiet to post, so it is not
            // re-read every hour; a false claim means /recap changed meanwhile.
            const claimedAt = this.clock()
            const claimed = await claimRecapWeek(
                guildId,
                channelId,
                boundary,
                claimedAt,
            )
            if (!claimed) {
                debugLog({
                    message: 'recap: settings changed since listing, skipped',
                    data: { guildId },
                })
                return 'claim_lost'
            }
            const yearOutcome = await this.postYear(
                guild,
                target.channel,
                channelId,
                boundary,
                recap,
                claimedAt,
                target.canAttach,
            )
            if (yearOutcome) return yearOutcome
            if (recap.plays < minPlays) {
                debugLog({
                    message: 'recap: too few plays, skipped',
                    data: { guildId, plays: recap.plays },
                })
                return this.postComeback(
                    guild,
                    target.channel,
                    channelId,
                    boundary,
                    recap.plays,
                )
            }

            const previous = await getPreviousRecap(
                guildId,
                { from, to },
                guild.joinedTimestamp,
            )
            const highlights = await loadRecapHighlights(
                guildId,
                { from, to },
                recap.plays,
            )
            const t = await translatorForInteraction({ guildId, guild })
            const ideas = this.client ? await loadRecapIdeas(this.client) : []
            const { hasCards, withCards, textOnly, extras } = recapPost(
                {
                    recap,
                    t,
                    guildName: guild.name,
                    previous,
                    highlights,
                    ideas,
                    joinedAt: guild.joinedTimestamp,
                },
                card,
                month,
            )
            let monthSent = Boolean(month)
            try {
                try {
                    await target.channel.send(
                        hasCards ? withCards() : textOnly(),
                    )
                    // Only a resolved send that carried the card counts.
                    if (card) recapCardPostedTotal.inc()
                } catch (error) {
                    // Attach Files revoked between the check and the send: the
                    // text embed may still go through, so try it once before
                    // treating the channel as gone.
                    if (
                        !hasCards ||
                        Number((error as { code?: unknown }).code) !== 50013
                    ) {
                        throw error
                    }
                    renderFallbackTotal.labels('no_attach_permission').inc()
                    warnLog({
                        message: 'recap: card refused, retrying as text',
                        data: { guildId },
                    })
                    monthSent = false
                    await target.channel.send(textOnly())
                }
            } catch (error) {
                if (isChannelGone(error)) {
                    // Lost access between the check and the send.
                    await disableRecap(guildId, channelId)
                    warnLog({
                        message: 'recap: send refused, opt-in cleared',
                        data: { guildId, channelId },
                    })
                    return 'send_refused'
                }
                await releaseRecapWeek(guildId, claimedAt)
                throw error
            }
            // The second message (ideas, top.gg, off switch). The mix is out
            // already, so a failure here is logged and the week still counts.
            // It carries the only off switch, so a failed send is retried once.
            let extrasSent = false
            for (let attempt = 1; attempt <= 2 && !extrasSent; attempt++) {
                try {
                    await target.channel.send(extras())
                    extrasSent = true
                } catch (error) {
                    warnLog({
                        message: 'recap: extras message failed',
                        error,
                        data: { guildId, attempt },
                    })
                }
            }
            infoLog({
                message: 'recap: posted',
                data: {
                    guildId,
                    plays: recap.plays,
                    monthCard: monthSent,
                    extras: extrasSent,
                    ...(month ? { monthPlays: month.plays } : {}),
                },
            })
            return 'posted'
        } catch (error) {
            errorLog({
                message: 'recap: failed to post',
                error,
                data: { guildId },
            })
            return 'failed'
        }
    }
}

export const recapScheduler = new RecapScheduler()

export function startRecapScheduler(client: Client): void {
    recapScheduler.start(client)
}

export function stopRecapScheduler(): void {
    recapScheduler.stop()
}
