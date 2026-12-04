import { EmbedBuilder } from '@discordjs/builders'
import { escapeMarkdown } from 'discord.js'
import type { TFunction } from 'i18next'
import { COLOR } from '@lucky/shared/constants'
import type { RecapHighlights, RecapPayload } from '@lucky/shared/services'
import { recapNewsLine } from './recapNews'

const FIELD_LIMIT = 1024
const LINE_LIMIT = 90
/** Mirrors RECAP_MIN_PLAYS, kept here so the embed does not import the scheduler. */
const QUIET_WEEK_PLAYS = 5

function clip(text: string, max: number): string {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function day(iso: string): string {
    return iso.slice(0, 10)
}

function listened(seconds: number): string {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`
}

/** Track metadata is untrusted: a newline would forge an extra ranked entry. */
function oneLine(text: string): string {
    return text.replace(/[\r\n]+/g, ' ')
}

function rankedLines(items: Array<{ label: string; plays: number }>): string {
    const text = items
        .map(
            (item, i) =>
                `**${i + 1}.** ${clip(escapeMarkdown(oneLine(item.label)), LINE_LIMIT)} · ×${item.plays}`,
        )
        .join('\n')
    return clip(text, FIELD_LIMIT)
}

function sameName(a: string, b: string): boolean {
    return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function shortName(text: string): string {
    return clip(escapeMarkdown(oneLine(text)), LINE_LIMIT)
}

/**
 * How this week did against the one before: plays up or down, whether the
 * top artist changed, and how many top songs are new. Empty when there is
 * nothing to compare with. Names come through the same identity as the top
 * lists, so a re-upload of last week's song does not count as new.
 */
export function compareLines(
    recap: RecapPayload,
    previous: RecapPayload,
    t: TFunction,
): string[] {
    // A percentage over a near-silent week reads as noise ("+900%"): below
    // the recap's own minimum (RECAP_MIN_PLAYS) it is a return, not growth.
    if (previous.plays < QUIET_WEEK_PLAYS) return [t('music.recap.compareBack')]
    const lines: string[] = []
    const change = Math.round(
        ((recap.plays - previous.plays) / previous.plays) * 100,
    )
    const counts = { previous: previous.plays, plays: recap.plays }
    if (change > 0) {
        lines.push(t('music.recap.compareUp', { percent: change, ...counts }))
    } else if (change < 0) {
        lines.push(
            t('music.recap.compareDown', { percent: -change, ...counts }),
        )
    } else {
        lines.push(t('music.recap.compareSame', counts))
    }

    const top = recap.topArtists[0]
    const before = previous.topArtists[0]
    if (top && before) {
        lines.push(
            sameName(top.name, before.name)
                ? t('music.recap.compareArtistStays', {
                      artist: shortName(top.name),
                  })
                : t('music.recap.compareArtistNew', {
                      artist: shortName(top.name),
                      previous: shortName(before.name),
                  }),
        )
    }

    if (previous.topTracks.length > 0) {
        const fresh = recap.topTracks.filter(
            (track) =>
                !previous.topTracks.some(
                    (old) =>
                        sameName(old.title, track.title) &&
                        sameName(old.author, track.author),
                ),
        ).length
        if (fresh > 0) {
            lines.push(t('music.recap.compareNewTracks', { count: fresh }))
        }
    }
    return lines
}

/**
 * The text recap (#2678). It is also the permanent fallback for the
 * `lucky-render` card, so it shows everything the card will. Names tracks and
 * artists; the only people it names are the DJs of the week and the members
 * who voted on top.gg this week, as mentions that never ping (every send passes `allowedMentions: { parse: [] }`).
 */
export function buildRecapEmbed(
    recap: RecapPayload,
    t: TFunction,
    /** The week before, for the comparison field; left out, no comparison. */
    previous?: RecapPayload,
    /** DJs, milestone and top.gg voters of the week; left out, none is shown. */
    highlights?: RecapHighlights,
): EmbedBuilder {
    const autoplayPercent =
        recap.plays > 0
            ? Math.round((recap.autoplayPlays / recap.plays) * 100)
            : 0

    const fields = [
        {
            name: t('music.recap.playsName'),
            value: t('music.recap.playsValue', {
                plays: recap.plays,
                skips: recap.skips,
            }),
            inline: true,
        },
        {
            name: t('music.recap.listenedName'),
            value: listened(recap.listenedSeconds),
            inline: true,
        },
        {
            name: t('music.recap.autoplayName'),
            value: t('music.recap.autoplayValue', { percent: autoplayPercent }),
            inline: true,
        },
    ]
    const comparison = previous ? compareLines(recap, previous, t) : []
    if (comparison.length > 0) {
        fields.push({
            name: t('music.recap.compareName'),
            value: clip(comparison.join('\n'), FIELD_LIMIT),
            inline: false,
        })
    }
    if (recap.topTracks.length > 0) {
        fields.push({
            name: t('music.recap.topTracksName'),
            value: rankedLines(
                recap.topTracks.map((track) => ({
                    label: `${track.title} (${track.author})`,
                    plays: track.plays,
                })),
            ),
            inline: false,
        })
    }
    if (recap.topArtists.length > 0) {
        fields.push({
            name: t('music.recap.topArtistsName'),
            value: rankedLines(
                recap.topArtists.map((artist) => ({
                    label: artist.name,
                    plays: artist.plays,
                })),
            ),
            inline: false,
        })
    }

    if (highlights && highlights.djs.length > 0) {
        fields.push({
            name: t('music.recap.djName'),
            value: highlights.djs
                .map((dj, i) =>
                    t('music.recap.djLine', {
                        rank: i + 1,
                        user: `<@${dj.userId}>`,
                        count: dj.requests,
                    }),
                )
                .join('\n'),
            inline: false,
        })
    }
    if (highlights && highlights.voters.length > 0) {
        const names = highlights.voters.map((id) => `<@${id}>`).join(', ')
        const more = highlights.voterCount - highlights.voters.length
        fields.push({
            name: t('music.recap.votersName'),
            value: clip(
                more > 0
                    ? t('music.recap.votersMore', { users: names, count: more })
                    : t('music.recap.votersValue', { users: names }),
                FIELD_LIMIT,
            ),
            inline: false,
        })
    }
    if (highlights?.milestone) {
        fields.push({
            name: t('music.recap.milestoneName'),
            value: t('music.recap.milestoneValue', {
                count: highlights.milestone,
            }),
            inline: false,
        })
    }

    const news = recapNewsLine(recap, t)
    if (news) {
        fields.push({
            name: t('music.recap.newsName'),
            value: clip(news, FIELD_LIMIT),
            inline: false,
        })
    }

    return new EmbedBuilder()
        .setColor(COLOR.LUCKY_PURPLE)
        .setTitle(`📅 ${t('music.recap.title')}`)
        .setDescription(
            t('music.recap.period', {
                from: day(recap.from),
                to: day(recap.to),
            }),
        )
        .addFields(fields)
        .setFooter({ text: `Lucky · ${t('music.recap.offHint')}` })
}
