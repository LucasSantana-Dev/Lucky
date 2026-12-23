import { endSession } from '../../services/musicManagement/sessionEndReason'
import type { GuildQueue } from 'discord-player'
import { errorLog, warnLog } from '@lucky/shared/utils'
import { botJoinBlock } from '../../utils/command/botJoinBlock'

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

// Up to VOICE_CONNECT_RETRY_DELAYS_MS.length rejoins per guild inside this
// window, each one later than the last. Only when all of them time out the
// queue is deleted, so the next /play starts with a fresh connection.
//
// Seen 2026-12-08 in the Lucky support server: the Discord voice server
// answered 521 for about a minute, the single immediate rejoin hit the same
// outage and the bot left the call 45 s after the first error.
export const VOICE_CONNECT_RETRY_WINDOW_MS = 180_000
export const VOICE_CONNECT_RETRY_DELAYS_MS = [0, 15_000, 45_000] as const

// The queue is kept so a new queue in the same guild (after /stop or a
// give up) starts with every attempt again.
type RetryState = { queue: GuildQueue; firstAt: number; attempts: number }

const retries = new Map<string, RetryState>()

function retryStateFor(
    queue: GuildQueue,
    guildId: string,
    now: number,
): RetryState {
    const previous = retries.get(guildId)
    const sameRun =
        previous !== undefined &&
        previous.queue === queue &&
        now - previous.firstAt < VOICE_CONNECT_RETRY_WINDOW_MS
    return sameRun ? previous : { queue, firstAt: now, attempts: 0 }
}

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

/** For the log: whether Discord had a reason to ignore the join. */
function joinBlockOf(queue: GuildQueue): string {
    if (!queue.channel) return 'no_channel'
    return botJoinBlock(queue.channel, queue.guild.members?.me) ?? 'none'
}

/**
 * For the log: whether Discord already shows the bot in the channel. If it
 * does, joining the same channel again may never bring the missing voice
 * server, and only a leave followed by a new join would.
 */
function isBotInChannel(queue: GuildQueue): boolean {
    const channelId = queue.guild.members?.me?.voice?.channelId
    return Boolean(channelId) && channelId === queue.channel?.id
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

    const state = retryStateFor(queue, guildId, now)
    const outOfRetries = state.attempts >= VOICE_CONNECT_RETRY_DELAYS_MS.length

    if (!track || outOfRetries || !dispatcher.voiceConnection) {
        retries.delete(guildId)
        const giveUp = {
            message:
                'Voice connection never became ready, deleting the queue so the next /play starts fresh',
            data: {
                guildId,
                connectionStatus,
                joinBlock: joinBlockOf(queue),
                botInChannel: isBotInChannel(queue),
                hadTrack: Boolean(track),
                attempts: state.attempts,
            },
        }
        if (track) {
            // The one event worth an alert: errorLog forwards its error to
            // Sentry, so no captureException here (LUCKY-50). A give up with
            // nothing to play is normal and only warns.
            errorLog({
                ...giveUp,
                error: new Error('Voice connection never became ready'),
            })
        } else {
            warnLog(giveUp)
        }
        try {
            endSession(queue, guildId, 'voice_connect_failed')
        } catch {
            // Already deleted.
        }
        return true
    }

    const delayMs = VOICE_CONNECT_RETRY_DELAYS_MS[state.attempts]
    state.attempts += 1
    retries.set(guildId, state)
    warnLog({
        message: 'Voice connection never became ready, rejoining and retrying',
        data: {
            guildId,
            connectionStatus,
            joinBlock: joinBlockOf(queue),
            botInChannel: isBotInChannel(queue),
            title: track.title,
            attempt: state.attempts,
            delayMs,
        },
    })

    const retry = (): void => {
        if ((queue as { deleted?: boolean }).deleted) return
        if (dispatcher.isPlaying()) return
        // The user moved on (/skip, /play, a new queue) during the wait.
        // Nothing current is the normal case: currentTrack reads the resource
        // dropped above, so comparing it alone cancelled every retry.
        const current = queue.currentTrack
        if (current && current !== track) return
        try {
            dispatcher.voiceConnection?.rejoin()
        } catch {
            // play() below waits for the connection again and reports here
            // if it still is not ready.
        }
        void queue.node.play(track, { queue: false }).catch(() => {
            try {
                endSession(queue, guildId, 'voice_connect_failed')
            } catch {
                // Already deleted.
            }
        })
    }

    if (delayMs === 0) {
        retry()
    } else {
        setTimeout(retry, delayMs).unref?.()
    }
    return true
}

export function resetVoiceConnectRetries(): void {
    retries.clear()
}
