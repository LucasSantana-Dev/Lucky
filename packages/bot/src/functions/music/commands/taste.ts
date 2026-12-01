import { SlashCommandBuilder } from '@discordjs/builders'
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    type ChatInputCommandInteraction,
} from 'discord.js'
import { COLOR } from '@lucky/shared/constants'
import { normalizeArtistKey } from '@lucky/shared/utils/artistKey'
import Command from '../../../models/Command'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { interactionReply } from '../../../utils/general/interactionReply'
import { requireGuild } from '../../../utils/command/commandValidations'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'
import { recommendationFeedbackService } from '../../../services/musicRecommendation/feedbackService'
import {
    getMemberTaste,
    getServerTaste,
    invalidateTasteSuggestions,
    MEMBER_HISTORY_DAYS,
    SERVER_HISTORY_DAYS,
    type ArtistCount,
} from '../../../services/musicTaste/tasteProfile'
import { getFrontendOrigin } from '../../../utils/general/frontendOrigin'
import {
    spotifyTasteOfMembers,
    type SpotifyListeningTaste,
} from '../../../spotify/spotifyListeningTaste'

type T = Awaited<ReturnType<typeof translatorForInteraction>>

/** Longest artist name echoed back, so a pasted paragraph stays readable. */
const MAX_ARTIST_LENGTH = 100
/** Field values are capped at 1024 characters by Discord. */
const MAX_FIELD_LENGTH = 1000
/** How long `/taste view` waits for a first read of the person's Spotify. */
const SPOTIFY_WAIT_MS = 3000

function joinNames(names: readonly string[], limit = 10): string {
    return names.slice(0, limit).join(', ').slice(0, MAX_FIELD_LENGTH)
}

function countedList(rows: readonly ArtistCount[]): string {
    return rows
        .map((a, i) => `${i + 1}. ${a.name} (${a.count})`)
        .join('\n')
        .slice(0, MAX_FIELD_LENGTH)
}

function panelRow(t: T): ActionRowBuilder<ButtonBuilder>[] {
    const origin = getFrontendOrigin()
    if (!origin) return []
    return [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
                .setLabel(t('music.commands.taste.openPanel'))
                .setURL(`${origin}/music/artists`)
                .setStyle(ButtonStyle.Link),
        ),
    ]
}

/** Top artists first, then the artists filling their latest playlists. */
function spotifyArtists(taste: SpotifyListeningTaste): string[] {
    const counts = new Map<string, { name: string; count: number }>()
    for (const name of taste.playlistArtists) {
        const key = normalizeArtistKey(name)
        if (!key) continue
        const entry = counts.get(key) ?? { name, count: 0 }
        entry.count++
        counts.set(key, entry)
    }
    const fromPlaylists = [...counts.values()]
        .sort((a, b) => b.count - a.count)
        .map((e) => e.name)
    const seen = new Set<string>()
    return [...taste.topArtists, ...fromPlaylists].filter((name) => {
        const key = normalizeArtistKey(name)
        if (!key || seen.has(key)) return false
        seen.add(key)
        return true
    })
}

/**
 * The person's own Spotify, only to themselves: what autoplay reads from it,
 * and a nudge to link again when the link predates playlist access.
 */
async function addSpotifyFields(
    embed: EmbedBuilder,
    userId: string,
    t: T,
): Promise<void> {
    const [taste] = await spotifyTasteOfMembers([userId], SPOTIFY_WAIT_MS)
    if (!taste) return
    const names = spotifyArtists(taste)
    if (names.length > 0) {
        embed.addFields({
            name: t('music.commands.taste.spotifyField'),
            value: joinNames(names),
        })
    }
    if (!taste.playlistsAllowed) {
        embed.addFields({
            name: t('music.commands.taste.relinkTitle'),
            value: t('music.commands.taste.relinkHint'),
        })
    }
}

async function replyEmbed(
    interaction: ChatInputCommandInteraction,
    embed: EmbedBuilder,
    components: ActionRowBuilder<ButtonBuilder>[] = [],
): Promise<void> {
    await interactionReply({
        interaction,
        content: { embeds: [embed], components, ephemeral: true },
    })
}

async function replyText(
    interaction: ChatInputCommandInteraction,
    content: string,
): Promise<void> {
    await interactionReply({
        interaction,
        content: { content, ephemeral: true },
    })
}

async function handleView(
    interaction: ChatInputCommandInteraction,
    guildId: string,
    t: T,
): Promise<void> {
    const target = interaction.options.getUser('member') ?? interaction.user
    const isSelf = target.id === interaction.user.id
    const taste = await getMemberTaste(guildId, target.id)
    const name =
        interaction.guild?.members.cache.get(target.id)?.displayName ??
        target.globalName ??
        target.username

    const emptyMoreKey = isSelf
        ? 'music.commands.taste.moreEmptySelf'
        : 'music.commands.taste.moreEmptyOther'

    const embed = new EmbedBuilder()
        .setColor(COLOR.LUCKY_PURPLE)
        .setTitle(t('music.commands.taste.viewTitle', { name }))
        .addFields(
            {
                name: t('music.commands.taste.moreField'),
                value:
                    taste.preferred.length > 0
                        ? joinNames(taste.preferred)
                        : t(emptyMoreKey),
            },
            {
                name: t('music.commands.taste.requestedField', {
                    days: MEMBER_HISTORY_DAYS,
                }),
                value:
                    taste.topRequested.length > 0
                        ? countedList(taste.topRequested)
                        : t('music.commands.taste.requestedEmpty'),
            },
        )
        .setFooter({ text: t('music.commands.taste.viewFooter') })

    // A person's "less" list stays private: it reads as a judgement.
    if (isSelf && taste.blocked.length > 0) {
        embed.addFields({
            name: t('music.commands.taste.lessField'),
            value: joinNames(taste.blocked),
        })
    }
    if (isSelf) await addSpotifyFields(embed, target.id, t)
    await replyEmbed(interaction, embed, panelRow(t))
}

async function handleServer(
    interaction: ChatInputCommandInteraction,
    guildId: string,
    t: T,
): Promise<void> {
    const taste = await getServerTaste(guildId)
    const embed = new EmbedBuilder()
        .setColor(COLOR.LUCKY_PURPLE)
        .setTitle(
            t('music.commands.taste.serverTitle', {
                server: interaction.guild?.name ?? '',
            }),
        )
        .addFields({
            name: t('music.commands.taste.serverArtistsField', {
                days: SERVER_HISTORY_DAYS,
            }),
            value:
                taste.topArtists.length > 0
                    ? countedList(taste.topArtists)
                    : t('music.commands.taste.serverEmpty'),
        })
        .setFooter({ text: t('music.commands.taste.serverFooter') })
    if (taste.topRequesters.length > 0) {
        embed.addFields({
            name: t('music.commands.taste.serverRequestersField'),
            value: taste.topRequesters.map((id) => `<@${id}>`).join(', '),
        })
    }
    await replyEmbed(interaction, embed, panelRow(t))
}

async function handleArtistChange(
    interaction: ChatInputCommandInteraction,
    guildId: string,
    t: T,
    action: 'more' | 'less' | 'remove',
): Promise<void> {
    const artist = (interaction.options.getString('artist') ?? '')
        .trim()
        .slice(0, MAX_ARTIST_LENGTH)
    if (!normalizeArtistKey(artist)) {
        await replyText(interaction, t('music.commands.taste.artistMissing'))
        return
    }
    const userId = interaction.user.id
    try {
        if (action === 'remove') {
            await recommendationFeedbackService.removeArtistFeedback(
                guildId,
                userId,
                artist,
            )
        } else {
            await recommendationFeedbackService.setArtistFeedback(
                guildId,
                userId,
                artist,
                action === 'more' ? 'prefer' : 'block',
            )
        }
    } catch {
        await replyText(interaction, t('music.commands.taste.failed'))
        return
    }
    invalidateTasteSuggestions(guildId, userId)
    await replyText(
        interaction,
        t(`music.commands.taste.${action}Done`, { artist }),
    )
}

/**
 * `/taste`: see and steer the music taste autoplay follows, from Discord.
 * The same data as the Musical taste page in the dashboard. Every answer is
 * only shown to the person who asked.
 */
export default new Command({
    data: new SlashCommandBuilder()
        .setName('taste')
        .setDescription(
            '🎧 See and tune your music taste, which guides autoplay',
        )
        .addSubcommand((sub) =>
            sub
                .setName('view')
                .setDescription(
                    'Show your music taste in this server (or someone else’s)',
                )
                .addUserOption((opt) =>
                    opt
                        .setName('member')
                        .setDescription('Whose taste to show (default: you)'),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('server')
                .setDescription('Show what this server listens to the most'),
        )
        .addSubcommand((sub) =>
            sub
                .setName('more')
                .setDescription(
                    'Autoplay brings more of this artist when you are in the call',
                )
                .addStringOption((opt) =>
                    opt
                        .setName('artist')
                        .setDescription('Artist name')
                        .setRequired(true)
                        .setAutocomplete(true),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('less')
                .setDescription('Autoplay stops playing this artist for you')
                .addStringOption((opt) =>
                    opt
                        .setName('artist')
                        .setDescription('Artist name')
                        .setRequired(true)
                        .setAutocomplete(true),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('remove')
                .setDescription('Undo a more or less for an artist')
                .addStringOption((opt) =>
                    opt
                        .setName('artist')
                        .setDescription('Artist name')
                        .setRequired(true)
                        .setAutocomplete(true),
                ),
        ),
    category: 'music',
    execute: async ({ interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        const guildId = interaction.guildId
        if (!guildId) return
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
        const t = await translatorForInteraction(interaction)
        const sub = interaction.options.getSubcommand()
        switch (sub) {
            case 'view':
                await handleView(interaction, guildId, t)
                return
            case 'server':
                await handleServer(interaction, guildId, t)
                return
            case 'more':
            case 'less':
            case 'remove':
                await handleArtistChange(interaction, guildId, t, sub)
                return
            default:
                await replyText(interaction, t('music.commands.taste.failed'))
        }
    },
})
