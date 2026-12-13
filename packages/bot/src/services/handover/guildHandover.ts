import type { GuildQueue } from 'discord-player'
import { redisClient } from '@lucky/shared/services'
import { errorLog, infoLog, warnLog } from '@lucky/shared/utils'
import { getStoredClient } from '../../bot/clientStore'
import type { CustomClient } from '../../types'
import { musicSessionSnapshotService } from '../musicRecommendation/sessionSnapshots'
import { musicWatchdogService } from '../musicManagement/watchdog'
import { disarmEndLeaveNotice } from '../musicManagement/leaveNotice'
import { isHeldForRestart } from '../musicManagement/restartDrain'
import {
    isOwnerAdminGuild,
    refreshOwnerAdminGuilds,
} from '../musicManagement/ownerAdminGuilds'
import { restoreGuildSession } from '../musicManagement/sessionStartupRestore'
import { isRefillPending } from '../musicRecommendation/autoplay/refillInFlight'
import { isStandby } from './handoverState'
import { isStandbyPresent } from './standbyPresence'
import {
    GUILD_HANDOVER_CHANNEL,
    clearGuildHandoverInFlight,
    clearGuildPausedForHandover,
    isGuildHandedOut,
    isGuildHandoverInFlight,
    isGuildMigrationActive,
    markGuildHandedOut,
    markGuildHandoverInFlight,
    markGuildPausedForHandover,
    setGuildMigrationActive,
    unmarkGuildHandedOut,
} from './guildHandoverState'

/**
 * Old bot side of the per-guild deploy handover (2026-12-06).
 *
 * With a standby ready (standbyPresence.ts), the deploy asks this bot
 * (SIGWINCH, see index.ts) to move each guild to the standby at its own next
 * track boundary instead of one cut for all. A queue that is not playing
 * (nothing queued, paused by a listener, nobody in the call) moves at once;
 * a playing one is paused the moment its next track starts, before anything
 * else reacts to that start. Moving a guild means: save its snapshot, mark it
 * handed over (this process then leaves it alone), delete the queue without
 * a leave notice, wait for the bot to leave the call, and publish the guild
 * id for the standby, which rejoins and restores it.
 *
 * The deploy waits for lucky_bot_guild_handover_pending to read 0, then
 * stops this bot and wakes the standby as before. A guild counts as pending
 * until its id is published (or it is taken back).
 *
 * Failures keep the music on this bot:
 * - the old session is still in the call after VOICE_LEAVE_WAIT_MS: the
 *   guild is taken back (restored here) and tried again at the track after;
 * - every publish attempt reaches nobody (the standby is gone): the guild is
 *   taken back, the migration ends and the deploy stops this bot as before.
 */
export const IDLE_SWEEP_MS = 3_000
export const VOICE_LEAVE_WAIT_MS = 2_000
const VOICE_LEAVE_POLL_MS = 100
export const PUBLISH_ATTEMPTS = 3
const PUBLISH_RETRY_MS = 500

type HandoverQueue = GuildQueue

let sweepTimer: ReturnType<typeof setInterval> | null = null
// Seen with nothing queued on the previous sweep: a /play may be between
// creating its queue and adding the first track, so wait one more sweep.
const seenEmpty = new Set<string>()
// Taken back after the old session did not leave the call in time: its
// restore starts a track, which must not be handed over right away again.
const skipNextStart = new Set<string>()

function storedQueues(): HandoverQueue[] {
    const cache = getStoredClient()?.player?.nodes?.cache
    return Array.from(cache?.values() ?? []) as HandoverQueue[]
}

function busy(guildId: string): boolean {
    return isGuildHandedOut(guildId) || isGuildHandoverInFlight(guildId)
}

/**
 * Enters the per-guild migration when a standby announced itself. Returns
 * false when it did not (no standby, no client, this process is a standby).
 */
/** Refreshes the owner-admin answers for the playing servers. Never throws. */
async function refreshQueueGuilds(): Promise<void> {
    try {
        await refreshOwnerAdminGuilds(
            storedQueues().map((queue) => queue.guild),
        )
    } catch {
        // A server we cannot read now is treated as external until next time.
    }
}

export async function startGuildMigration(): Promise<boolean> {
    if (isGuildMigrationActive()) return true
    if (isStandby()) return false
    if (!getStoredClient()?.player) return false
    if (!(await isStandbyPresent())) return false
    // A second signal can land during the await above.
    if (isGuildMigrationActive()) return true
    // The owner's admin servers move at once, so know them before the
    // first sweep.
    await refreshQueueGuilds()
    if (isGuildMigrationActive()) return true
    setGuildMigrationActive(true)
    infoLog({
        message:
            'Guild handover: standby present, moving each guild at its next track',
        data: { queues: storedQueues().length },
    })
    sweepIdleQueues()
    sweepTimer = setInterval(() => {
        // Picks up servers that started playing during the migration; the
        // next sweep sees the answer.
        void refreshQueueGuilds()
        sweepIdleQueues()
    }, IDLE_SWEEP_MS)
    sweepTimer.unref?.()
    return true
}

function stopMigration(): void {
    setGuildMigrationActive(false)
    if (sweepTimer) clearInterval(sweepTimer)
    sweepTimer = null
    seenEmpty.clear()
    skipNextStart.clear()
}

function hasHuman(queue: HandoverQueue): boolean {
    const members = queue.channel?.members
    if (!members) return false
    return members.some((member) => !member.user.bot)
}

/** Hands over every queue that is not playing a track right now. */
export function sweepIdleQueues(): void {
    if (!isGuildMigrationActive()) return
    for (const queue of storedQueues()) {
        const guildId = queue.guild.id
        if (busy(guildId)) continue
        const empty = !queue.currentTrack && queue.tracks.size === 0
        if (empty) {
            // Between autoplay tracks: the refill is still searching. Moving
            // it now saves an empty snapshot and the standby restores
            // nothing, ending the session (NININI, 8/12). Its next track
            // start hands it over with something to play.
            if (isRefillPending(guildId)) {
                seenEmpty.delete(guildId)
                continue
            }
            if (!seenEmpty.has(guildId)) {
                seenEmpty.add(guildId)
                continue
            }
        } else {
            seenEmpty.delete(guildId)
            // Held at a track start by an earlier restart request: already
            // at a boundary. A listener's pause or an empty call: nothing
            // to cut.
            const idle =
                isHeldForRestart(guildId) ||
                // The owner's admin servers never hold a deploy: the
                // snapshot resumes the track at its position.
                isOwnerAdminGuild(queue.guild) ||
                queue.node.isPaused() ||
                !hasHuman(queue)
            if (!idle) continue
        }
        void handOverGuild(queue, false)
    }
}

/**
 * playerStart: pauses the queue at the start of its new track and hands it
 * over. Called first thing, so a session that started during the migration
 * moves before anyone hears its first song here. Returns whether it did
 * (the caller then skips everything else for this start).
 */
export function handOverAtTrackStart(queue: HandoverQueue): boolean {
    const guildId = queue.guild.id
    if (!isGuildMigrationActive()) return false
    if (busy(guildId)) return false
    if (skipNextStart.delete(guildId)) return false
    markGuildPausedForHandover(guildId)
    queue.node.pause()
    void handOverGuild(queue, true)
    return true
}

/** Whether the old session left the call within VOICE_LEAVE_WAIT_MS. */
async function waitForVoiceLeave(queue: HandoverQueue): Promise<boolean> {
    const deadline = Date.now() + VOICE_LEAVE_WAIT_MS
    while (queue.guild.members?.me?.voice?.channelId) {
        if (Date.now() >= deadline) return false
        await new Promise((resolve) => setTimeout(resolve, VOICE_LEAVE_POLL_MS))
    }
    return true
}

async function publishOnce(guildId: string): Promise<number> {
    const redis = redisClient.getClient()
    if (!redis || !redisClient.isHealthy()) return 0
    try {
        return await redis.publish(GUILD_HANDOVER_CHANNEL, guildId)
    } catch (error) {
        warnLog({ message: 'Guild handover: publish failed', error })
        return 0
    }
}

/** Publishes the guild, retrying a Redis blip. Returns the receivers. */
async function publishGuild(guildId: string): Promise<number> {
    for (let attempt = 1; attempt <= PUBLISH_ATTEMPTS; attempt++) {
        const receivers = await publishOnce(guildId)
        if (receivers > 0) return receivers
        if (attempt < PUBLISH_ATTEMPTS) {
            await new Promise((resolve) =>
                setTimeout(resolve, PUBLISH_RETRY_MS),
            )
        }
    }
    return 0
}

async function takeBack(guildId: string): Promise<void> {
    unmarkGuildHandedOut(guildId)
    const client = getStoredClient() as CustomClient | null
    if (!client) return
    try {
        await restoreGuildSession(client, guildId)
    } catch (error) {
        errorLog({
            message: 'Guild handover: could not take a guild back',
            error,
            data: { guildId },
        })
    }
}

/**
 * Moves one guild to the standby. `pausedByUs`: the queue was paused for
 * this handover, so a failed save resumes it. Returns whether the standby
 * got the guild.
 */
export async function handOverGuild(
    queue: HandoverQueue,
    pausedByUs: boolean,
): Promise<boolean> {
    const guildId = queue.guild.id
    if (busy(guildId)) return false
    markGuildHandoverInFlight(guildId)
    seenEmpty.delete(guildId)
    try {
        const hadContent = Boolean(queue.currentTrack) || queue.tracks.size > 0
        const snapshot = await musicSessionSnapshotService.saveSnapshot(queue)
        clearGuildPausedForHandover(guildId)
        if (queue.deleted) {
            // Stopped or left while saving: that ended the session here.
            if (snapshot)
                await musicSessionSnapshotService.deleteSnapshot(guildId)
            return false
        }
        if (hadContent && !snapshot) {
            // Nothing saved for the standby to restore: keep the session
            // here. The next track start tries again.
            warnLog({
                message:
                    'Guild handover: snapshot save failed, keeping the guild',
                data: { guildId },
            })
            if (pausedByUs) queue.node.resume()
            return false
        }
        // Before the delete: the voice teardown it causes must not save,
        // delete the snapshot or recover this guild here.
        markGuildHandedOut(guildId)
        musicWatchdogService.clear(guildId)
        disarmEndLeaveNotice(guildId)
        try {
            queue.delete()
        } catch (error) {
            warnLog({
                message: 'Guild handover: queue delete failed',
                error,
                data: { guildId },
            })
        }
        if (!(await waitForVoiceLeave(queue))) {
            // The standby joining now would share the call with a session
            // that is still leaving, and its player could drop the fresh
            // queue when that leave lands. Keep the guild here instead.
            warnLog({
                message:
                    'Guild handover: still in the call after the wait; keeping the guild and trying again at the next track',
                data: { guildId },
            })
            skipNextStart.add(guildId)
            await takeBack(guildId)
            return false
        }
        const receivers = await publishGuild(guildId)
        if (receivers > 0) {
            infoLog({
                message: 'Guild handover: guild handed to the standby',
                data: { guildId },
            })
            return true
        }
        warnLog({
            message:
                'Guild handover: no standby took the guild; taking it back and leaving the migration',
            data: { guildId },
        })
        stopMigration()
        await takeBack(guildId)
        return false
    } catch (error) {
        clearGuildPausedForHandover(guildId)
        errorLog({
            message: 'Guild handover: failed',
            error,
            data: { guildId },
        })
        return false
    } finally {
        clearGuildHandoverInFlight(guildId)
    }
}

/** Test seam. */
export function resetGuildHandoverForTests(): void {
    stopMigration()
}
