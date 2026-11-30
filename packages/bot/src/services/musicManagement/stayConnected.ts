import { guildSettingsService } from '@lucky/shared/services'
import type { CustomClient } from '../../types'
import { resolveGuildQueue } from './queueResolver'
import { applyLeaveOptionsToQueue } from './queueLeaveOptions'
import { clearIdleTimer, leaveIfIdle } from './idleDisconnect'

/**
 * Whether a queue has something to play. A queue kept alive by 24/7 after
 * playback ended still exists, so look at what it holds, not just whether it
 * is there.
 */
function isPlaying(
    queue:
        | {
              deleted?: boolean
              currentTrack?: unknown
              tracks?: { size?: number }
          }
        | null
        | undefined,
): boolean {
    if (!queue || queue.deleted) return false
    return Boolean(queue.currentTrack) || (queue.tracks?.size ?? 0) > 0
}

export type StayConnectedOutcome =
    { saved: false } | { saved: true; liveQueue: boolean; playing: boolean }

/**
 * Turns 24/7 mode on or off for a guild: saves the setting and applies it to
 * the queue that is playing right now, so the change does not wait for the
 * next queue. Shared by /247 and the dashboard, so both behave the same.
 */
export async function setStayConnected(
    client: CustomClient,
    guildId: string,
    enabled: boolean,
): Promise<StayConnectedOutcome> {
    const saved = await guildSettingsService.updateGuildSettings(guildId, {
        stayConnected: enabled,
    })
    if (!saved) return { saved: false }

    // A running queue reads these options live, so it follows the toggle
    // without a restart.
    const { queue } = resolveGuildQueue(client, guildId)
    if (queue && !queue.deleted) {
        applyLeaveOptionsToQueue(queue, enabled)
        // Turning 24/7 off: a queue that already ran dry (or sits in an empty
        // channel) will never see another end/empty event, so leave now
        // instead of staying connected forever.
        if (!enabled) leaveIfIdle(queue)
    }
    if (enabled) clearIdleTimer(guildId)
    return { saved: true, liveQueue: Boolean(queue), playing: isPlaying(queue) }
}
