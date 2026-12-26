import { beginRequest } from '../../../../services/musicManagement/playRequestEvidence'
import type {
    ChatInputCommandInteraction,
    Guild,
    GuildMember,
} from 'discord.js'
import type { TFunction } from 'i18next'
import { errorLog } from '@lucky/shared/utils'
import { translatorForInteraction } from '../../../../i18n/translatorForInteraction'
import type { CustomClient } from '../../../../types'
import { getServerPlaylist } from '../../../../services/serverPlaylist/serverPlaylist'
import {
    buildServerPlaylistMessage,
    MIN_PLAYLIST_TRACKS,
    sendWithCardFallback,
} from '../../../../services/serverPlaylist/serverPlaylistOffer'
import { startServerPlaylist } from '../../serverPlaylistButton'

/**
 * The `/play` query value of the "Server playlist" suggestion. Not a URL and
 * not something a member types, so it never collides with a real search.
 */
export const SERVER_PLAYLIST_QUERY = 'lucky:server-playlist'

const CHOICE_CACHE_MS = 5 * 60 * 1000
const CHOICE_CACHE_MAX = 1000
const CHOICE_NAME_LIMIT = 100
/**
 * Discord drops an autocomplete answer after 3 seconds; past this the
 * suggestion is left out and the read keeps going to fill the cache.
 */
export const CHOICE_LOOKUP_TIMEOUT_MS = 1500
/** A read still pending after this is dropped, so a hung one is not kept. */
const IN_FLIGHT_MAX_MS = 30 * 1000
const choiceCache = new Map<string, { count: number; expiresAt: number }>()
const inFlight = new Map<string, Promise<number>>()

/** Test hook: forget the cached playlist sizes. */
export function resetServerPlaylistChoices(): void {
    choiceCache.clear()
    inFlight.clear()
}

function remember(guildId: string, count: number, now: number): void {
    choiceCache.delete(guildId)
    if (choiceCache.size >= CHOICE_CACHE_MAX) {
        for (const [key, entry] of choiceCache) {
            if (entry.expiresAt <= now) choiceCache.delete(key)
        }
        const oldest = choiceCache.keys().next().value
        if (choiceCache.size >= CHOICE_CACHE_MAX && oldest !== undefined) {
            choiceCache.delete(oldest)
        }
    }
    choiceCache.set(guildId, { count, expiresAt: now + CHOICE_CACHE_MS })
}

function fold(text: string): string {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

/** The playlist's size, or null when the read did not answer in time. */
async function playlistSize(
    guildId: string,
    now: number,
): Promise<number | null> {
    const cached = choiceCache.get(guildId)
    if (cached && cached.expiresAt > now) return cached.count
    let read = inFlight.get(guildId)
    if (!read) {
        // A read dropped after IN_FLIGHT_MAX_MS may still finish: only the
        // read that is still the guild's current one may touch its state.
        const isCurrent = () => inFlight.get(guildId) === pending
        const pending: Promise<number> = getServerPlaylist(
            guildId,
            new Date(now),
        )
            .then((tracks) => {
                if (isCurrent()) remember(guildId, tracks.length, now)
                return tracks.length
            })
            .finally(() => {
                if (isCurrent()) inFlight.delete(guildId)
            })
        read = pending
        inFlight.set(guildId, read)
        const drop = setTimeout(() => {
            if (inFlight.get(guildId) === pending) inFlight.delete(guildId)
        }, IN_FLIGHT_MAX_MS)
        drop.unref?.()
        void read.finally(() => clearTimeout(drop)).catch(() => undefined)
    }
    let timer: NodeJS.Timeout | undefined
    return Promise.race([
        read,
        new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), CHOICE_LOOKUP_TIMEOUT_MS)
        }),
    ]).finally(() => clearTimeout(timer))
}

/**
 * The "🎶 Server playlist" suggestion for `/play`: shown first while nothing
 * is typed yet, or when what was typed is part of its name, and only for a
 * guild with enough favorites. Never throws: autocomplete must answer.
 */
export async function serverPlaylistChoice(
    guildId: string,
    typed: string,
    t: TFunction,
    now = Date.now(),
): Promise<Array<{ name: string; value: string }>> {
    try {
        const search = fold(typed)
        const label = t('music.serverPlaylist.choiceMatch')
        if (search && !fold(label).includes(search)) return []
        const count = await playlistSize(guildId, now)
        if (count === null || count < MIN_PLAYLIST_TRACKS) return []
        return [
            {
                name: t('music.serverPlaylist.choice', { count }).slice(
                    0,
                    CHOICE_NAME_LIMIT,
                ),
                value: SERVER_PLAYLIST_QUERY,
            },
        ]
    } catch (error) {
        errorLog({
            message: 'server playlist: autocomplete choice failed',
            error,
            data: { guildId },
        })
        return []
    }
}

/**
 * `/play` with the server playlist picked: plays it in its ranked order,
 * starting the session when the bot is idle and joining the queue when it
 * plays already, then answers with the playlist's card and tracklist.
 */
export async function playServerPlaylistFromCommand(
    client: CustomClient,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const member = interaction.member as GuildMember | null
    const voiceChannel = member?.voice?.channel
    if (!voiceChannel) {
        await interaction.reply({
            content: t('music.serverPlaylist.noVoice'),
            ephemeral: true,
        })
        return
    }
    const botChannel = interaction.guild?.members.me?.voice?.channelId
    if (botChannel && botChannel !== voiceChannel.id) {
        await interaction.reply({
            content: t('music.serverPlaylist.busy'),
            ephemeral: true,
        })
        return
    }

    if (interaction.guildId)
        beginRequest(interaction, interaction.guildId, 'server_playlist')
    await interaction.deferReply()
    const result = await startServerPlaylist(
        client,
        interaction,
        voiceChannel,
        'ranked',
    )
    if (!result.ok) {
        await interaction.editReply({
            content: t(
                result.reason === 'failed'
                    ? 'music.serverPlaylist.failed'
                    : 'music.serverPlaylist.noTracks',
            ),
        })
        return
    }
    const message = await buildServerPlaylistMessage(
        interaction.guild as Guild,
        result.tracks,
        t,
        { buttons: false },
    )
    // Already playing: the songs joined the queue, they did not start.
    const content = t(
        result.started
            ? 'music.serverPlaylist.started'
            : 'music.serverPlaylist.queued',
        { count: result.queued },
    )
    await sendWithCardFallback(
        (reply) =>
            interaction.editReply({
                content,
                ...reply,
                allowedMentions: { parse: [] },
            }),
        message,
    )
}
