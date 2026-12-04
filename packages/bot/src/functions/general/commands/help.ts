import { SlashCommandBuilder } from '@discordjs/builders'
import {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    type ChatInputCommandInteraction,
    type StringSelectMenuInteraction,
    type Client,
} from 'discord.js'
import Command from '../../../models/Command'
import type { CustomClient } from '../../../types'
import { debugLog, infoLog, errorLog } from '@lucky/shared/utils'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    getCommandCategory,
    getAllCategories,
} from '../../../utils/command/commandCategory'
import { EMBED_COLORS } from '../../../utils/general/embeds'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'
import { isCommandAvailableInGuild } from '../../../config/hostedCommands'
import { TOP_GG_VOTE_URL, UPDATES_FOLLOW_URL } from '@lucky/shared/constants'
import { communityUrl } from '../../../services/ideaVote/ideaVote'
import type { TFunction } from 'i18next'
import { buildTrackedInviteUrl } from '../../../utils/general/trackedInviteUrl'
import { getFrontendOrigin } from '../../../utils/general/frontendOrigin'
import { commandDescriptionFor } from '../../../config/commandLocalizations'

// The hosted bot leads with music (decisions/2026-09-27-music-first-
// positioning.md point 2) and registers only the music set (#2736), so help
// lists only the commands this guild can actually run. Guilds with the full
// set (FULL_COMMANDS_GUILD_IDS) or a self-hosted copy see every category,
// one click away in the select menu below.
const DEFAULT_HELP_CATEGORY = 'music'
export const HELP_CATEGORY_SELECT_ID = 'help_category_select'

/** The language a translator is bound to (i18next sets it on getFixedT). */
function languageOf(t: TFunction): string | undefined {
    return (t as unknown as { lng?: string }).lng
}

/** A category's label in the reader's language, English when unknown. */
function categoryLabel(t: TFunction, key: string, fallback: string): string {
    return t(`general.help.categories.${key}`, { defaultValue: fallback })
}

function buildCategoryCommands(
    commands: Map<string, Command>,
    guildId: string | null | undefined,
    t: TFunction,
): Record<string, string[]> {
    const language = languageOf(t)
    const categories = getAllCategories()
    const categoryCommands: Record<string, string[]> = {}

    categories.forEach(({ key }) => {
        categoryCommands[key] = []
    })

    Array.from(commands.values()).forEach((command: Command) => {
        if (!isCommandAvailableInGuild(command.data.name, guildId)) return
        const category = getCommandCategory(command)
        const commandData = command.data
        const description = commandDescriptionFor(
            commandData.name,
            commandData.description,
            language,
        )
        categoryCommands[category].push(
            `**/${commandData.name}** — ${description}`,
        )
    })

    return categoryCommands
}

type HelpField = { name: string; value: string }

/** The subset of an interaction createHelpEmbeds needs, shared by the
 * slash-command reply and the category-select follow-up. */
type HelpInteractionLike = {
    user: { tag: string; displayAvatarURL(): string }
}

/**
 * Build the help into one or more embeds. Discord caps a single embed field
 * value at 1024 chars, an embed at 25 fields, and a whole message at 6000
 * chars across all embeds — so large categories are split across fields and
 * the fields are paged into multiple embeds (sent as follow-up messages)
 * rather than overflowing a single response, which throws.
 *
 * `categoryKeys`, when given, limits the fields to those categories (the
 * default hosted-bot view shows only 'music'); omit it to list everything.
 */
function createHelpEmbeds(
    categoryCommands: Record<string, string[]>,
    client: Client,
    interaction: HelpInteractionLike,
    t: TFunction,
    categoryKeys?: string[],
): EmbedBuilder[] {
    const allCategories = getAllCategories()
    const categories = categoryKeys
        ? allCategories.filter(({ key }) => categoryKeys.includes(key))
        : allCategories
    // Count only the categories actually shown on this page set, otherwise
    // a filtered view (e.g. music-only) would report the bot's full command
    // count in the footer while showing a fraction of them.
    const totalCommands = categories.reduce(
        (sum, { key }) => sum + (categoryCommands[key]?.length ?? 0),
        0,
    )

    const fields: HelpField[] = []
    for (const { key, label: englishLabel } of categories) {
        const label = categoryLabel(t, key, englishLabel)
        const commands = categoryCommands[key]
        if (commands.length === 0) {
            continue
        }
        const chunks = chunkByLength(commands)
        chunks.forEach((chunk, index) => {
            const name =
                index === 0
                    ? `${label} (${commands.length})`
                    : t('general.help.continued', { category: label })
            fields.push({ name, value: `\u200B\n${chunk}` })
        })
    }

    const pages: HelpField[][] = []
    let current: HelpField[] = []
    let currentChars = 0
    for (const field of fields) {
        const cost = field.name.length + field.value.length
        const overflows =
            current.length >= MAX_EMBED_FIELDS ||
            currentChars + cost > PAGE_CHAR_BUDGET
        if (overflows && current.length > 0) {
            pages.push(current)
            current = []
            currentChars = 0
        }
        current.push(field)
        currentChars += cost
    }
    if (current.length > 0) {
        pages.push(current)
    }
    if (pages.length === 0) {
        pages.push([])
    }

    const pageCount = pages.length
    return pages.map((pageFields, index) => {
        const embed = new EmbedBuilder()
            .setColor(EMBED_COLORS.INFO)
            .setTimestamp()
            .addFields(pageFields)

        if (index === 0) {
            embed
                .setTitle(
                    pageCount > 1
                        ? t('general.help.titlePaged', {
                              page: 1,
                              total: pageCount,
                          })
                        : t('general.help.title'),
                )
                .setDescription(
                    categoryKeys
                        ? t('general.help.descriptionFiltered')
                        : t('general.help.descriptionAll'),
                )
                .setThumbnail(client.user?.displayAvatarURL() ?? '')
                .setFooter({
                    text: t('general.help.footer', {
                        count: totalCommands,
                        user: interaction.user.tag,
                    }),
                    iconURL: interaction.user.displayAvatarURL(),
                })
        } else {
            embed.setTitle(
                t('general.help.titlePaged', {
                    page: index + 1,
                    total: pageCount,
                }),
            )
        }

        return embed
    })
}

const MAX_FIELD_VALUE = 1024
const MAX_EMBED_FIELDS = 25
// Leave headroom for the zero-width-space + newline prefix on each field value.
const FIELD_VALUE_BUDGET = MAX_FIELD_VALUE - 8
// Discord caps a message at 6000 chars across all embeds; keep headroom for
// the first page's title, description and footer.
const PAGE_CHAR_BUDGET = 5500

/**
 * Pack lines into newline-joined chunks, each at or below the field-value
 * budget, never splitting a single line across chunks.
 */
function chunkByLength(lines: string[]): string[] {
    const chunks: string[] = []
    let current = ''

    for (const line of lines) {
        const candidate = current === '' ? line : `${current}\n${line}`
        if (candidate.length > FIELD_VALUE_BUDGET && current !== '') {
            chunks.push(current)
            current = line
        } else {
            current = candidate
        }
    }
    if (current !== '') {
        chunks.push(current)
    }

    return chunks
}

async function handleHelpError(
    error: unknown,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    try {
        const t = await translatorForInteraction(interaction)
        await interactionReply({
            interaction,
            content: { content: t('general.help.error') },
        })
    } catch (editError) {
        errorLog({
            message: 'Failed to send error message:',
            error: editError,
        })
    }
    errorLog({ message: 'Help command error:', error })
}

/** One row letting the reader jump to any other command category. */
function buildCategorySelectRow(
    activeKey: string,
    categoryCommands: Record<string, string[]>,
    t: TFunction,
): ActionRowBuilder<StringSelectMenuBuilder> {
    // Categories with at least one command this guild can run, plus the
    // active one, so the menu never ends up with zero options.
    const select = new StringSelectMenuBuilder()
        .setCustomId(HELP_CATEGORY_SELECT_ID)
        .setPlaceholder(t('general.help.placeholder'))
        .addOptions(
            getAllCategories()
                .filter(
                    ({ key }) =>
                        key === activeKey ||
                        (categoryCommands[key]?.length ?? 0) > 0,
                )
                .map(({ key, label }) => ({
                    label: categoryLabel(t, key, label),
                    value: key,
                    default: key === activeKey,
                })),
        )

    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)
}

/**
 * Link row under the help reply: open the web dashboard (first, since people
 * reading help already have Lucky and could not find the panel on the site,
 * 2026-12-01), add Lucky to another server (recorded as source `bot`, medium
 * `help`), vote on top.gg, and follow the updates channel (opt-in product
 * news, in the server's own channel). Help is often read by people deciding
 * whether the bot is worth keeping or bringing elsewhere.
 */
export function buildHelpLinkRow(
    t: TFunction,
    frontendOrigin: string | null = getFrontendOrigin(),
): ActionRowBuilder<ButtonBuilder> {
    const row = new ActionRowBuilder<ButtonBuilder>()
    if (frontendOrigin) {
        row.addComponents(
            new ButtonBuilder()
                .setURL(`${frontendOrigin}/music`)
                .setLabel(t('general.links.openDashboard'))
                .setEmoji('🎛️')
                .setStyle(ButtonStyle.Link),
        )
    }
    const inviteUrl = buildTrackedInviteUrl('bot', 'help')
    if (inviteUrl) {
        row.addComponents(
            new ButtonBuilder()
                .setURL(inviteUrl)
                .setLabel(t('general.links.addLucky'))
                .setEmoji('➕')
                .setStyle(ButtonStyle.Link),
        )
    }
    row.addComponents(
        new ButtonBuilder()
            .setURL(TOP_GG_VOTE_URL)
            .setLabel(t('general.links.vote'))
            .setEmoji('💛')
            .setStyle(ButtonStyle.Link),
        new ButtonBuilder()
            .setURL(UPDATES_FOLLOW_URL)
            .setLabel(t('general.links.followUpdates'))
            .setEmoji('📣')
            .setStyle(ButtonStyle.Link),
        // The support server's ideas forum and help desk, through the tracked
        // /community route so clicks can be counted.
        new ButtonBuilder()
            .setURL(communityUrl('help'))
            .setLabel(t('general.links.ideasHelp'))
            .setEmoji('💡')
            .setStyle(ButtonStyle.Link),
    )
    return row
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('help')
        .setDescription('📚 Show all available commands.'),
    category: 'general',
    execute: async ({ client, interaction }) => {
        try {
            const t = await translatorForInteraction(interaction)
            const categoryCommands = buildCategoryCommands(
                client.commands,
                interaction.guildId,
                t,
            )
            const embeds = createHelpEmbeds(
                categoryCommands,
                client,
                interaction,
                t,
                [DEFAULT_HELP_CATEGORY],
            )
            const row = buildCategorySelectRow(
                DEFAULT_HELP_CATEGORY,
                categoryCommands,
                t,
            )

            debugLog({ message: 'Help command: Sending embed response' })
            // interactionReply edits the deferred reply on the first call and
            // routes subsequent calls to followUp (interaction.replied), so
            // each page lands as its own message within Discord's 6000 cap.
            // The category select only goes on the first page: attaching it
            // to every page would leave multiple "live" menus around, and
            // picking one on a later page only updates that one message,
            // leaving the others stuck showing a stale category.
            for (const [index, embed] of embeds.entries()) {
                await interactionReply({
                    interaction,
                    content: {
                        embeds: [embed],
                        components:
                            index === 0 ? [row, buildHelpLinkRow(t)] : [],
                    },
                })
            }
            infoLog({ message: 'Help command: Successfully sent response' })
        } catch (error) {
            await handleHelpError(error, interaction)
        }
    },
})

/**
 * Category-picker follow-up for the /help select menu. Edits the help
 * message in place (`.update()`) rather than sending a new reply, so
 * re-browsing categories doesn't spam the channel with extra messages.
 */
export async function handleHelpCategorySelect(
    interaction: StringSelectMenuInteraction,
    client: CustomClient,
): Promise<void> {
    try {
        // The default /help reply is not ephemeral, so anyone in the channel
        // can see and click its select menu. Only the original invoker may
        // change it: compare against the interaction that produced the
        // message, not the current interaction's own user (which would
        // trivially match). No metadata (message not sent from an
        // interaction, or Discord hasn't backfilled it) fails closed.
        const ownerId = interaction.message.interactionMetadata?.user.id
        if (interaction.user.id !== ownerId) {
            const t = await translatorForInteraction(interaction)
            await interactionReply({
                interaction,
                content: {
                    content: t('general.errors.menuNotYours'),
                    ephemeral: true,
                },
            })
            return
        }

        const selected = interaction.values[0]
        const t = await translatorForInteraction(interaction)
        const categoryCommands = buildCategoryCommands(
            client.commands,
            interaction.guildId,
            t,
        )
        const embeds = createHelpEmbeds(
            categoryCommands,
            client,
            interaction,
            t,
            [selected],
        )
        const row = buildCategorySelectRow(selected, categoryCommands, t)

        await interaction.update({
            embeds: [embeds[0]],
            components: [row, buildHelpLinkRow(t)],
        })

        // Extra pages are rare (only a very large category would need one);
        // send any beyond the first as plain follow-ups, with no select menu
        // of their own (same reasoning as the default /help reply above).
        for (const embed of embeds.slice(1)) {
            await interaction.followUp({ embeds: [embed] })
        }
    } catch (error) {
        errorLog({ message: 'Help category select error:', error })
        try {
            const t = await translatorForInteraction(interaction)
            await interactionReply({
                interaction,
                content: {
                    content: t('general.help.categoryError'),
                    ephemeral: true,
                },
            })
        } catch (replyError) {
            errorLog({
                message: 'Failed to send help category select error reply',
                error: replyError,
            })
        }
    }
}
