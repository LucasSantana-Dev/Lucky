import { musicExperimentArm } from '../services/musicGrowthExperiment'
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    PermissionFlagsBits,
    type ButtonInteraction,
    type GuildMember,
} from 'discord.js'
import { QueryType, type Track } from 'discord-player'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import { recordActivationEvent } from '@lucky/shared/services'
import { infoLog, warnLog } from '@lucky/shared/utils'
import type { CustomClient } from '../types'
import {
    createErrorEmbed,
    createSuccessEmbed,
    createWarningEmbed,
} from '../utils/general/embeds'
import { interactionReply } from '../utils/general/interactionReply'
import { isUnknownInteractionError } from '../functions/music/commands/play/queryUtils'
import { SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS } from '../functions/music/commands/play/handlers/resolveProvider'
import { runPostPlayBackgroundOps } from '../functions/music/commands/play/handlers/postPlayBackgroundOps'
import { resolveGuildQueue } from '../services/musicManagement/queueResolver'
import { translatorForInteraction } from '../i18n/translatorForInteraction'
import { queueLeaveOptionsFor } from '../services/musicManagement/queueLeaveOptions'
import { isAlteredVersionName } from './player/soundcloudMatcher'

/**
 * One-click music station on the join onboarding embed (#2473). Seeds
 * playback from SoundCloud — never YouTube — so it works with
 * HOSTED_YOUTUBE_ENABLED=false, then hands over to the existing autoplay
 * pipeline (setupTrackHandlers/replenishQueue), which is wired globally on
 * the player instance and needs nothing special triggered from here.
 *
 * See decisions/2026-09-27-music-first-positioning.md point 2/3.
 */

export const ONBOARDING_STATION_BUTTON_PREFIX = 'station_'

// Guilds with a station play in flight. The reply only lands once the stream
// starts (~10s), and users click again meanwhile, which queued the station
// twice (#2922). Entries expire so a hung play cannot block the guild forever.
const STATION_START_LOCK_MS = 30_000
const stationStartsInFlight = new Map<string, { startedAt: number }>()

function isStationStarting(guildId: string): boolean {
    const entry = stationStartsInFlight.get(guildId)
    if (entry === undefined) return false
    if (Date.now() - entry.startedAt < STATION_START_LOCK_MS) return true
    stationStartsInFlight.delete(guildId)
    return false
}

type StationGenre = {
    id: string
    query: string
    emoji: string
    // Well-known songs to start with; one is picked per click.
    seeds?: readonly { title: string; artist: string }[]
}

// SoundCloud search queries. Deliberately never routed through
// QueryType.YOUTUBE_SEARCH or AUTO — see onboardingStation.spec.ts.
const STATION_GENRES: readonly StationGenre[] = [
    { id: 'lofi', query: 'lofi hip hop beats to relax', emoji: '🎧' },
    { id: 'gaming', query: 'gaming music mix', emoji: '🎮' },
    { id: 'pop', query: 'pop hits mix', emoji: '🎤' },
    { id: 'brMix', query: 'as mais tocadas no brasil hits mix', emoji: '🇧🇷' },
    {
        id: 'play',
        query: 'popular music hits mix',
        emoji: '▶️',
        seeds: [
            { title: 'Blinding Lights', artist: 'The Weeknd' },
            { title: 'Levitating', artist: 'Dua Lipa' },
            { title: 'Shape of You', artist: 'Ed Sheeran' },
            { title: 'Flowers', artist: 'Miley Cyrus' },
            { title: 'As It Was', artist: 'Harry Styles' },
            { title: 'Uptown Funk', artist: 'Mark Ronson' },
            { title: 'Bad Guy', artist: 'Billie Eilish' },
            { title: 'Starboy', artist: 'The Weeknd' },
        ],
    },
]

// The "hits mix" query's first song-length hit was a random upload ("Hello!
// (Miami 2023, Hits...)"): 5 of 22 new guilds stopped or replaced it within a
// minute and one left 31 s later (5/12). The first song a server hears is a
// hit everyone knows instead, and autoplay takes it from there.
export function pickStationQuery(
    genre: Pick<StationGenre, 'query' | 'seeds'>,
    random: () => number = Math.random,
): { query: string; artist?: string } {
    const seeds = genre.seeds ?? []
    if (seeds.length === 0) return { query: genre.query }
    const seed = seeds[Math.floor(random() * seeds.length) % seeds.length]
    return { query: `${seed.title} ${seed.artist}`, artist: seed.artist }
}

// Most station queries end in "mix", and SoundCloud's top hit for those is
// often an hour-long DJ compilation. Prod 2026-11-22: a new guild's first
// track was a 2021 "Top 100" mashup, paused after 18 s and the bot was
// removed 13 s later. Seed with a normal-length song instead and let autoplay
// take it from there.
const SEED_MIN_MS = 60_000
const SEED_MAX_MS = 8 * 60_000
// A stalled search must not outlive the 30 s station lock.
const SEED_SEARCH_TIMEOUT_MS = 5_000

const ARTIST_ACCOUNT_SUFFIXES = ['official', 'music', 'vevo']
const compactName = (value: string) =>
    value.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, '')

/**
 * First result that looks like a single song, or null to keep the query.
 * With an artist, an upload by that artist wins over a cover or a fan upload
 * listed above it. Altered versions (cover, 8D, slowed, nightcore...) never
 * seed the station unless the query asks for them: "Bad Guy (8D AUDIO)",
 * "Uptown Funk (MAX & Mike Tompkins Cover)" and "starboy (slowed + reverb)"
 * were the first song of three new servers, all gone within minutes (12/12).
 */
export function pickStationSeed(
    tracks: readonly Track[],
    artist?: string,
    query = '',
): Track | null {
    const songs = tracks.filter(
        (track) =>
            track.durationMS >= SEED_MIN_MS &&
            track.durationMS <= SEED_MAX_MS &&
            !isAlteredVersionName(
                track.title ?? '',
                `${query} ${artist ?? ''}`,
            ),
    )
    const wanted = artist ? compactName(artist) : ''
    // Exact account name, or the name plus a label suffix ("TheWeekndVEVO");
    // "The Weeknd Cover" is a fan account and does not count.
    const isArtist = (author: string) => {
        const name = compactName(author)
        return (
            name === wanted ||
            ARTIST_ACCOUNT_SUFFIXES.some((suffix) => name === wanted + suffix)
        )
    }
    const byArtist = wanted
        ? songs.find((track) => isArtist(track.author ?? ''))
        : undefined
    return byArtist ?? songs[0] ?? null
}

type GuildLike = {
    id: string
    preferredLocale?: string | null
}

export async function createOnboardingStationRow(
    guild: GuildLike,
    source?: '247',
): Promise<ActionRowBuilder<ButtonBuilder>> {
    const t = await translatorForInteraction({ guildId: guild.id, guild })
    const tag =
        source === '247' && musicExperimentArm(guild.id, 'activation')
            ? 'play_247'
            : 'play'
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(`${ONBOARDING_STATION_BUTTON_PREFIX}${tag}`)
            .setLabel(t('music.onboarding.playButton'))
            .setStyle(ButtonStyle.Primary),
    )
}

function recordStationClick(
    from247: boolean,
    data: {
        guildId: string
        genre: string
        started: boolean
        reason: string
    },
): void {
    infoLog({
        message: 'Onboarding station clicked',
        data: { event: 'onboarding_station', ...data },
    })
    void recordActivationEvent(
        data.guildId,
        'station_click',
        `${data.genre}:${data.reason}${from247 ? ':247' : ''}`,
    ).catch(() => undefined)
}

export async function handleOnboardingStationButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const guildId = interaction.guildId
    const button = interaction.customId.slice(
        ONBOARDING_STATION_BUTTON_PREFIX.length,
    )
    // Legacy buttons stay valid. Never infer a source from the order of events.
    const from247 = button === 'play_247'
    const genreId = from247 ? 'play' : button
    const logStationClick = recordStationClick.bind(null, from247)
    const genre = STATION_GENRES.find((candidate) => candidate.id === genreId)

    if (!guildId || !interaction.guild || !genre) {
        logStationClick({
            guildId: guildId ?? 'unknown',
            genre: genreId || 'unknown',
            started: false,
            reason: 'invalid_request',
        })
        const t = await translatorForInteraction(interaction)
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('general.errors.title'),
                        t('general.errors.buttonUnavailable'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const t = await translatorForInteraction(interaction)
    const member = interaction.member as GuildMember
    const voiceChannel = member.voice.channel
    if (!voiceChannel) {
        logStationClick({
            guildId,
            genre: genre.id,
            started: false,
            reason: 'not_in_voice',
        })
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createWarningEmbed(
                        t('music.station.notInVoiceTitle'),
                        t('music.station.notInVoiceDescription'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const me = interaction.guild.members.me
    const hasVoicePermissions = Boolean(
        me &&
        voiceChannel
            .permissionsFor(me)
            ?.has([PermissionFlagsBits.Connect, PermissionFlagsBits.Speak]),
    )
    if (!hasVoicePermissions) {
        logStationClick({
            guildId,
            genre: genre.id,
            started: false,
            reason: 'missing_permissions',
        })
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createWarningEmbed(
                        t('music.station.missingPermissionsTitle'),
                        t('music.station.missingPermissionsDescription'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    if (isStationStarting(guildId)) {
        logStationClick({
            guildId,
            genre: genre.id,
            started: false,
            reason: 'already_playing',
        })
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createWarningEmbed(
                        t('music.station.alreadyStartingTitle'),
                        t('music.station.alreadyStartingDescription'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }
    const startToken = { startedAt: Date.now() }
    stationStartsInFlight.set(guildId, startToken)
    // An expired start must not release a newer click's lock.
    const releaseStart = (): void => {
        if (stationStartsInFlight.get(guildId) === startToken)
            stationStartsInFlight.delete(guildId)
    }

    try {
        await interaction.deferReply({ ephemeral: true })
    } catch (error) {
        releaseStart()
        if (isUnknownInteractionError(error)) {
            logStationClick({
                guildId,
                genre: genre.id,
                started: false,
                reason: 'interaction_expired',
            })
            return
        }
        throw error
    }

    const client = interaction.client as CustomClient
    try {
        const hadQueueBeforePlay = Boolean(
            resolveGuildQueue(client, guildId).queue,
        )
        const { station, seed } = await pickGenreSeed(
            client,
            genre,
            interaction,
        )
        // Without a seed (search stalled or found nothing), the song query
        // itself still beats the genre's "hits mix", whose first hit is the
        // random upload this replaced.
        const result = await client.player.play(
            voiceChannel,
            seed ?? station.query,
            {
                searchEngine: QueryType.SOUNDCLOUD_SEARCH,
                blockExtractors: SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS,
                requestedBy: interaction.user,
                nodeOptions: {
                    metadata: {
                        channel: interaction.channel,
                        requestedBy: interaction.user,
                    },
                    connectionTimeout:
                        ENVIRONMENT_CONFIG.PLAYER.CONNECTION_TIMEOUT,
                    ...(await queueLeaveOptionsFor(guildId)),
                },
            },
        )

        // Without this, the seed track plays once and stops: trackEventHandlers
        // only replenishes the queue in QueueRepeatMode.AUTOPLAY, and a fresh
        // queue defaults to OFF. This is the same call /play makes for a
        // guild's first-ever queue (playHandler.ts) — it reads the guild's
        // stored preference (default: on) and flips repeatMode accordingly.
        const { queue } = resolveGuildQueue(client, guildId)
        void runPostPlayBackgroundOps({
            queue,
            guildId,
            track: result.track,
            hadQueueBeforePlay,
            isPlaylist: false,
            // A station click is a first play too (#2738).
            recapTarget:
                interaction.guild && interaction.channelId
                    ? {
                          guild: interaction.guild,
                          channelId: interaction.channelId,
                      }
                    : null,
        }).catch((backgroundOpsError: unknown) => {
            warnLog({
                message: 'Onboarding station post-play background ops failed',
                error: backgroundOpsError,
                data: { guildId, genre: genre.id },
            })
        })

        logStationClick({
            guildId,
            genre: genre.id,
            started: true,
            reason: 'ok',
        })
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createSuccessEmbed(
                        t('music.station.startedTitle'),
                        t('music.station.startedDescription', {
                            genre: t(`music.station.genres.${genre.id}`),
                        }),
                    ),
                ],
                ephemeral: true,
            },
        })
    } catch (error) {
        warnLog({
            message: 'Onboarding station failed to start playback',
            error,
            data: { guildId, genre: genre.id },
        })
        logStationClick({
            guildId,
            genre: genre.id,
            started: false,
            reason: 'playback_error',
        })
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.station.failedTitle'),
                        t('music.station.failedDescription'),
                    ),
                ],
                ephemeral: true,
            },
        })
    } finally {
        releaseStart()
    }
}

// Only covers or edits for the first hit: one more try with another hit
// before falling back to the raw query, whose first result is the same kind
// of upload.
async function pickGenreSeed(
    client: CustomClient,
    genre: StationGenre,
    interaction: ButtonInteraction,
): Promise<{
    station: { query: string; artist?: string }
    seed: Track | null
}> {
    const first = pickStationQuery(genre)
    const { seed, searched } = await findStationSeed(
        client,
        first.query,
        interaction,
        first.artist,
    )
    const otherSeeds = (genre.seeds ?? []).filter(
        (other) => `${other.title} ${other.artist}` !== first.query,
    )
    // A stalled or failed search is not retried: the 5 s timeout bounds the
    // wait, and a second one would double it.
    if (seed || !searched || !first.artist || otherSeeds.length === 0) {
        return { station: first, seed }
    }
    const retry = pickStationQuery({ ...genre, seeds: otherSeeds })
    const second = await findStationSeed(
        client,
        retry.query,
        interaction,
        retry.artist,
    )
    return { station: retry, seed: second.seed }
}

async function findStationSeed(
    client: CustomClient,
    query: string,
    interaction: ButtonInteraction,
    artist?: string,
): Promise<{ seed: Track | null; searched: boolean }> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
        const timeout = new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), SEED_SEARCH_TIMEOUT_MS)
        })
        const result = await Promise.race([
            client.player.search(query, {
                searchEngine: QueryType.SOUNDCLOUD_SEARCH,
                blockExtractors: SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS,
                requestedBy: interaction.user,
            }),
            timeout,
        ])
        if (!result) return { seed: null, searched: false }
        return {
            seed: pickStationSeed(result.tracks, artist, query),
            searched: true,
        }
    } catch (error) {
        warnLog({
            message: 'Onboarding station seed search failed, using the query',
            error,
        })
        return { seed: null, searched: false }
    } finally {
        clearTimeout(timer)
    }
}
