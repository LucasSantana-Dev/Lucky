import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ContainerBuilder,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
    MessageFlags,
    SeparatorBuilder,
    SeparatorSpacingSize,
    TextDisplayBuilder,
    escapeMarkdown,
} from 'discord.js'
import type { TFunction } from 'i18next'
import { COLOR, TOP_GG_VOTE_URL } from '@lucky/shared/constants'
import type { RecapHighlights, RecapPayload } from '@lucky/shared/services'
import { buildRecapMixButton } from '../../functions/music/recapMixButton'
import { RECAP_OFF_BUTTON_ID } from '../../functions/music/recapOffButton'
import { buildTrackedInviteUrl } from '../../utils/general/trackedInviteUrl'
import { buildIdeaVoteRow, type RecapIdea } from '../ideaVote/ideaVote'
import { recapTopic, serverMoment } from './recapAgenda'

/**
 * The weekly recap, built around one job: get someone in the server to press
 * play again this week (goal set 2026-12-06: 20% of the servers that get it
 * play again within 7 days). It goes out as two messages:
 *
 * 1. The mix: the headline reads as the action (it is the notification
 *    preview), the card in a media gallery at the full width of the post
 *    (an embed image is a small thumbnail), one hook line (the DJ of the
 *    week with an invitation to take the crown; on a small week the song
 *    they played most) and one button, "Play this week's mix".
 * 2. One line and one row of buttons, so the mix does not scroll away: the
 *    topic of the week, chosen by the calendar (recapAgenda.ts): news, the
 *    top.gg ask with the vote and invite links, or two ideas to vote on in
 *    the server's language. The row ends with the off switch, still one
 *    click away (#2738).
 *
 * Without the card (render off, or Attach Files refused) the top tracks and
 * artists come back as text, since nothing else would show them. Mentions
 * never ping: every send passes `allowedMentions: { parse: [] }`.
 */

const TEXT_LIMIT = 3500
const LINE_LIMIT = 90
const TOP_LINES = 5
/** Mirrors RECAP_MIN_PLAYS: a percentage over a near-silent week is noise. */
const QUIET_WEEK_PLAYS = 5

export type RecapMessageInput = {
    recap: RecapPayload
    t: TFunction
    guildName: string
    previous?: RecapPayload
    highlights?: RecapHighlights
    /** Attachment name of the week's card; null sends the text version. */
    cardFile: string | null
    /** The month's portrait on the month's last Sunday. */
    month?: { file: string; title: string; alt: string } | null
    /** Open ideas for the second message. */
    ideas?: RecapIdea[]
    /** `month` on the recap that carries the server portrait. */
    inviteMedium?: 'card' | 'month'
    /** When the Lucky joined the server (epoch ms): its first weeks get a tip. */
    joinedAt?: number | null
    replayHint?: string
}

function clip(text: string, max: number): string {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** Track metadata is untrusted: a newline would forge an extra line. */
function safe(text: string): string {
    return clip(escapeMarkdown(text.replace(/[\r\n]+/g, ' ')), LINE_LIMIT)
}

// The title sits inside inline code. Strip delimiters, mentions and line
// breaks, including control characters that could disguise another command.
export function replayHint(
    recap: RecapPayload,
    t: TFunction,
): string | undefined {
    const title = recap.topTracks[0]?.title
        .replace(
            /<[@#][!&]?\d{1,20}>|@(?:everyone|here)|[\x60@<>\\\p{Cc}\p{Cf}]/gu,
            ' ',
        )
        .replace(/\s+/gu, ' ')
        .trim()
    if (!title) return undefined
    return t('music.recap.replayHint', {
        track: clip(title, LINE_LIMIT),
        nest: false,
    })
}

function listened(seconds: number): string {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`
}

function shortDate(iso: string, t: TFunction): string {
    return t('music.recap.shortDate', {
        day: iso.slice(8, 10),
        month: iso.slice(5, 7),
    })
}

/** Plays against last week, as one short clause, or null. */
export function trendClause(
    recap: RecapPayload,
    previous: RecapPayload | undefined,
    t: TFunction,
): string | null {
    if (!previous) return null
    if (previous.plays < QUIET_WEEK_PLAYS) return t('music.recap.trendBack')
    const change = Math.round(
        ((recap.plays - previous.plays) / previous.plays) * 100,
    )
    if (change > 0) return t('music.recap.trendUp', { percent: change })
    if (change < 0) return t('music.recap.trendDown', { percent: -change })
    return null
}

/** Title and the week in one line under it. */
export function headlineText(input: RecapMessageInput): string {
    const { recap, t, previous } = input
    const parts = [
        t('music.recap.summary', {
            from: shortDate(recap.from, t),
            to: shortDate(recap.to, t),
            plays: recap.plays,
            listened: listened(recap.listenedSeconds),
        }),
    ]
    const trend = trendClause(recap, previous, t)
    if (trend) parts.push(trend)
    const guild = clip(
        escapeMarkdown((input.guildName ?? '').replace(/[\r\n]+/g, ' ')),
        60,
    )
    return `## ${t('music.recap.headline', { guild })}\n-# ${parts.join(' · ')}`
}

/** Top tracks and artists, only for the post without a card. */
function listsText(recap: RecapPayload, t: TFunction): string | null {
    const blocks: string[] = []
    if (recap.topTracks.length > 0) {
        blocks.push(
            `**${t('music.recap.topTracksName')}**\n` +
                recap.topTracks
                    .slice(0, TOP_LINES)
                    .map(
                        (track, i) =>
                            `${i + 1}. ${safe(`${track.title} (${track.author})`)} · ×${track.plays}`,
                    )
                    .join('\n'),
        )
    }
    if (recap.topArtists.length > 0) {
        blocks.push(
            `**${t('music.recap.topArtistsName')}**\n` +
                recap.topArtists
                    .slice(0, TOP_LINES)
                    .map(
                        (artist, i) =>
                            `${i + 1}. ${safe(artist.name)} · ×${artist.plays}`,
                    )
                    .join('\n'),
        )
    }
    return blocks.length > 0 ? clip(blocks.join('\n\n'), TEXT_LIMIT) : null
}

/** Below this many plays a crown reads as awkward: the week's top song
 * becomes the hook instead. */
export const SMALL_WEEK_PLAYS = 10

/**
 * The hook under the card: the DJ of the week with an invitation to take the
 * crown, or on a small week the song they played most. Then the milestone,
 * when there is one.
 */
export function hookText(input: RecapMessageInput): string {
    const { recap, t, highlights } = input
    const lines: string[] = []
    const dj = highlights?.djs[0]
    const top = recap.topTracks[0]
    if (input.replayHint && (recap.plays < SMALL_WEEK_PLAYS || !dj)) {
        lines.push(input.replayHint)
    } else if (recap.plays < SMALL_WEEK_PLAYS && top) {
        lines.push(
            t('music.recap.smallTop', {
                track: safe(`${top.title} (${top.author})`),
            }),
        )
    } else if (dj) {
        lines.push(
            `${t('music.recap.djTop', {
                user: `<@${dj.userId}>`,
                count: dj.requests,
            })}. ${input.replayHint ?? t('music.recap.djChallenge')}`,
        )
    } else {
        lines.push(t('music.recap.noDjChallenge'))
    }
    if (highlights?.milestone) {
        lines.push(
            t('music.recap.milestoneShort', { count: highlights.milestone }),
        )
    }
    return clip(lines.join('\n'), TEXT_LIMIT)
}

/** The top.gg thanks, or the ask when nobody voted this week. */
export function votersText(input: RecapMessageInput): string {
    const { t, highlights } = input
    if (!highlights || highlights.voters.length === 0) {
        return t('music.recap.voteAsk')
    }
    const users = highlights.voters.map((id) => `<@${id}>`).join(', ')
    const more = highlights.voterCount - highlights.voters.length
    return clip(
        more > 0
            ? t('music.recap.votersShortMore', { users, count: more })
            : t('music.recap.votersShort', { users }),
        TEXT_LIMIT,
    )
}

/** The off switch, small and grey, always last on the second message. */
function offButton(t: TFunction): ButtonBuilder {
    return new ButtonBuilder()
        .setCustomId(RECAP_OFF_BUTTON_ID)
        .setLabel(t('music.recap.offShort'))
        .setEmoji('🔕')
        .setStyle(ButtonStyle.Secondary)
}

/** top.gg and the invite, grey links. */
function growthButtons(
    t: TFunction,
    inviteMedium: 'card' | 'month',
): ButtonBuilder[] {
    const buttons = [
        new ButtonBuilder()
            .setURL(TOP_GG_VOTE_URL)
            .setLabel(t('general.links.vote'))
            .setEmoji('💛')
            .setStyle(ButtonStyle.Link),
    ]
    const inviteUrl = buildTrackedInviteUrl('recap', inviteMedium)
    if (inviteUrl) {
        buttons.push(
            new ButtonBuilder()
                .setURL(inviteUrl)
                .setLabel(t('music.recap.inviteShort'))
                .setEmoji('➕')
                .setStyle(ButtonStyle.Link),
        )
    }
    return buttons
}

function divider(): SeparatorBuilder {
    return new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small)
}

/**
 * Message 1, the mix: the week in one line, the card full width, the hook
 * and one button. On the month's last Sunday the server portrait follows.
 */
export function buildRecapContainer(
    input: RecapMessageInput,
): ContainerBuilder {
    const { t, recap, cardFile, month } = input
    const container = new ContainerBuilder()
        .setAccentColor(COLOR.LUCKY_PURPLE)
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(headlineText(input)),
        )
    if (cardFile) {
        container.addMediaGalleryComponents(
            new MediaGalleryBuilder().addItems(
                new MediaGalleryItemBuilder()
                    .setURL(`attachment://${cardFile}`)
                    .setDescription(t('music.recap.cardAlt')),
            ),
        )
    } else {
        const lists = listsText(recap, t)
        if (lists) {
            container.addTextDisplayComponents(
                new TextDisplayBuilder().setContent(lists),
            )
        }
    }
    container
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(hookText(input)),
        )
        .addActionRowComponents(
            new ActionRowBuilder<ButtonBuilder>().addComponents(
                buildRecapMixButton(t),
            ),
        )
    if (month) {
        container
            .addSeparatorComponents(divider())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`### ${month.title}`),
            )
            .addMediaGalleryComponents(
                new MediaGalleryBuilder().addItems(
                    new MediaGalleryItemBuilder()
                        .setURL(`attachment://${month.file}`)
                        .setDescription(month.alt),
                ),
            )
    }
    return container
}

/** Ideas on the second message: two keep its one row short. */
export const EXTRAS_IDEAS_LIMIT = 2

/**
 * Message 2, right under the mix, with a fixed size so the mix does not
 * scroll away: one line and one row of buttons, no card around it. The line
 * is the topic for the server's moment (recapAgenda.ts): a tip, news, the
 * top.gg ask with the vote and invite links, or the ideas to vote on. The row ends with the off
 * switch.
 */
export function buildRecapExtras(
    input: RecapMessageInput,
): [TextDisplayBuilder, ActionRowBuilder<ButtonBuilder>] {
    const { t, recap } = input
    const ideas = (input.ideas ?? []).slice(0, EXTRAS_IDEAS_LIMIT)
    const moment = serverMoment({
        to: recap.to,
        plays: recap.plays,
        previousPlays: input.previous?.plays,
        joinedAt: input.joinedAt,
    })
    const { topic, newsKey } = recapTopic(recap.to, ideas.length > 0, moment)
    let line: string
    let buttons: ButtonBuilder[]
    if (topic === 'tip') {
        line = t('music.recap.tip.autoplay')
        buttons = []
    } else if (topic === 'news' && newsKey) {
        line = t(`music.recap.news.${newsKey}`)
        buttons = []
    } else if (topic === 'ideas') {
        line = t('music.recap.ideasHeader')
        buttons =
            buildIdeaVoteRow(ideas, t('ideas.form.button'), t)?.components ?? []
    } else {
        line = votersText(input)
        buttons = growthButtons(t, input.inviteMedium ?? 'card')
    }
    return [
        new TextDisplayBuilder().setContent(line),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
            ...buttons,
            offButton(t),
        ),
    ]
}

const V2 = {
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: { parse: [] as [] },
}

/** Send options for both recap messages (files go with the first). */
export function buildRecapMessage(input: RecapMessageInput) {
    return {
        main: { components: [buildRecapContainer(input)], ...V2 },
        extras: { components: buildRecapExtras(input), ...V2 },
    }
}
