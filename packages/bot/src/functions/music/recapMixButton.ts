import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    type ButtonInteraction,
    type Client,
    type GuildMember,
    type VoiceBasedChannel,
    type VoiceState,
} from 'discord.js'
import type { TFunction } from 'i18next'
import type { Track } from 'discord-player'
import { errorLog, infoLog } from '@lucky/shared/utils'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import {
    getWeeklyRecap,
    getYearRecap,
    recordActivationEvent,
    type RecapPayload,
} from '@lucky/shared/services'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { recapIdentity } from '@lucky/shared/services/render/recapIdentity'
import {
    monthWindow,
    latestRecapBoundary,
    recapWindow,
} from '../../services/recap/recapWindow'
import { resolveGuildQueue } from '../../services/musicManagement/queueResolver'
import {
    recapMixArmedTotal,
    recapMixPlayedTotal,
} from '../../utils/monitoring/prometheus'
import {
    armMix,
    cancelArmedMix,
    hasArmedMix,
    takeArmedMix,
} from '../../services/recap/armedMix'
import { hasPendingPlayInGuild } from '../../services/onboarding/playOnVoiceJoin'
import type { CustomClient } from '../../types'
import { queueLeaveOptionsFor } from '../../services/musicManagement/queueLeaveOptions'
import { searchTextWithFallbacks } from '../../utils/music/textSearchWithFallbacks'

export const RECAP_MIX_BUTTON_ID = 'recap_mix'
/** "Cancel" on the private note that confirms an armed mix. */
export const RECAP_MIX_CANCEL_BUTTON_ID = 'recap_mix_cancel'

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

type MixOutcome = { queued: number } | 'no_tracks' | 'failed'

/** Finds the scope's top tracks and starts them in the member's channel. */
async function startMix(
    client: CustomClient,
    starter: MixStarter,
    voiceChannel: VoiceBasedChannel,
    scope: 'week' | 'year',
): Promise<MixOutcome> {
    const guildId = starter.guildId as string
    const topTracks =
        scope === 'year'
            ? await yearTopTracks(guildId, new Date())
            : await weekTopTracks(guildId)
    if (topTracks.length === 0) return 'no_tracks'

    const found = await findMixTracks(client, starter, topTracks)
    if (found.length === 0) return 'no_tracks'

    try {
        return { queued: await playMix(client, starter, voiceChannel, found) }
    } catch (error) {
        errorLog({
            message: 'recap mix button: play failed',
            error,
            data: { guildId },
        })
        return 'failed'
    }
}

function cancelRow(t: TFunction): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(RECAP_MIX_CANCEL_BUTTON_ID)
            .setLabel(t('music.recap.mixArmCancel'))
            .setStyle(ButtonStyle.Secondary),
    )
}

/** Measures the mix in steps: clicked, armed, played on the spot or on the join. */
function countMix(guildId: string, stage: string): void {
    recapMixArmedTotal.labels(stage).inc()
    void recordActivationEvent(guildId, 'recap_mix', stage).catch(() => {})
}

export async function handleRecapMixButton(
    interaction: ButtonInteraction,
    scope: 'week' | 'year' = 'week',
): Promise<void> {
    const guildId = interaction.guildId
    if (!guildId) return
    // Every click, before anything can fail: "played" alone cannot tell a
    // button nobody notices from one that is clicked and then fails.
    countMix(guildId, scope === 'year' ? 'clicked_year' : 'clicked')

    await interaction.deferUpdate()

    const t = await translatorForInteraction(interaction)
    const reply = (content: string) =>
        interaction.followUp({ content, flags: MessageFlags.Ephemeral })

    const member = interaction.member as GuildMember
    const voiceChannel = member.voice?.channel
    if (!voiceChannel) {
        // Sunday's recap finds almost nobody in a call: the click waits for
        // the member's next join instead of asking for a second click.
        const until = await armMix(guildId, interaction.user.id, {
            scope,
            channelId: interaction.channelId ?? null,
        })
        countMix(guildId, 'armed')
        await interaction.followUp({
            content: t('music.recap.mixArmed', {
                until: `<t:${Math.floor(until / 1000)}:f>`,
            }),
            components: [cancelRow(t)],
            flags: MessageFlags.Ephemeral,
        })
        return
    }

    const client = interaction.client as unknown as CustomClient
    const outcome = await startMix(client, interaction, voiceChannel, scope)
    if (outcome === 'no_tracks') {
        await reply(t('music.recap.mixNoTracks'))
        return
    }
    if (outcome === 'failed') {
        await reply(t('music.recap.mixFailed'))
        return
    }

    // Played by hand: an earlier arm would start it again on the next join.
    void cancelArmedMix(guildId, interaction.user.id).catch(() => false)
    recapMixPlayedTotal.inc()
    countMix(guildId, 'played')
    await reply(t('music.recap.mixQueued', { count: outcome.queued }))
}

/** "Cancel" on the armed-mix note: the join plays nothing. */
export async function handleRecapMixCancelButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const guildId = interaction.guildId
    if (!guildId) return
    const t = await translatorForInteraction(interaction)
    const cancelled = await cancelArmedMix(guildId, interaction.user.id)
    if (cancelled) countMix(guildId, 'cancelled')
    await interaction.update({
        content: t('music.recap.mixArmCancelled'),
        components: [],
    })
}

function botIsIdle(client: CustomClient, guildId: string, botInVoice: boolean) {
    if (botInVoice) return false
    const { queue } = resolveGuildQueue(client, guildId)
    return !queue || queue.deleted || (!queue.currentTrack && queue.isEmpty())
}

// Guilds where an armed mix is starting: two armed members joining in the
// same tick would both see an idle bot and start two mixes in one queue.
const startingGuilds = new Set<string>()

type JoinState = Pick<VoiceState, 'channelId' | 'id'> & {
    guild: VoiceState['guild']
    channel: VoiceState['channel']
    member: VoiceState['member']
}

/**
 * Starts a member's armed mix when they go from no channel to a channel of
 * that guild. Only into silence: while Lucky plays there, or a refused /play
 * waits for the same join, the mix stays armed for a later join.
 */
export async function handleArmedMixVoiceJoin(
    client: CustomClient,
    oldState: Pick<VoiceState, 'channelId'>,
    newState: JoinState,
): Promise<boolean> {
    if (oldState.channelId || !newState.channelId) return false
    const user = newState.member?.user
    if (!user || user.bot) return false
    const guildId = newState.guild.id
    if (!(await hasArmedMix(guildId, newState.id))) return false
    const botInVoice = Boolean(newState.guild.members.me?.voice?.channelId)
    if (!botIsIdle(client, guildId, botInVoice)) return false
    if (hasPendingPlayInGuild(guildId)) return false
    const voiceChannel = newState.channel
    if (!voiceChannel) return false

    if (startingGuilds.has(guildId)) return false
    startingGuilds.add(guildId)
    try {
        return await startArmedMix(client, newState, voiceChannel)
    } finally {
        startingGuilds.delete(guildId)
    }
}

async function startArmedMix(
    client: CustomClient,
    newState: JoinState,
    voiceChannel: VoiceBasedChannel,
): Promise<boolean> {
    const guildId = newState.guild.id
    const user = newState.member?.user as MixStarter['user']
    const mix = await takeArmedMix(guildId, newState.id)
    if (!mix) return false

    const stored = mix.channelId
        ? newState.guild.channels.cache.get(mix.channelId)
        : null
    const channel =
        stored && stored.isTextBased() ? stored : (voiceChannel as never)
    infoLog({
        message: 'armed mix: member joined voice, starting',
        data: { guildId, scope: mix.scope },
    })
    const outcome = await startMix(
        client,
        { guildId, channel, user } as MixStarter,
        voiceChannel,
        mix.scope,
    ).catch((error: unknown) => {
        errorLog({ message: 'armed mix: failed', error, data: { guildId } })
        return 'failed' as const
    })
    if (typeof outcome === 'object') {
        recapMixPlayedTotal.inc()
        countMix(guildId, 'armed_played')
        return true
    }
    // A search or connection hiccup must not spend the member's click: the
    // mix goes back, with what is left of its 48 h, for the next join.
    await armMix(guildId, newState.id, mix).catch(() => 0)
    countMix(guildId, `armed_${outcome}`)
    return false
}

export function setupArmedMixOnVoiceJoin(client: Client): void {
    client.on('voiceStateUpdate', (oldState, newState) => {
        void handleArmedMixVoiceJoin(
            client as unknown as CustomClient,
            oldState,
            newState,
        ).catch((error: unknown) =>
            errorLog({ message: 'armed mix: join handler failed', error }),
        )
    })
}

/**
 * This week's top tracks; a quiet week (an old recap clicked later) falls back to what the guild played over the last four weeks.
 */
async function weekTopTracks(
    guildId: string,
): Promise<RecapPayload['topTracks']> {
    const boundary = latestRecapBoundary(new Date())
    const { from, to } = recapWindow(boundary)
    const recap = await getWeeklyRecap(guildId, from, to, recapIdentity)
    if (recap.topTracks.length > 0) return recap.topTracks
    const month = monthWindow(boundary)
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
