import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    escapeMarkdown,
} from 'discord.js'
import { EmbedBuilder } from '@discordjs/builders'
import type { TFunction } from 'i18next'
import { COLOR } from '@lucky/shared/constants'
import type { YearRecapPayload } from '@lucky/shared/services'
import { RECAP_OFF_BUTTON_ID } from '../../functions/music/recapOffButton'

/** The yearly mix button; its handler lives with the weekly mix. */
export const RECAP_YEAR_MIX_BUTTON_ID = 'recap_year_mix'
/** Below this many plays over the year the retrospective is not posted. */
export const YEAR_RECAP_MIN_PLAYS = 20

const FIELD_LIMIT = 1024
const LINE_LIMIT = 90
const LIST_N = 5
/**
 * A first stored week that starts this late in the year means the history
 * is partial, and the post says so instead of calling it the whole year.
 */
const FULL_YEAR_SLACK_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

function clip(text: string, max: number): string {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** Track metadata is untrusted: no newlines, no markdown, bounded length. */
function safe(text: string): string {
    return clip(escapeMarkdown(text.replace(/[\r\n]+/g, ' ')), LINE_LIMIT)
}

/** A Discord date tag: each reader sees it in their own locale. */
function dateTag(iso: string): string {
    return `<t:${Math.floor(Date.parse(iso) / 1000)}:D>`
}

function listened(seconds: number): string {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`
}

function ranked(items: Array<{ label: string; plays: number }>): string {
    const medals = ['🥇', '🥈', '🥉']
    return clip(
        items
            .slice(0, LIST_N)
            .map(
                (item, i) =>
                    `${medals[i] ?? `**${i + 1}.**`} ${safe(item.label)} · ×${item.plays}`,
            )
            .join('\n'),
        FIELD_LIMIT,
    )
}

/** Whether the stored weeks start late enough that the year is partial. */
export function isPartialYear(recap: YearRecapPayload): boolean {
    const start = Date.UTC(recap.year, 0, 1)
    return Date.parse(recap.from) - start > FULL_YEAR_SLACK_DAYS * DAY_MS
}

/**
 * "Lucky em 2026": the guild's year in music, posted once in December in the
 * recap channel. Names songs and artists, never who played them. When the
 * archive starts mid-year the description says from when it counts.
 */
export function buildYearRecapEmbed(
    recap: YearRecapPayload,
    t: TFunction,
): EmbedBuilder {
    const from = dateTag(recap.from)
    const to = dateTag(recap.to)
    const description = [
        t('music.recap.yearIntro', { year: recap.year }),
        isPartialYear(recap)
            ? t('music.recap.yearPartial', { from, to, year: recap.year + 1 })
            : t('music.recap.yearPeriod', { from, to }),
    ].join('\n\n')

    const fields = [
        {
            name: t('music.recap.yearPlaysName'),
            value: t('music.recap.yearPlaysValue', {
                plays: recap.plays,
                count: recap.weeks,
            }),
            inline: true,
        },
        {
            name: t('music.recap.listenedName'),
            value: listened(recap.listenedSeconds),
            inline: true,
        },
    ]
    if (recap.busiestWeek && recap.weeks > 1) {
        fields.push({
            name: t('music.recap.yearBusiestName'),
            value: t('music.recap.yearBusiestValue', {
                plays: recap.busiestWeek.plays,
                date: dateTag(recap.busiestWeek.to),
            }),
            inline: true,
        })
    }
    if (recap.topTracks.length > 0) {
        fields.push({
            name: t('music.recap.yearTopTracksName'),
            value: ranked(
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
            name: t('music.recap.yearTopArtistsName'),
            value: ranked(
                recap.topArtists.map((artist) => ({
                    label: artist.name,
                    plays: artist.plays,
                })),
            ),
            inline: false,
        })
    }

    return new EmbedBuilder()
        .setColor(COLOR.LUCKY_PURPLE)
        .setTitle(`🎉 ${t('music.recap.yearTitle', { year: recap.year })}`)
        .setDescription(description)
        .addFields(fields)
        .setFooter({ text: `Lucky · ${t('music.recap.offHint')}` })
}

export function buildYearMixButton(t: TFunction): ButtonBuilder {
    return new ButtonBuilder()
        .setCustomId(RECAP_YEAR_MIX_BUTTON_ID)
        .setLabel(t('music.recap.yearMixButton'))
        .setEmoji('▶️')
        .setStyle(ButtonStyle.Primary)
}

/** The year's mix and the off button, like every recap post (#2738). */
export function buildYearRecapRow(
    t: TFunction,
): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        buildYearMixButton(t),
        new ButtonBuilder()
            .setCustomId(RECAP_OFF_BUTTON_ID)
            .setLabel(t('music.recap.offButton'))
            .setEmoji('🔕')
            .setStyle(ButtonStyle.Secondary),
    )
}
