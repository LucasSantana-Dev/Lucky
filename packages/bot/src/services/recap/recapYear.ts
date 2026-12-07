import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    escapeMarkdown,
    type ButtonInteraction,
} from 'discord.js'
import { EmbedBuilder } from '@discordjs/builders'
import type { TFunction } from 'i18next'
import { COLOR } from '@lucky/shared/constants'
import type { YearRecapPayload } from '@lucky/shared/services'
import { RECAP_OFF_BUTTON_ID } from '../../functions/music/recapOffButton'
import type { YearCards } from './recapYearCards'

/** The yearly mix button; its handler lives with the weekly mix. */
export const RECAP_YEAR_MIX_BUTTON_ID = 'recap_year_mix'
/** "My retrospective": a private card of one's own year in the server. */
export const RECAP_YEAR_MINE_BUTTON_ID = 'recap_year_mine'
/** "How we count": an ephemeral note on what the numbers mean. */
export const RECAP_YEAR_HOW_BUTTON_ID = 'recap_year_how'
export const YEAR_HERO_FILE = 'retrospectiva.jpg'
export const YEAR_SOUND_FILE = 'retrospectiva-som.jpg'
export const YEAR_GRID_FILE = 'retrospectiva-top.jpg'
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

export function buildYearMineButton(t: TFunction): ButtonBuilder {
    return new ButtonBuilder()
        .setCustomId(RECAP_YEAR_MINE_BUTTON_ID)
        .setLabel(t('music.recap.yearMineButton'))
        .setEmoji('🎧')
        .setStyle(ButtonStyle.Primary)
}

/** An embed that only shows an attached image. */
function imageEmbed(file: string): EmbedBuilder {
    return new EmbedBuilder()
        .setColor(COLOR.LUCKY_PURPLE)
        .setImage(`attachment://${file}`)
}

/**
 * The retrospective message. With the story card, the first embed carries
 * the title, the period and the card, then the sound card and the top tracks
 * grid when they rendered; the numbers live in the images. Without the story
 * card, the full text embed.
 */
export function buildYearRecapMessage(
    recap: YearRecapPayload,
    t: TFunction,
    cards: YearCards,
): {
    embeds: EmbedBuilder[]
    files: AttachmentBuilder[]
    components: Array<ActionRowBuilder<ButtonBuilder>>
} {
    const components = [buildYearRecapRow(t)]
    if (!cards.hero) {
        return {
            embeds: [buildYearRecapEmbed(recap, t)],
            files: [],
            components,
        }
    }
    const full = buildYearRecapEmbed(recap, t)
    const { title, description, footer } = full.toJSON()
    const head = new EmbedBuilder()
        .setColor(COLOR.LUCKY_PURPLE)
        .setTitle(title ?? null)
        .setDescription(description ?? null)
        .setImage(`attachment://${YEAR_HERO_FILE}`)
    const files = [
        new AttachmentBuilder(cards.hero, {
            name: YEAR_HERO_FILE,
            description: t('music.recap.yearCardAlt', { year: recap.year }),
        }),
    ]
    const embeds = [head]
    if (cards.sound) {
        embeds.push(imageEmbed(YEAR_SOUND_FILE))
        files.push(
            new AttachmentBuilder(cards.sound, {
                name: YEAR_SOUND_FILE,
                description: t('music.recap.yearSoundAlt', {
                    year: recap.year,
                }),
            }),
        )
    }
    if (cards.grid) {
        embeds.push(imageEmbed(YEAR_GRID_FILE))
        files.push(
            new AttachmentBuilder(cards.grid, {
                name: YEAR_GRID_FILE,
                description: t('music.recap.yearGridAlt', { year: recap.year }),
            }),
        )
    }
    // The off hint goes under the last image.
    if (footer) embeds[embeds.length - 1].setFooter({ text: footer.text })
    return { embeds, files, components }
}

/** Replies only to whoever clicked: what the numbers count and from when. */
export async function handleYearHowButton(
    interaction: ButtonInteraction,
    t: TFunction,
): Promise<void> {
    await interaction.reply({
        content: t('music.recap.yearHow'),
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
    })
}

/**
 * "My retrospective", the year's mix and the off button, like every recap
 * post (#2738).
 */
export function buildYearRecapRow(
    t: TFunction,
): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        buildYearMineButton(t),
        buildYearMixButton(t),
        new ButtonBuilder()
            .setCustomId(RECAP_YEAR_HOW_BUTTON_ID)
            .setLabel(t('music.recap.yearHowButton'))
            .setEmoji('🔎')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(RECAP_OFF_BUTTON_ID)
            .setLabel(t('music.recap.offButton'))
            .setEmoji('🔕')
            .setStyle(ButtonStyle.Secondary),
    )
}
