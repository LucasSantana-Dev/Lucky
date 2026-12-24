import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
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
import { registerPendingPlay } from '../services/onboarding/playOnVoiceJoin'
import { suggestVoiceChannelId } from '../utils/command/commandValidations'
import { botJoinBlock } from '../utils/command/botJoinBlock'
import { queueLeaveOptionsFor } from '../services/musicManagement/queueLeaveOptions'
import { followToVoice } from './player/followToVoice'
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

type SeedSong = { title: string; artist: string }

type StationGenre = {
    id: string
    query: string
    emoji: string
    // Well-known songs to start with; one is picked per click.
    seeds?: readonly SeedSong[]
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
// Several are searched at once and the first clean upload wins: SoundCloud
// has no clean one for some of these hits, and asking one by one would make
// the person wait for each miss.
const SEEDS_PER_ROUND = 3
const SEED_ROUNDS = 2

const seedQuery = (seed: SeedSong): string => `${seed.title} ${seed.artist}`

function shuffled<T>(items: readonly T[]): T[] {
    const copy = [...items]
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    return copy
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

// Words an upload of the original adds to its title.
const PLAIN_UPLOAD_WORDS = new Set(
    'official original music audio video lyric lyrics visualizer explicit hd hq by'.split(
        ' ',
    ),
)
const FEATURED_CREDIT = /[([]?\s?\b(?:feat|ft|featuring)\b[^()[\]|-]*[)\]]?/gi

const titleWords = (value: string): string[] =>
    value
        .normalize('NFKD')
        .replaceAll(/\p{M}/gu, '')
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)

/**
 * First upload that is the seed song itself: the title says the song, the
 * artist (there or in the account name) and nothing else. Any other word
 * marks another recording, and no word list covers them all: "Ed Sheeran &
 * Sia - Shape of You / The Greatest / Cheap Thrills", "Levitating (Fixed
 * Version)" and "Blinding Lights (Fideles Edit)" were the first song of 11
 * station starts between 11 and 23/12.
 */
export function pickCleanSeed(
    tracks: readonly Track[],
    seed: SeedSong,
): Track | null {
    const song = titleWords(seed.title)
    const artist = titleWords(seed.artist)
    const known = new Set([...song, ...artist, ...PLAIN_UPLOAD_WORDS])
    const isClean = (track: Track): boolean => {
        if (track.durationMS < SEED_MIN_MS || track.durationMS > SEED_MAX_MS)
            return false
        const words = titleWords(
            (track.title ?? '').replaceAll(FEATURED_CREDIT, ' '),
        )
        const namesArtist =
            artist.every((word) => words.includes(word)) ||
            compactName(track.author ?? '').includes(compactName(seed.artist))
        return (
            namesArtist &&
            song.every((word) => words.includes(word)) &&
            words.every((word) => known.has(word))
        )
    }
    return tracks.find(isClean) ?? null
}

type GuildLike = {
    id: string
    preferredLocale?: string | null
}

export async function createOnboardingStationRow(
    guild: GuildLike,
): Promise<ActionRowBuilder<ButtonBuilder>> {
    const t = await translatorForInteraction({ guildId: guild.id, guild })
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(`${ONBOARDING_STATION_BUTTON_PREFIX}play`)
            .setLabel(t('music.onboarding.playButton'))
            .setStyle(ButtonStyle.Primary),
    )
}

function logStationClick(data: {
    guildId: string
    genre: string
    started: boolean
    reason: string
}): void {
    infoLog({
        message: 'Onboarding station clicked',
        data: { event: 'onboarding_station', ...data },
    })
    void recordActivationEvent(
        data.guildId,
        'station_click',
        `${data.genre}:${data.reason}`,
    ).catch(() => undefined)
}

export async function handleOnboardingStationButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const guildId = interaction.guildId
    const genreId = interaction.customId.slice(
        ONBOARDING_STATION_BUTTON_PREFIX.length,
    )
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
        // Like a /play sent too early: it starts once they join a channel.
        registerPendingPlay(guildId, interaction.user.id, () =>
            startStationAfterJoin(interaction, guildId),
        )
        const suggestedId = suggestVoiceChannelId(interaction)
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createWarningEmbed(
                        t('music.station.notInVoiceTitle'),
                        suggestedId
                            ? t('music.errors.notInVoiceAutoStart', {
                                  channel: `<#${suggestedId}>`,
                              })
                            : t('music.errors.notInVoiceAutoStartAny'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const block = botJoinBlock(voiceChannel, interaction.guild.members.me)
    if (block) {
        logStationClick({
            guildId,
            genre: genre.id,
            started: false,
            reason: block,
        })
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    block === 'full'
                        ? createWarningEmbed(
                              t('music.errors.voiceFullTitle'),
                              t('music.errors.voiceFull', {
                                  channel: `<#${voiceChannel.id}>`,
                              }),
                          )
                        : createWarningEmbed(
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

    const client = interaction.client as CustomClient
    // Already answered when it waited for the member to join voice.
    const acknowledged = interaction.replied
        ? undefined
        : interaction.deferReply({ ephemeral: true })
    // Searched while Discord confirms the click (~0.4 s): this is the first
    // song a new server hears, and the two do not depend on each other.
    const seedLookup = pickGenreSeed(client, genre, interaction)
    // Awaited below; an expired click returns before that.
    seedLookup.catch(() => undefined)

    try {
        await acknowledged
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

    try {
        const queueBefore = resolveGuildQueue(client, guildId).queue
        const hadQueueBeforePlay = Boolean(queueBefore)
        await followToVoice(queueBefore, voiceChannel)
        const { query, seed } = await seedLookup
        // Without a seed (search stalled or found nothing), the song query
        // itself still beats the genre's "hits mix", whose first hit is the
        // random upload this replaced.
        const result = await client.player.play(voiceChannel, seed ?? query, {
            searchEngine: QueryType.SOUNDCLOUD_SEARCH,
            blockExtractors: SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS,
            requestedBy: interaction.user,
            nodeOptions: {
                metadata: {
                    channel: interaction.channel,
                    requestedBy: interaction.user,
                },
                connectionTimeout: ENVIRONMENT_CONFIG.PLAYER.CONNECTION_TIMEOUT,
                ...(await queueLeaveOptionsFor(guildId)),
            },
        })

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

async function startStationAfterJoin(
    interaction: ButtonInteraction,
    guildId: string,
): Promise<void> {
    const client = interaction.client as CustomClient
    // Someone else started the music while this member was joining.
    if (resolveGuildQueue(client, guildId).queue?.currentTrack) return
    await handleOnboardingStationButton(interaction)
}

type StationStart = { query: string; seed: Track | null }

async function pickGenreSeed(
    client: CustomClient,
    genre: StationGenre,
    interaction: ButtonInteraction,
): Promise<StationStart> {
    if (genre.seeds && genre.seeds.length > 0) {
        return pickHitSeed(client, genre.seeds, interaction)
    }
    const tracks = await searchSeedTracks(client, genre.query, interaction)
    return {
        query: genre.query,
        seed: tracks && pickStationSeed(tracks, undefined, genre.query),
    }
}

async function pickHitSeed(
    client: CustomClient,
    seeds: readonly SeedSong[],
    interaction: ButtonInteraction,
): Promise<StationStart> {
    const order = shuffled(seeds)
    // Kept for when no hit has a clean upload.
    let nextBest: StationStart | null = null
    for (let round = 0; round < SEED_ROUNDS; round++) {
        const start = round * SEEDS_PER_ROUND
        const batch = order.slice(start, start + SEEDS_PER_ROUND)
        let answered = false
        const lookups = batch.map(async (song): Promise<StationStart> => {
            const query = seedQuery(song)
            const tracks = await searchSeedTracks(client, query, interaction)
            answered ||= tracks !== null
            const clean = tracks && pickCleanSeed(tracks, song)
            if (clean) return { query, seed: clean }
            const other = tracks && pickStationSeed(tracks, song.artist, query)
            if (other) nextBest ??= { query, seed: other }
            throw new Error('no clean upload')
        })
        try {
            return await Promise.any(lookups)
        } catch {
            // A stalled or failed round is not repeated: the 5 s timeout
            // bounds the wait, and a second one would double it.
            if (!answered) break
        }
    }
    return nextBest ?? { query: seedQuery(order[0]), seed: null }
}

/** The search's tracks, or null when it failed or stalled. */
async function searchSeedTracks(
    client: CustomClient,
    query: string,
    interaction: ButtonInteraction,
): Promise<readonly Track[] | null> {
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
        return result?.tracks ?? null
    } catch (error) {
        warnLog({
            message: 'Onboarding station seed search failed, using the query',
            error,
        })
        return null
    } finally {
        clearTimeout(timer)
    }
}
