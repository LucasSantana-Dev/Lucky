import {
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    type ButtonInteraction,
    type GuildMember,
    type VoiceBasedChannel,
} from 'discord.js'
import type { TFunction } from 'i18next'
import type { Track } from 'discord-player'
import { errorLog } from '@lucky/shared/utils'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import {
    getWeeklyRecap,
    getYearRecap,
    type RecapPayload,
} from '@lucky/shared/services'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { recapIdentity } from '../../services/recap/recapIdentity'
import {
    comebackWindow,
    latestRecapBoundary,
    recapWindow,
} from '../../services/recap/recapWindow'
import { resolveGuildQueue } from '../../services/musicManagement/queueResolver'
import { recapMixPlayedTotal } from '../../utils/monitoring/prometheus'
import type { CustomClient } from '../../types'
import { queueLeaveOptionsFor } from '../../services/musicManagement/queueLeaveOptions'
import { searchTextWithFallbacks } from '../../utils/music/textSearchWithFallbacks'

export const RECAP_MIX_BUTTON_ID = 'recap_mix'

const MAX_MIX_TRACKS = 5

export function buildRecapMixButton(t: TFunction): ButtonBuilder {
    return new ButtonBuilder()
        .setCustomId(RECAP_MIX_BUTTON_ID)
        .setLabel(t('music.recap.mixButton'))
        .setEmoji('▶️')
        .setStyle(ButtonStyle.Primary)
}

/**
 * The year a retrospective clicked at `now` belongs to: December's post is
 * still clicked in January, so January counts as the year before.
 */
export function mixYear(now: Date): number {
    return now.getUTCMonth() === 0
        ? now.getUTCFullYear() - 1
        : now.getUTCFullYear()
}

/** The year's top tracks: every stored week plus the week in progress. */
async function yearTopTracks(
    guildId: string,
    now: Date,
): Promise<RecapPayload['topTracks']> {
    const year = mixYear(now)
    const until = new Date(Date.UTC(year + 1, 0, 1))
    const boundary = latestRecapBoundary(now)
    const current = await getWeeklyRecap(guildId, boundary, now, recapIdentity)
    // The week in progress is keyed by `now`, so it never matches a stored week.
    const recap = await getYearRecap(guildId, year, until, recapIdentity, [
        current,
    ])
    return recap.topTracks
}

export async function handleRecapMixButton(
    interaction: ButtonInteraction,
    scope: 'week' | 'year' = 'week',
): Promise<void> {
    const guildId = interaction.guildId
    if (!guildId) return

    await interaction.deferUpdate()

    const t = await translatorForInteraction(interaction)
    const reply = (content: string) =>
        interaction.followUp({ content, flags: MessageFlags.Ephemeral })

    const member = interaction.member as GuildMember
    const voiceChannel = member.voice?.channel
    if (!voiceChannel) {
        await reply(t('music.recap.mixNoVoice'))
        return
    }

    const topTracks =
        scope === 'year'
            ? await yearTopTracks(guildId, new Date())
            : await weekTopTracks(guildId)

    if (topTracks.length === 0) {
        await reply(t('music.recap.mixNoTracks'))
        return
    }

    const client = interaction.client as unknown as CustomClient
    const found = await findMixTracks(client, interaction, topTracks)
    if (found.length === 0) {
        await reply(t('music.recap.mixNoTracks'))
        return
    }

    let queued: number
    try {
        queued = await playMix(client, interaction, voiceChannel, found)
    } catch (error) {
        errorLog({
            message: 'recap mix button: play failed',
            error,
            data: { guildId },
        })
        await reply(t('music.recap.mixFailed'))
        return
    }

    recapMixPlayedTotal.inc()
    await reply(t('music.recap.mixQueued', { count: queued }))
}

/**
 * This week's top tracks; a quiet week (the comeback card, or an old recap
 * clicked later) falls back to what the guild played over the last four weeks.
 */
async function weekTopTracks(
    guildId: string,
): Promise<RecapPayload['topTracks']> {
    const boundary = latestRecapBoundary(new Date())
    const { from, to } = recapWindow(boundary)
    const recap = await getWeeklyRecap(guildId, from, to, recapIdentity)
    if (recap.topTracks.length > 0) return recap.topTracks
    const month = comebackWindow(boundary)
    return (await getWeeklyRecap(guildId, month.from, month.to, recapIdentity))
        .topTracks
}

// Search each top track concurrently, keep first search hit per track.
/** What a mix needs from whoever started it: a button or a /play. */
export type MixStarter = Pick<ButtonInteraction, 'guildId' | 'channel' | 'user'>

export async function findMixTracks(
    client: CustomClient,
    interaction: Pick<MixStarter, 'user'>,
    topTracks: { title: string; author: string }[],
    max = MAX_MIX_TRACKS,
): Promise<Track[]> {
    const results = await Promise.all(
        topTracks.slice(0, max).map(async (track) => {
            try {
                // Same arms as /play: AUTO alone dies on a Spotify 429.
                const result = await searchTextWithFallbacks(
                    client,
                    `${track.title} ${track.author}`,
                    interaction.user,
                    'Mix fallback search failed',
                )
                return result?.tracks?.[0] ?? null
            } catch {
                return null
            }
        }),
    )
    return results.filter((track): track is Track => track !== null)
}

// Plays the first track, queues the rest, returns how many tracks were
// actually accepted (a missing queue means only the first one is playing).
export async function playMix(
    client: CustomClient,
    interaction: MixStarter,
    voiceChannel: VoiceBasedChannel,
    found: Track[],
): Promise<number> {
    const guildId = interaction.guildId as string
    const vcMemberIds = Array.from(voiceChannel.members.values())
        .filter((m) => !m.user.bot)
        .map((m) => m.id)

    await client.player.play(voiceChannel, found[0], {
        nodeOptions: {
            metadata: {
                channel: interaction.channel,
                requestedBy: interaction.user,
                vcMemberIds,
            },
            selfDeaf: true,
            connectionTimeout: ENVIRONMENT_CONFIG.PLAYER.CONNECTION_TIMEOUT,
            ...(await queueLeaveOptionsFor(guildId)),
        },
        requestedBy: interaction.user,
    })

    if (found.length === 1) return 1

    const { queue } = resolveGuildQueue(client, guildId)
    if (!queue) {
        errorLog({
            message: 'recap mix button: queue not found, extra tracks dropped',
            error: new Error('queue missing after play'),
            data: { guildId, dropped: found.length - 1 },
        })
        return 1
    }
    for (const track of found.slice(1)) {
        track.requestedBy = interaction.user
        queue.addTrack(track)
    }
    return found.length
}
