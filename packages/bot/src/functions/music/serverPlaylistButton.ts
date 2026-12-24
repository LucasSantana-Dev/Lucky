import {
    MessageFlags,
    type ButtonInteraction,
    type GuildMember,
    type VoiceBasedChannel,
} from 'discord.js'
import type { Track } from 'discord-player'
import { errorLog, telemetryLog } from '@lucky/shared/utils'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import {
    getServerPlaylist,
    type ServerPlaylistTrack,
} from '../../services/serverPlaylist/serverPlaylist'
import type { CustomClient } from '../../types'
import {
    OFFER_TTL_MS,
    SERVER_PLAYLIST_SHUFFLE_BUTTON_ID,
} from '../../services/serverPlaylist/serverPlaylistOffer'
import { resolveGuildQueue } from '../../services/musicManagement/queueResolver'
import { findMixTracks, playMix, type MixStarter } from './recapMixButton'

export type PlaylistOrder = 'ranked' | 'shuffled'

const clicked = new Set<string>()

/** Fisher-Yates on a copy: the same favorites, a different order each day. */
export function shuffled<T>(items: T[], random = Math.random): T[] {
    const copy = [...items]
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1))
        ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    return copy
}

/** What starting the playlist needs from a button click or a /play. */
export type PlaylistStarter = MixStarter

export type PlaylistStart =
    | {
          ok: true
          queued: number
          tracks: ServerPlaylistTrack[]
          /** False when music was already on and the songs joined the queue. */
          started: boolean
      }
    | { ok: false; reason: 'no_tracks' | 'failed' }

/**
 * Starts the guild's playlist in `voiceChannel`. The first song that resolves
 * starts playing at once and the rest are searched after it, in order, so the
 * call hears music in the time of one search instead of ten. When the bot is
 * already playing, the songs go to the end of the queue.
 */
export async function startServerPlaylist(
    client: CustomClient,
    starter: PlaylistStarter,
    voiceChannel: VoiceBasedChannel,
    order: PlaylistOrder,
    load: typeof getServerPlaylist = getServerPlaylist,
): Promise<PlaylistStart> {
    const guildId = starter.guildId as string
    const tracks = await load(guildId)
    const ordered = order === 'shuffled' ? shuffled(tracks) : tracks

    const result = await startTracks(
        client,
        starter,
        voiceChannel,
        ordered,
        'server playlist',
    )
    if (!result.ok) return result
    telemetryLog('server_playlist', {
        guildId,
        kind: 'played',
        order,
        queued: String(result.queued),
    })
    return { ...result, tracks: ordered }
}

type TracksStart =
    | { ok: true; queued: number; started: boolean }
    | { ok: false; reason: 'no_tracks' | 'failed' }

/** Plays a fixed list: the first hit at once, the rest queued behind it. */
export async function startTracks(
    client: CustomClient,
    starter: PlaylistStarter,
    voiceChannel: VoiceBasedChannel,
    ordered: { title: string; author: string }[],
    label: string,
): Promise<TracksStart> {
    const guildId = starter.guildId as string

    let first: Track | null = null
    let next = 0
    while (!first && next < ordered.length) {
        const [hit] = await findMixTracks(client, starter, [ordered[next]], 1)
        next++
        first = hit ?? null
    }
    if (!first) return { ok: false, reason: 'no_tracks' }

    // Read right before playing: what decides between starting and queueing.
    const started = !resolveGuildQueue(client, guildId).queue?.currentTrack
    try {
        await playMix(client, starter, voiceChannel, [first])
    } catch (error) {
        errorLog({
            message: `${label}: play failed`,
            error,
            data: { guildId },
        })
        return { ok: false, reason: 'failed' }
    }

    const rest = ordered.slice(next)
    const found =
        rest.length > 0
            ? await findMixTracks(client, starter, rest, rest.length)
            : []
    let queued = 1
    const { queue } = resolveGuildQueue(client, guildId)
    if (queue && found.length > 0) {
        for (const track of found) {
            track.requestedBy = starter.user
            queue.addTrack(track)
        }
        queued += found.length
    }
    return { ok: true, queued, started }
}

/**
 * "Play the server playlist" (ranked) and "Shuffle" on the offer: the
 * guild's favorites into the clicker's voice channel. The offer's buttons are
 * removed once it played, so a second member does not queue the list again.
 */
export async function handleServerPlaylistButton(
    interaction: ButtonInteraction,
): Promise<void> {
    if (!interaction.guildId) return
    const order: PlaylistOrder =
        interaction.customId === SERVER_PLAYLIST_SHUFFLE_BUTTON_ID
            ? 'shuffled'
            : 'ranked'
    await oncePerMessage(interaction, () =>
        playFromButton(
            interaction,
            'music.serverPlaylist',
            (client, voiceChannel) =>
                startServerPlaylist(client, interaction, voiceChannel, order),
        ),
    )
}

/** Claimed before the first await: a double click queues the list once. */
export async function oncePerMessage(
    interaction: ButtonInteraction,
    play: () => Promise<void>,
): Promise<void> {
    const messageId = interaction.message.id
    if (clicked.has(messageId)) {
        await interaction.deferUpdate()
        return
    }
    clicked.add(messageId)
    try {
        await play()
    } finally {
        clicked.delete(messageId)
    }
}

/** The click rules every offer card shares, around its own way of playing. */
export async function playFromButton(
    interaction: ButtonInteraction,
    keys: 'music.serverPlaylist' | 'music.christmasMix',
    start: (
        client: CustomClient,
        voiceChannel: VoiceBasedChannel,
    ) => Promise<
        | { ok: true; queued: number }
        | { ok: false; reason: 'no_tracks' | 'failed' }
    >,
): Promise<void> {
    await interaction.deferUpdate()

    const t = await translatorForInteraction(interaction)
    const reply = (content: string) =>
        interaction.followUp({ content, flags: MessageFlags.Ephemeral })

    const member = interaction.member as GuildMember
    const voiceChannel = member.voice?.channel
    if (!voiceChannel) {
        await reply(t('music.serverPlaylist.noVoice'))
        return
    }

    // The 15-minute expiry is a timer: after a restart, the age decides.
    if (Date.now() - interaction.message.createdTimestamp >= OFFER_TTL_MS) {
        await interaction.message
            .edit({ components: [] })
            .catch(() => undefined)
        await reply(t('music.serverPlaylist.expired'))
        return
    }
    const botChannel = interaction.guild?.members.me?.voice?.channelId
    if (botChannel && botChannel !== voiceChannel.id) {
        await reply(t('music.serverPlaylist.busy'))
        return
    }

    const client = interaction.client as unknown as CustomClient
    const result = await start(client, voiceChannel)
    if (!result.ok) {
        await reply(
            t(
                result.reason === 'failed'
                    ? `${keys}.failed`
                    : `${keys}.noTracks`,
            ),
        )
        return
    }

    await interaction.message.edit({ components: [] }).catch(() => undefined)
    await reply(t(`${keys}.queued`, { count: result.queued }))
}
