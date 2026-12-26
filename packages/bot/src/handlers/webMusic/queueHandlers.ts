import { discardQueuedReplacements } from '../player/replacementHealth'
import {
    beginRequest,
    bindTracks,
} from '../../services/musicManagement/playRequestEvidence'
import {
    invalidatePrewarm,
    recheckPrewarmHead,
} from '../player/prewarmIdentity'
import type { CustomClient } from '../../types'
import {
    musicControlService,
    type MusicCommand,
    type MusicCommandResult,
} from '@lucky/shared/services'
import { buildQueueState } from './mappers'
import { resolveGuildQueue } from '../../services/musicManagement/queueResolver'
import { AsmrBlockedError, isAsmrTrack } from '../../utils/music/asmrFilter'
import { dashboardVoiceChannel, startInVoiceChannel } from './voiceJoin'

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

export async function handleQueueMove(
    client: CustomClient,
    cmd: MusicCommand<'queue_move'>,
): Promise<Result> {
    const queue = resolveGuildQueue(client, cmd.guildId).queue
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')

    const from = cmd.data?.from
    const to = cmd.data?.to
    const tracksArray = queue.tracks.toArray()

    if (
        typeof from !== 'number' ||
        typeof to !== 'number' ||
        from < 0 ||
        from >= tracksArray.length ||
        to < 0 ||
        to >= tracksArray.length
    ) {
        return fail(cmd.id, cmd.guildId, 'Invalid track positions')
    }

    const [moved] = tracksArray.splice(from, 1)
    tracksArray.splice(to, 0, moved)
    invalidatePrewarm(queue)
    queue.tracks.clear()
    for (const track of tracksArray) queue.addTrack(track)

    const state = await buildQueueState(client, cmd.guildId)
    await musicControlService.publishState(state)
    return ok(cmd.id, cmd.guildId)
}

export async function handleQueueRemove(
    client: CustomClient,
    cmd: MusicCommand<'queue_remove'>,
): Promise<Result> {
    const queue = resolveGuildQueue(client, cmd.guildId).queue
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')

    const index = cmd.data?.index
    if (
        typeof index !== 'number' ||
        index < 0 ||
        index >= queue.tracks.toArray().length
    ) {
        return fail(cmd.id, cmd.guildId, 'Invalid track index')
    }

    queue.removeTrack(index)
    recheckPrewarmHead(queue)
    const state = await buildQueueState(client, cmd.guildId)
    await musicControlService.publishState(state)
    return ok(cmd.id, cmd.guildId)
}

export async function handleQueueClear(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const queue = resolveGuildQueue(client, cmd.guildId).queue
    if (!queue) return fail(cmd.id, cmd.guildId, 'No active queue')

    invalidatePrewarm(queue)
    discardQueuedReplacements(queue)
    queue.tracks.clear()
    const state = await buildQueueState(client, cmd.guildId)
    await musicControlService.publishState(state)
    return ok(cmd.id, cmd.guildId)
}

export async function handleImportPlaylist(
    client: CustomClient,
    cmd: MusicCommand<'import_playlist'>,
): Promise<Result> {
    const url = cmd.data?.url
    if (!url) return fail(cmd.id, cmd.guildId, 'No URL provided')

    const guild = client.guilds.cache.get(cmd.guildId)
    if (!guild) return fail(cmd.id, cmd.guildId, 'Guild not found')

    beginRequest(cmd, cmd.guildId, 'web_import')
    const result = await client.player.search(url, { requestedBy: undefined })
    if (!result?.tracks.length)
        return fail(cmd.id, cmd.guildId, 'No tracks found in playlist')

    // The queue drops ASMR as it is added, so add and count what stays (#3001).
    const tracks = result.tracks.filter((track) => !isAsmrTrack(track))
    if (!tracks.length)
        return fail(cmd.id, cmd.guildId, new AsmrBlockedError().message)

    bindTracks(cmd, tracks)
    const queue = resolveGuildQueue(client, cmd.guildId).queue
    if (queue?.channel) {
        for (const track of tracks) queue.addTrack(track)
        if (!queue.node.isPlaying() && !queue.node.isPaused())
            await queue.node.play()
    } else {
        // Nothing playing: join the person's voice channel, like dashboard
        // play does. This used to fail with "Start playing from Discord first".
        const channel = dashboardVoiceChannel(
            guild,
            cmd.data?.voiceChannelId,
            cmd.userId,
        )
        if (!channel)
            return fail(
                cmd.id,
                cmd.guildId,
                'Join a voice channel first, then import the playlist.',
            )
        await startInVoiceChannel(client, guild, channel, cmd, tracks)
    }

    const state = await buildQueueState(client, cmd.guildId)
    await musicControlService.publishState(state)

    return ok(cmd.id, cmd.guildId, {
        tracksAdded: tracks.length,
        playlistName: result.playlist?.title ?? 'Unknown Playlist',
        source: detectSource(url),
    })
}

function detectSource(url: string): string {
    if (url.includes('spotify')) return 'spotify'
    if (url.includes('youtube') || url.includes('youtu.be')) return 'youtube'
    return 'unknown'
}
