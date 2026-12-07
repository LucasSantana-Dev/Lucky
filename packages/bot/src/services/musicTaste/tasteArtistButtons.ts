import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    escapeMarkdown,
    type ButtonInteraction,
} from 'discord.js'
import type { TFunction } from 'i18next'
import { errorLog } from '@lucky/shared/utils'
import { normalizeArtistKey } from '@lucky/shared/utils/artistKey'
import { recommendationFeedbackService } from '../musicRecommendation/feedbackService'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { cleanAuthor } from '../../utils/music/searchQueryCleaner'
import { primaryArtistName } from '../../utils/music/trackNormalization'
import { invalidateTasteSuggestions } from './tasteProfile'
import { noteReplySettled } from '../../handlers/player/replyCleanup'

/**
 * Follow-up buttons on the 👍/👎 reply: turn a vote on one song into a
 * preference for its artist, the same one `/taste more|less` saves.
 * `taste_artist:<prefer|block|dismiss>:<artist>`.
 */
export const TASTE_ARTIST_BUTTON_PREFIX = 'taste_artist:'

type Action = 'prefer' | 'block' | 'dismiss'

/** Discord caps a custom_id at 100 characters, prefix and action included. */
const MAX_ARTIST_IN_ID =
    100 - TASTE_ARTIST_BUTTON_PREFIX.length - 'prefer:'.length
/** Button labels are capped at 80 characters. */
const MAX_ARTIST_IN_LABEL = 50

/** The artist a vote is about: the track's main credit, cleaned. */
export function tasteArtistFromAuthor(
    author: string | undefined,
): string | null {
    const name = primaryArtistName(cleanAuthor(author ?? '')).trim()
    if (!normalizeArtistKey(name)) return null
    // A name that does not fit the custom_id would be saved cut short.
    if (name.length > MAX_ARTIST_IN_ID) return null
    return name
}

function shortLabel(artist: string): string {
    return artist.length > MAX_ARTIST_IN_LABEL
        ? `${artist.slice(0, MAX_ARTIST_IN_LABEL - 1)}…`
        : artist
}

/**
 * "⭐ More of X / Just this song" after a 👍, "🚫 Less of X / Just this
 * song" after a 👎. Null when the track has no usable artist.
 */
export function buildTasteArtistRow(
    t: TFunction,
    author: string | undefined,
    feedback: 'like' | 'dislike',
): ActionRowBuilder<ButtonBuilder> | null {
    const artist = tasteArtistFromAuthor(author)
    if (!artist) return null
    const action: Action = feedback === 'like' ? 'prefer' : 'block'
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(`${TASTE_ARTIST_BUTTON_PREFIX}${action}:${artist}`)
            .setLabel(
                t(
                    feedback === 'like'
                        ? 'music.thumbs.moreOfArtist'
                        : 'music.thumbs.lessOfArtist',
                    { artist: shortLabel(artist) },
                ),
            )
            .setStyle(
                feedback === 'like' ? ButtonStyle.Primary : ButtonStyle.Danger,
            ),
        new ButtonBuilder()
            .setCustomId(`${TASTE_ARTIST_BUTTON_PREFIX}dismiss:`)
            .setLabel(t('music.thumbs.justThisSong'))
            .setStyle(ButtonStyle.Secondary),
    )
}

function parse(customId: string): { action: Action; artist: string } | null {
    const rest = customId.slice(TASTE_ARTIST_BUTTON_PREFIX.length)
    const sep = rest.indexOf(':')
    if (sep < 0) return null
    const action = rest.slice(0, sep)
    const artist = rest.slice(sep + 1)
    if (action !== 'prefer' && action !== 'block' && action !== 'dismiss') {
        return null
    }
    return { action, artist }
}

/**
 * Click on one of those buttons. Edits the ephemeral reply in place: the
 * buttons go away and the text says what was saved. Works without a queue,
 * since the vote already happened.
 */
export async function handleTasteArtistButton(
    interaction: ButtonInteraction,
): Promise<void> {
    await answerTasteArtistButton(interaction)
    // The buttons are gone; the confirmation left behind is read in seconds.
    if (interaction.message) noteReplySettled(interaction.message.id)
}

async function answerTasteArtistButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const parsed = parse(interaction.customId)
    const guildId = interaction.guildId
    if (!parsed || !guildId) {
        await interaction.update({ components: [] })
        return
    }
    if (parsed.action === 'dismiss') {
        await interaction.update({ components: [] })
        return
    }
    const t = await translatorForInteraction(interaction)
    const artist = parsed.artist
    if (!normalizeArtistKey(artist)) {
        await interaction.update({ components: [] })
        return
    }
    try {
        await recommendationFeedbackService.setArtistFeedback(
            guildId,
            interaction.user.id,
            artist,
            parsed.action,
        )
        invalidateTasteSuggestions(guildId, interaction.user.id)
        await interaction.update({
            content: t(
                parsed.action === 'prefer'
                    ? 'music.commands.taste.moreDone'
                    : 'music.commands.taste.lessDone',
                { artist: escapeMarkdown(artist) },
            ),
            components: [],
            allowedMentions: { parse: [] },
        })
    } catch (error) {
        errorLog({
            message: 'Failed to save artist taste from the thumbs reply',
            error,
            data: { guildId },
        })
        await interaction.update({
            content: t('music.commands.taste.failed'),
            components: [],
        })
    }
}
