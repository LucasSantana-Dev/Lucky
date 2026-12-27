import { nextTrackTimers } from './nextTrackTimers'
import type { GuildQueue } from 'discord-player'
import { guildSettingsService } from '@lucky/shared/services'
import { markPausedOnEmpty } from './pausedOnEmpty'

/**
 * How long a queue stays connected after its track list is empty or the
 * voice channel empties.
 * discord-player defaults both cooldowns to 0, so a queue created without
 * these leaves the moment it runs dry, before an autoplay refill lands (#2932).
 */
export const QUEUE_LEAVE_OPTIONS = {
    leaveOnEmpty: true,
    leaveOnEmptyCooldown: 30_000,
    leaveOnEnd: true,
    leaveOnEndCooldown: 300_000,
} as const

/**
 * 24/7 mode (`/247`): Lucky stays in the voice channel when the queue ends or
 * the channel empties. discord-player keeps `pauseOnEmpty` on by default, so
 * an empty channel pauses playback instead of streaming to nobody.
 */
export const STAY_CONNECTED_LEAVE_OPTIONS = {
    leaveOnEmpty: false,
    leaveOnEmptyCooldown: 30_000,
    leaveOnEnd: false,
    leaveOnEndCooldown: 300_000,
} as const

export type QueueLeaveOptions =
    typeof QUEUE_LEAVE_OPTIONS | typeof STAY_CONNECTED_LEAVE_OPTIONS

export function leaveOptionsForStayConnected(
    stayConnected: boolean,
): QueueLeaveOptions {
    return stayConnected ? STAY_CONNECTED_LEAVE_OPTIONS : QUEUE_LEAVE_OPTIONS
}

/** Whether the guild turned on 24/7 mode. False when settings can't load. */
export async function isStayConnected(guildId: string): Promise<boolean> {
    try {
        const settings = await guildSettingsService.getGuildSettings(guildId)
        return settings?.stayConnected === true
    } catch {
        return false
    }
}

/** Leave options for a new queue in this guild, honouring 24/7 mode. */
export async function queueLeaveOptionsFor(
    guildId: string,
): Promise<QueueLeaveOptions> {
    return leaveOptionsForStayConnected(await isStayConnected(guildId))
}

/**
 * Applies 24/7 mode to a queue that is already running. discord-player reads
 * `queue.options.leaveOnEmpty` / `leaveOnEnd` each time the channel empties or
 * the queue ends, so updating them takes effect from the next such event. A
 * leave timer that is already counting down is not cancelled.
 */
export function applyLeaveOptionsToQueue(
    queue: GuildQueue,
    stayConnected: boolean,
): void {
    const options = leaveOptionsForStayConnected(stayConnected)
    queue.options.leaveOnEmpty = options.leaveOnEmpty
    queue.options.leaveOnEnd = options.leaveOnEnd
}

// The startup sweep checks twice. Both can finish before the first packet,
// when discord-voip still rejects pause(). Watch only that buffering state.
const pendingHolds = new WeakSet<object>()

function holdAfterBuffering(queue: GuildQueue): void {
    const player = queue.dispatcher?.audioPlayer
    const buffering = player?.state
    const channel = queue.channel
    if (!player || buffering?.status !== 'buffering' || !buffering.resource) {
        return
    }
    if (pendingHolds.has(buffering)) return
    pendingHolds.add(buffering)
    player.once('stateChange', () => {
        const started = player.state
        if (
            started.status !== 'playing' ||
            started.resource !== buffering.resource
        ) {
            return
        }
        // Let playerStart finish dispatching before changing the voice state.
        queueMicrotask(() => {
            if (
                queue.dispatcher?.audioPlayer !== player ||
                queue.channel !== channel
            ) {
                return
            }
            if (player.state !== started || queue.node.isPaused()) return
            pauseInEmptyChannel(queue)
        })
    })
}

/**
 * Holds a 24/7 queue in a voice channel with no listeners exactly the way
 * discord-player does when everyone leaves at runtime: paused, and marked as
 * paused-on-empty so the first person to join resumes it. Needed after a
 * restart, where the bot joins an already empty channel and nobody leaves,
 * so discord-player never pauses the restored track itself.
 *
 * A track that is already paused is taken over too, as discord-player does
 * when listeners leave: a snapshot written before the restart can hold an
 * empty-channel pause as a plain pause, and nobody joining would resume it.
 * Leaves the queue alone when someone is listening or nothing is loaded.
 * Returns whether it holds the queue.
 */
export function pauseInEmptyChannel(queue: GuildQueue): boolean {
    if (queue.deleted || !queue.options.pauseOnEmpty) return false
    if (
        queue.options.leaveOnEmpty !== false ||
        queue.options.leaveOnEnd !== false
    ) {
        return false
    }
    const channel = queue.channel
    const listeners = channel?.members?.filter((member) => !member.user?.bot)
    if (listeners?.size !== 0) return false
    if (!queue.node.isPlaying() && !queue.node.isPaused()) {
        holdAfterBuffering(queue)
        return false
    }
    if (!queue.node.isPaused() && !queue.node.setPaused(true)) return false
    markPausedOnEmpty(queue)
    // Taking over an already paused restore emits no playerPause event.
    // The event path can run too. Pausing an already held job is a no-op.
    for (const timers of nextTrackTimers) timers.pause(queue)
    return true
}
