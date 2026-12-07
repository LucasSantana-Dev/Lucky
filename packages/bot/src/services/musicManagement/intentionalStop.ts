import { musicWatchdogService } from './watchdog'
import { musicSessionSnapshotService } from '../musicRecommendation/sessionSnapshots'
import { clearSessionMoodCache } from '../musicRecommendation/autoplay/replenisher'
import { disarmEndLeaveNotice } from './leaveNotice'

/**
 * Everything a stop on purpose (/stop, the panel's Stop button, the web
 * player's Stop) must do before the queue is deleted, in one place so the
 * three paths cannot drift apart again.
 *
 * Without the intentional-stop flag, the queueDelete handler saves a fresh
 * snapshot, and without deleting the snapshot the watchdog's orphan scan
 * (every 60 s) finds it once the flag and the 30 s replenish suppression
 * expire: with someone still in the call, the bot rejoins and plays again.
 *
 * Call it right before marking the session end and deleting the queue.
 */
export async function prepareIntentionalStop(guildId: string): Promise<void> {
    // First: a restore in flight is aborted, and the queueDelete that follows
    // reads the flag and does not save a snapshot.
    musicWatchdogService.markIntentionalStop(guildId)
    // Never read this teardown as the queue-end leave.
    disarmEndLeaveNotice(guildId)
    await musicSessionSnapshotService.deleteSnapshot(guildId)
    clearSessionMoodCache(guildId)
}
