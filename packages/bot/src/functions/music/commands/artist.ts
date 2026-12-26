import {
    beginRequest,
    bindResult,
    bindTracks,
} from '../../../services/musicManagement/playRequestEvidence'
import { SlashCommandBuilder } from '@discordjs/builders'
import { QueryType } from 'discord-player'
import type {
    GuildMember,
    ChatInputCommandInteraction,
    VoiceBasedChannel,
} from 'discord.js'
import Command from '../../../models/Command'
import type { CommandExecuteParams } from '../../../types/CommandData'
import {
    requireVoiceChannel,
    requireDJRole,
} from '../../../utils/command/commandValidations'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import { moveUserTrackToPriority } from '../../../services/musicManagement/queueManipulation'
import {
    createErrorEmbed,
    createSuccessEmbed,
    createWarningEmbed,
} from '../../../utils/general/embeds'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    errorLog,
    warnLog,
    getSpotifyClientToken,
    searchSpotifyTracks,
} from '@lucky/shared/utils'
import { handleArtistDiscography } from './artist/artistDiscography'
import { createUserFriendlyError } from '@lucky/shared/utils/general/errorSanitizer'
import { assertDefined } from '@lucky/shared/utils/guards'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import { featureToggleService } from '@lucky/shared/services'
import { isUnknownInteractionError } from './play/queryUtils'
import {
    reserveCollaborativeRequest,
    type CollaborativeReservation,
} from './play/handlers/collaborativeLimit'
import {
    SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS,
    TEXT_SEARCH_BLOCKED_EXTRACTORS,
} from './play/handlers/resolveProvider'
import { isHostedYoutubeEnabled } from '../../../config/featureFlags'
import type { CustomClient } from '../../../types/CustomClient'
import { followToVoice } from '../../../handlers/player/followToVoice'
import { queueLeaveOptionsFor } from '../../../services/musicManagement/queueLeaveOptions'
import { AsmrBlockedError, isAsmrTrack } from '../../../utils/music/asmrFilter'
import {
    classifyOutcome,
    markCommandOutcome,
} from '../../../utils/monitoring/commandOutcome'

const DEFAULT_LIMIT = 10
const MAX_LIMIT = 20
// discord-player-spotify's SpotifyAPI.search() hardcodes limit=10 in both
// of its request branches, with no options param to raise it (#2304). Only
// worth topping up past this when a caller actually asked for more.
const SPOTIFY_SEARCH_CAP = 10

type ArtistTrack = NonNullable<
    Awaited<ReturnType<CustomClient['player']['search']>>
>['tracks'][number]

/**
 * Tops up a capped Spotify search-arm result by hitting Spotify's real
 * `/v1/search` endpoint (no hardcoded limit) directly, then resolving each
 * new track into a playable discord-player Track the same way discography
 * mode already does. Returns [] (never throws) on any failure — the
 * existing capped pool is still a valid result, just short of `limit`.
 */
async function topUpSpotifyTracks({
    client,
    interaction,
    artistName,
    limit,
    existingUrls,
}: {
    client: CustomClient
    interaction: ChatInputCommandInteraction
    artistName: string
    limit: number
    existingUrls: Set<string>
}): Promise<ArtistTrack[]> {
    try {
        const accessToken = await getSpotifyClientToken()
        if (!accessToken) return []

        const refs = await searchSpotifyTracks(accessToken, artistName, limit)
        // Resolving costs a player search per reference, so take only the
        // slots the capped pool left unfilled. Resolving every new reference
        // would do up to `limit` lookups and then discard most of the results
        // at the slice further down.
        const newRefs = refs
            .filter((ref) => !existingUrls.has(ref.url))
            .slice(0, Math.max(limit - existingUrls.size, 0))
        if (!newRefs.length) return []

        const resolved = await Promise.all(
            newRefs.map(async (ref) => {
                try {
                    const result = await client.player.search(ref.url, {
                        requestedBy: interaction.user,
                        searchEngine: QueryType.SPOTIFY_SONG,
                    })
                    return result?.tracks[0] ?? null
                } catch (error) {
                    warnLog({
                        message: 'Artist search top-up track resolve failed',
                        data: { url: ref.url, error: String(error) },
                    })
                    return null
                }
            }),
        )
        return resolved.filter((t): t is ArtistTrack => t !== null)
    } catch (error) {
        warnLog({
            message: 'Artist search top-up failed',
            data: { artistName, error: String(error) },
        })
        return []
    }
}

// Spotify first (richest artist metadata), then the same text-search fallback
// arms #play uses. SpotifyAPI.search() swallows every error and returns null,
// so a dead credential or a rotated anon-token flow surfaced here as
// "No tracks found for artist X" for *every* artist, with no telemetry (#2049).
const SEARCH_ARMS = [
    { engine: QueryType.SPOTIFY_SEARCH, blocked: undefined },
    {
        engine: QueryType.YOUTUBE_SEARCH,
        blocked: TEXT_SEARCH_BLOCKED_EXTRACTORS,
    },
    {
        engine: QueryType.SOUNDCLOUD_SEARCH,
        blocked: SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS,
    },
] as const

type ArtistSearchResult = Awaited<ReturnType<CustomClient['player']['search']>>

/** First search arm that finds tracks for the artist, or null. */
async function searchArtistArms(
    client: CustomClient,
    interaction: ChatInputCommandInteraction,
    artistName: string,
): Promise<{
    searchResult: ArtistSearchResult
    resolvedEngine: QueryType
} | null> {
    for (const arm of SEARCH_ARMS) {
        // HOSTED_YOUTUBE_ENABLED (decisions/2026-09-27-music-first-
        // positioning.md point 3): no extractor is registered to
        // serve this engine, so skip the arm instead of paying for a
        // guaranteed miss.
        if (
            arm.engine === QueryType.YOUTUBE_SEARCH &&
            !isHostedYoutubeEnabled()
        ) {
            continue
        }
        let armResult: ArtistSearchResult
        try {
            armResult = await client.player.search(artistName, {
                requestedBy: interaction.user,
                searchEngine: arm.engine,
                ...(arm.blocked ? { blockExtractors: [...arm.blocked] } : {}),
            })
        } catch (error) {
            warnLog({
                message: 'Artist search arm threw',
                data: {
                    artistName,
                    engine: String(arm.engine),
                    error: String(error),
                },
            })
            continue
        }

        if (armResult?.tracks.length) {
            return { searchResult: armResult, resolvedEngine: arm.engine }
        }

        warnLog({
            message: 'Artist search arm returned no tracks',
            data: { artistName, engine: String(arm.engine) },
        })
    }
    return null
}

/** The search result, topped up past the Spotify arm cap when needed. */
async function withSpotifyTopUp({
    client,
    interaction,
    artistName,
    limit,
    resolvedEngine,
    tracks,
}: {
    client: CustomClient
    interaction: ChatInputCommandInteraction
    artistName: string
    limit: number
    resolvedEngine: QueryType
    tracks: ArtistTrack[]
}): Promise<ArtistTrack[]> {
    let tracksPool = tracks

    // The Spotify arm is capped at SPOTIFY_SEARCH_CAP regardless of
    // what was asked for (#2304). Only pay for a top-up when it's
    // actually needed: the winning arm was Spotify, it hit the cap
    // (a lower count means the artist genuinely has fewer results,
    // not that more are being withheld), and more were requested.
    if (
        resolvedEngine === QueryType.SPOTIFY_SEARCH &&
        tracksPool.length >= SPOTIFY_SEARCH_CAP &&
        limit > SPOTIFY_SEARCH_CAP
    ) {
        const topUp = await topUpSpotifyTracks({
            client,
            interaction,
            artistName,
            limit,
            existingUrls: new Set(tracksPool.map((t) => t.url)),
        })
        if (topUp.length) {
            tracksPool = [...tracksPool, ...topUp]
        }
    }
    return tracksPool
}

/** The tracks by the artist, best match tier first, ASMR left out. */
function pickArtistTracks(
    tracksPool: ArtistTrack[],
    artistLower: string,
    limit: number,
): ArtistTrack[] {
    // Prefer exact match, then word-boundary match, then substring match.
    // This prevents "Prince" from routing to "Prince Royce".
    const exactMatch = tracksPool.filter(
        (t) => t.author.toLowerCase() === artistLower,
    )
    const wordMatch = tracksPool.filter((t) => {
        const words = t.author.toLowerCase().split(/[\s,&/]+/)
        return words.some((w) => w === artistLower)
    })
    const substringMatch = tracksPool.filter((t) =>
        t.author.toLowerCase().includes(artistLower),
    )
    // Take the narrowest tier that matched anything. The thresholds
    // used to be `>= 3`, which discarded the artist filter whenever an
    // artist had fewer than three tracks in the top results and queued
    // the raw search order instead. `/artist queen` hit exactly that in
    // production on 2026-08-21: Spotify's results for "queen" put
    // "Queencard" by i-dle among them, and with under three
    // author-matched tracks the filter was dropped, so a K-pop track
    // played after Bohemian Rhapsody.
    //
    // Two tracks genuinely by the artist beat ten by whoever the
    // provider ranked highly: /artist promises tracks BY the artist.
    // Exact author match is trusted at any count: one track that is
    // definitely by the artist beats ten the provider merely ranked
    // highly. `/artist queen` hit that in production on 2026-08-21 —
    // Spotify's results for "queen" include "Queencard" by i-dle, and
    // the old `>= 3` threshold dropped the filter entirely whenever
    // fewer than three tracks matched, queueing the raw order.
    //
    // The fuzzy tiers keep the higher bar. `wordMatch` tokenises the
    // author, so `/artist prince` matches "Prince Royce" on one token;
    // trusting a single fuzzy hit would confidently queue the wrong
    // artist, which is the failure the original threshold was written
    // to prevent.
    const byArtist =
        exactMatch.length > 0
            ? exactMatch
            : wordMatch.length >= 3
              ? wordMatch
              : substringMatch.length >= 3
                ? substringMatch
                : []
    // The queue drops ASMR as it is added, so count what stays (#3001).
    return (byArtist.length > 0 ? byArtist : tracksPool)
        .filter((track) => !isAsmrTrack(track))
        .slice(0, limit)
}

/** Replies that nothing playable was found; a user error, not a failure. */
async function replyNoArtistResults(
    interaction: ChatInputCommandInteraction,
    message: string,
): Promise<void> {
    markCommandOutcome(interaction, { outcome: 'user_error' })
    await interactionReply({
        interaction,
        content: { embeds: [createErrorEmbed('No results', message)] },
    })
}

async function reportArtistError(
    interaction: ChatInputCommandInteraction,
    artistName: string,
    guildId: string,
    error: unknown,
): Promise<void> {
    if (isUnknownInteractionError(error)) return
    markCommandOutcome(interaction, classifyOutcome({ error }))
    errorLog({
        message: 'Artist command error:',
        error,
        data: { artistName, guildId },
    })
    try {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed('Error', createUserFriendlyError(error)),
                ],
                ephemeral: true,
            },
        })
    } catch {
        // interaction already replied
    }
}

/**
 * The /artist top-tracks flow after the reply was deferred: search the
 * artist, queue the best matches and reply. Also used by /play for a
 * Spotify artist link (#3274).
 */
export async function queueArtistTopTracks({
    client,
    interaction,
    voiceChannel,
    artistName,
    limit = DEFAULT_LIMIT,
    reservation,
}: {
    client: CustomClient
    interaction: ChatInputCommandInteraction
    voiceChannel: VoiceBasedChannel
    artistName: string
    limit?: number
    /** Committed once the first track is queued (#3269). */
    reservation?: CollaborativeReservation
}): Promise<void> {
    const guildId = assertDefined(interaction.guildId, 'artist guild id')
    try {
        const found = await searchArtistArms(client, interaction, artistName)
        if (!found) {
            await replyNoArtistResults(
                interaction,
                `No tracks found for artist **${artistName}**.`,
            )
            return
        }

        const tracksPool = await withSpotifyTopUp({
            client,
            interaction,
            artistName,
            limit,
            resolvedEngine: found.resolvedEngine,
            tracks: found.searchResult.tracks,
        })

        const artistLower = artistName.toLowerCase()
        const tracks = pickArtistTracks(tracksPool, artistLower, limit)

        const firstTrack = tracks[0]
        if (!firstTrack) {
            await replyNoArtistResults(
                interaction,
                new AsmrBlockedError().message,
            )
            return
        }

        await followToVoice(
            resolveGuildQueue(client, guildId).queue,
            voiceChannel,
        )
        const playResult = await client.player.play(
            voiceChannel,
            firstTrack.url,
            {
                afterSearch: async (result) => bindResult(interaction, result),
                nodeOptions: {
                    metadata: {
                        channel: interaction.channel,
                        requestedBy: interaction.user,
                    },
                    connectionTimeout:
                        ENVIRONMENT_CONFIG.PLAYER.CONNECTION_TIMEOUT,
                    ...(await queueLeaveOptionsFor(guildId)),
                },
                requestedBy: interaction.user,
                searchEngine:
                    found.resolvedEngine === QueryType.SPOTIFY_SEARCH
                        ? QueryType.SPOTIFY_SONG
                        : QueryType.AUTO,
            },
        )
        // The first track is queued: the request counts.
        reservation?.commit()

        const { queue } = resolveGuildQueue(client, guildId)
        if (!queue) {
            markCommandOutcome(interaction, {
                outcome: 'error',
                errorClass: 'QueueUnavailable',
            })
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed('Error', 'Could not create queue.'),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        bindTracks(interaction, tracks.slice(1))
        for (const track of tracks.slice(1)) {
            track.requestedBy = interaction.user
            queue.addTrack(track)
        }

        moveUserTrackToPriority(queue, playResult.track)

        const displayArtist =
            tracks.find((t) => t.author.toLowerCase().includes(artistLower))
                ?.author ?? artistName

        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createSuccessEmbed(
                        `🎤 ${displayArtist}`,
                        `Queued **${tracks.length}** track${tracks.length === 1 ? '' : 's'} by **${displayArtist}**.`,
                    ),
                ],
            },
        })
    } catch (error) {
        await reportArtistError(interaction, artistName, guildId, error)
    }
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('artist')
        .setDescription('Queue top tracks from a specific artist')
        .addStringOption((option) =>
            option
                .setName('name')
                .setDescription('Artist name')
                .setRequired(true),
        )
        .addIntegerOption((option) =>
            option
                .setName('limit')
                .setDescription(
                    `Tracks to queue (default ${DEFAULT_LIMIT}, max ${MAX_LIMIT}). Ignored when discography is true.`,
                )
                .setRequired(false)
                .setMinValue(1)
                .setMaxValue(MAX_LIMIT),
        )
        .addBooleanOption((option) =>
            option
                .setName('discography')
                .setDescription(
                    'Queue the whole discography, most famous first, instead of a fixed count. Skip/stop when done.',
                )
                .setRequired(false),
        ),
    category: 'music',
    execute: async ({
        client,
        interaction,
    }: CommandExecuteParams): Promise<void> => {
        if (!interaction.guildId) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            'Error',
                            'This command can only be used in a server',
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        const isEnabled = await featureToggleService.isEnabled(
            'ARTIST_COMMAND',
            {
                guildId: interaction.guildId,
            },
        )
        if (!isEnabled) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createWarningEmbed(
                            'Feature unavailable',
                            'The /artist command is currently disabled.',
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        const member = interaction.member as GuildMember
        if (!(await requireVoiceChannel(interaction))) return
        if (!(await requireDJRole(interaction, interaction.guildId))) return

        const voiceChannel = assertDefined(
            member.voice.channel,
            'voice channel present after requireVoiceChannel guard',
        )
        const artistName = interaction.options.getString('name', true)
        const limit = interaction.options.getInteger('limit') ?? DEFAULT_LIMIT
        const discography =
            interaction.options.getBoolean('discography') ?? false

        beginRequest(interaction, interaction.guildId, 'artist')
        try {
            await interaction.deferReply()
        } catch (error) {
            if (isUnknownInteractionError(error)) return
            throw error
        }

        const reservation = await reserveCollaborativeRequest(
            interaction,
            interaction.guildId,
        )
        if (!reservation) return

        try {
            if (discography) {
                await handleArtistDiscography({
                    client,
                    interaction,
                    voiceChannel,
                    artistName,
                    reservation,
                })
            } else {
                await queueArtistTopTracks({
                    client,
                    interaction,
                    voiceChannel,
                    artistName,
                    limit,
                    reservation,
                })
            }
        } finally {
            reservation.settle()
        }
    },
})
