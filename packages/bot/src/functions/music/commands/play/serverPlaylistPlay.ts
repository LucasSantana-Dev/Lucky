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
} from '../../../../services/serverPlaylist/serverPlaylistOffer'
import { startServerPlaylist } from '../../serverPlaylistButton'

/**
 * The `/play` query value of the "Server playlist" suggestion. Not a URL and
 * not something a member types, so it never collides with a real search.
 */
export const SERVER_PLAYLIST_QUERY = 'lucky:server-playlist'

const CHOICE_CACHE_MS = 5 * 60 * 1000
const CHOICE_NAME_LIMIT = 100
const choiceCache = new Map<string, { count: number; expiresAt: number }>()

/** Test hook: forget the cached playlist sizes. */
export function resetServerPlaylistChoices(): void {
    choiceCache.clear()
}

function fold(text: string): string {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

async function playlistSize(guildId: string, now: number): Promise<number> {
    const cached = choiceCache.get(guildId)
    if (cached && cached.expiresAt > now) return cached.count
    const count = (await getServerPlaylist(guildId, new Date(now))).length
    choiceCache.set(guildId, { count, expiresAt: now + CHOICE_CACHE_MS })
    return count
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
        if (count < MIN_PLAYLIST_TRACKS) return []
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
    await interaction.editReply({
        content: t('music.serverPlaylist.started', { count: result.queued }),
        ...message,
        allowedMentions: { parse: [] },
    })
}
