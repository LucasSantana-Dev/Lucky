import { discardQueuedReplacements } from '../player/replacementHealth'
import {
    beginRequest,
    bindTracks,
} from '../../services/musicManagement/playRequestEvidence'
import { clearStatusBeforeLeaving } from '../player/voiceChannelStatusService'
import {
    invalidatePrewarm,
    recheckPrewarmHead,
} from '../player/prewarmIdentity'
import { markSessionEnd } from '../../services/musicManagement/sessionEndReason'
import { QueueRepeatMode } from 'discord-player'
import type { CustomClient } from '../../types'
import {
    musicControlService,
    type MusicCommand,
    type MusicCommandResult,
} from '@lucky/shared/services'
import { buildQueueState, repeatModeToEnum } from './mappers'
import { resolveGuildQueue } from '../../services/musicManagement/queueResolver'
import { setReplenishSuppressed } from '../../services/musicManagement/replenishSuppressionStore'
import { resumeAutoplay } from '../player/autoplayFailureStreak'
import { searchTextWithFallbacks } from '../../utils/music/textSearchWithFallbacks'
import { AsmrBlockedError, isAsmrTrack } from '../../utils/music/asmrFilter'
import type { GuildQueue, Track } from 'discord-player'
import { dashboardVoiceChannel, startInVoiceChannel } from './voiceJoin'
import { prepareIntentionalStop } from '../../services/musicManagement/intentionalStop'
import { setChosenVolume } from '../player/transitionFade'
import { playRepeatQueuePrevious } from '../../utils/music/repeatQueuePrevious'

type Result = MusicCommandResult

function fail(id: string, guildId: string, error: string): Result {
    return { id, guildId, success: false, error, timestamp: Date.now() }
}

function ok(
    id: string,
    guildId: string,
    data?: Record<string, unknown>,
): Result {
    return { id, guildId, success: true, data, timestamp: Date.now() }
}

async function publishAndOk(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const state = await buildQueueState(client, cmd.guildId)
    await musicControlService.publishState(state)
    return ok(cmd.id, cmd.guildId)
}

// The dashboard searches with engine AUTO: see searchTextWithFallbacks for
// why plain text is retried on YouTube and SoundCloud.
function searchDashboardQuery(client: CustomClient, query: string) {
    return searchTextWithFallbacks(
        client,
        query,
        undefined,
        'Dashboard play fallback search failed',
    )
}

function getQueue(client: CustomClient, guildId: string) {
    return resolveGuildQueue(client, guildId).queue
}

export async function handleGetState(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const state = await buildQueueState(client, cmd.guildId)
    await musicControlService.publishState(state)
    return ok(cmd.id, cmd.guildId)
}

/**
 * "Play now" from the dashboard, the same move as `/play now:true` and
 * `/playskip`: the picked songs go to the top in order and the current one
 * is skipped. A paused player resumes, since the person asked to hear it.
 */
function jumpQueueAndSkip(queue: GuildQueue, tracks: Track[]): void {
    tracks.forEach((track, index) => queue.insertTrack(track, index))
    if (queue.node.isPaused()) queue.node.resume()
    queue.node.skip()
}

export async function handlePlay(
    client: CustomClient,
    cmd: MusicCommand<'play'>,
): Promise<Result> {
    const query = cmd.data?.query
    if (!query) return fail(cmd.id, cmd.guildId, 'No query provided')

    const guild = client.guilds.cache.get(cmd.guildId)
    if (!guild) return fail(cmd.id, cmd.guildId, 'Guild not found')

    const voiceChannelId = cmd.data?.voiceChannelId
    if (voiceChannelId && !guild.channels.cache.get(voiceChannelId)) {
        return fail(cmd.id, cmd.guildId, 'Voice channel not found')
    }

    beginRequest(cmd, cmd.guildId, 'web_play')
    const result = await searchDashboardQuery(client, query)
    if (!result?.tracks.length)
        return fail(cmd.id, cmd.guildId, 'No results found')

    // The queue drops ASMR as it is added, so add and count what stays (#3001).
    const tracks = (
        result.playlist ? result.tracks : result.tracks.slice(0, 1)
    ).filter((track) => !isAsmrTrack(track))
    if (!tracks.length)
        return fail(cmd.id, cmd.guildId, new AsmrBlockedError().message)

    bindTracks(cmd, tracks)
    const queue = getQueue(client, cmd.guildId)
    setReplenishSuppressed(cmd.guildId, 0)
    const playNow = cmd.data?.now === true
    if (queue?.channel) {
        if (playNow && queue.currentTrack) {
            jumpQueueAndSkip(queue, tracks)
        } else {
            for (const track of tracks) queue.addTrack(track)
            if (!queue.node.isPlaying() && !queue.node.isPaused())
                await queue.node.play()
        }
    } else {
        // Nothing playing (or a queue left without a voice connection after
        // a restart): join the requester's voice channel and start there.
        // This used to fail with "Start playing from Discord first".
        const channel = dashboardVoiceChannel(guild, voiceChannelId, cmd.userId)
        if (!channel)
            return fail(
                cmd.id,
                cmd.guildId,
                'Join a voice channel first, then press play.',
            )
        await startInVoiceChannel(client, guild, channel, cmd, tracks)
    }

    const state = await buildQueueState(client, cmd.guildId)
    await musicControlService.publishState(state)
    return ok(cmd.id, cmd.guildId, {
        tracksAdded: tracks.length,
        isPlaylist: !!result.playlist,
        title: result.playlist?.title ?? tracks[0].title,
    })
}

export async function handlePause(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const queue = getQueue(client, cmd.guildId)
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')
    queue.node.pause()
    return publishAndOk(client, cmd)
}

export async function handleResume(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const queue = getQueue(client, cmd.guildId)
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')
    queue.node.resume()
    return publishAndOk(client, cmd)
}

export async function handleSkip(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const queue = getQueue(client, cmd.guildId)
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')
    await queue.node.skip()
    return publishAndOk(client, cmd)
}

export async function handleStop(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const queue = getQueue(client, cmd.guildId)
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')
    // Same teardown as /stop: without it the watchdog finds the session's
    // snapshot and plays again 30 to 90 s later.
    await Promise.all([
        prepareIntentionalStop(cmd.guildId),
        clearStatusBeforeLeaving(queue),
    ])
    markSessionEnd(cmd.guildId, 'stop_web')
    invalidatePrewarm(queue)
    queue.node.stop()
    discardQueuedReplacements(queue)
    queue.clear()
    queue.delete()
    setReplenishSuppressed(cmd.guildId, 30_000)
    return publishAndOk(client, cmd)
}

export async function handleVolume(
    client: CustomClient,
    cmd: MusicCommand<'volume'>,
): Promise<Result> {
    const queue = getQueue(client, cmd.guildId)
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')
    const volume = cmd.data?.volume
    if (typeof volume !== 'number')
        return fail(cmd.id, cmd.guildId, 'Invalid volume')
    // Through the fade, or its next tick puts the old level back.
    setChosenVolume(queue, volume)
    return publishAndOk(client, cmd)
}

export async function handleShuffle(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const queue = getQueue(client, cmd.guildId)
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')
    queue.tracks.shuffle()
    recheckPrewarmHead(queue)
    return publishAndOk(client, cmd)
}

export async function handleRepeat(
    client: CustomClient,
    cmd: MusicCommand<'repeat'>,
): Promise<Result> {
    const queue = getQueue(client, cmd.guildId)
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')
    const mode = repeatModeToEnum(cmd.data?.mode ?? 'off')
    queue.setRepeatMode(mode)
    if (mode === QueueRepeatMode.AUTOPLAY) resumeAutoplay(cmd.guildId)
    return publishAndOk(client, cmd)
}

export async function handleSeek(
    client: CustomClient,
    cmd: MusicCommand<'seek'>,
): Promise<Result> {
    const queue = getQueue(client, cmd.guildId)
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')
    const position = cmd.data?.position
    if (typeof position !== 'number')
        return fail(cmd.id, cmd.guildId, 'Invalid position')
    await queue.node.seek(position)
    return publishAndOk(client, cmd)
}

export async function handlePrevious(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const queue = getQueue(client, cmd.guildId)
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')

    // Per #1239: when no previous track, restart current track from beginning.
    // A repeating queue never keeps a history: the song before is the last
    // one in the queue.
    if (queue.history.isEmpty()) {
        if (await playRepeatQueuePrevious(queue)) {
            return publishAndOk(client, cmd)
        }
        const currentTrack = queue.currentTrack
        if (currentTrack) {
            await queue.node.seek(0)
        }
    } else {
        await queue.history.previous(true)
    }

    return publishAndOk(client, cmd)
}
