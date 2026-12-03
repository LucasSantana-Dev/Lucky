import {
    MessageFlags,
    type ButtonInteraction,
    type GuildMember,
} from 'discord.js'
import { errorLog, telemetryLog } from '@lucky/shared/utils'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { getServerPlaylist } from '../../services/serverPlaylist/serverPlaylist'
import type { CustomClient } from '../../types'
import { OFFER_TTL_MS } from '../../services/serverPlaylist/serverPlaylistOffer'
import { findMixTracks, playMix } from './recapMixButton'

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

/**
 * "Play the server playlist": the guild's favorites, shuffled, into the
 * clicker's voice channel. The offer's button is removed once it played, so
 * a second member does not queue the same list again.
 */
export async function handleServerPlaylistButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const guildId = interaction.guildId
    if (!guildId) return

    // Claimed before the first await: a double click queues the list once.
    const messageId = interaction.message.id
    if (clicked.has(messageId)) {
        await interaction.deferUpdate()
        return
    }
    clicked.add(messageId)
    try {
        await playServerPlaylist(interaction, guildId)
    } finally {
        clicked.delete(messageId)
    }
}

async function playServerPlaylist(
    interaction: ButtonInteraction,
    guildId: string,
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

    const tracks = await getServerPlaylist(guildId)
    const client = interaction.client as unknown as CustomClient
    const found =
        tracks.length > 0
            ? await findMixTracks(
                  client,
                  interaction,
                  shuffled(tracks),
                  tracks.length,
              )
            : []
    if (found.length === 0) {
        await reply(t('music.serverPlaylist.noTracks'))
        return
    }

    let queued: number
    try {
        queued = await playMix(client, interaction, voiceChannel, found)
    } catch (error) {
        errorLog({
            message: 'server playlist button: play failed',
            error,
            data: { guildId },
        })
        await reply(t('music.serverPlaylist.failed'))
        return
    }

    telemetryLog('server_playlist', { guildId, kind: 'played' })
    await interaction.message.edit({ components: [] }).catch(() => undefined)
    await reply(t('music.serverPlaylist.queued', { count: queued }))
}
