import { markSessionEnd } from '../../services/musicManagement/sessionEndReason'
import type { GuildQueue } from 'discord-player'
import { warnLog } from '@lucky/shared/utils'

/**
 * discord-player's StreamDispatcher.playStream stores the audio resource
 * before it waits for the voice connection to become ready. When that wait
 * times out it only emits a queue 'error' (an AbortError from
 * discord-voip's abortAfter) and returns: the resource is never played but
 * stays assigned. GuildQueue.isPlaying() reads that resource, so the queue
 * looks busy forever and every later /play only appends to the queue, with
 * the bot silent until the channel empties.
 *
 * Seen 2026-11-27 in Cactus Creatives: one AbortError at 13:34:13, then six
 * /play commands in four minutes that never started a track (LUCKY-50).
 */

// One rejoin per guild in this window. A second timeout inside it gives up
// and deletes the queue, so the next /play starts with a fresh connection.
export const VOICE_CONNECT_RETRY_WINDOW_MS = 60_000

const lastRetryAt = new Map<string, number>()

export function isVoiceConnectTimeout(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError'
}

type StuckDispatcher = {
    audioResource?: unknown
    isPlaying: () => boolean
    voiceConnection?: {
        state?: { status?: string }
        rejoin: () => boolean
    }
}

/**
 * Returns true when the error was a voice connect timeout that left the queue
 * stuck and this function took care of it.
 */
export function recoverFromVoiceConnectTimeout(
    queue: GuildQueue,
    now: number = Date.now(),
): boolean {
    const dispatcher = queue?.dispatcher as unknown as
        StuckDispatcher | null | undefined
    if (!dispatcher || dispatcher.isPlaying()) return false

    const guildId = queue.guild.id
    const track = queue.currentTrack
    const connectionStatus = dispatcher.voiceConnection?.state?.status
    // Unstick isPlaying() first, whatever happens next.
    dispatcher.audioResource = null

    const previous = lastRetryAt.get(guildId)
    const retriedRecently =
        previous !== undefined && now - previous < VOICE_CONNECT_RETRY_WINDOW_MS

    if (!track || retriedRecently || !dispatcher.voiceConnection) {
        lastRetryAt.delete(guildId)
        warnLog({
            message:
                'Voice connection never became ready, deleting the queue so the next /play starts fresh',
            data: {
                guildId,
                connectionStatus,
                hadTrack: Boolean(track),
                retriedRecently,
            },
        })
        markSessionEnd(guildId, 'voice_connect_failed')
        try {
            queue.delete()
        } catch {
            // Already deleted.
        }
        return true
    }

    lastRetryAt.set(guildId, now)
    warnLog({
        message: 'Voice connection never became ready, rejoining and retrying',
        data: { guildId, connectionStatus, title: track.title },
    })
    try {
        dispatcher.voiceConnection.rejoin()
    } catch {
        // play() below waits for the connection again and reports here if
        // it still is not ready.
    }
    void queue.node.play(track, { queue: false }).catch(() => {
        markSessionEnd(guildId, 'voice_connect_failed')
        try {
            queue.delete()
        } catch {
            // Already deleted.
        }
    })
    return true
}

export function resetVoiceConnectRetries(): void {
    lastRetryAt.clear()
}
