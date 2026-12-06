import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import { infoLog, warnLog } from '@lucky/shared/utils'
import { prewarmTrackStream } from '../../handlers/player/nextTrackPrewarm'
import {
    musicSessionSnapshotService,
    type SnapshotTrack,
} from '../musicRecommendation/sessionSnapshots'
import { planCurrentTrack } from '../musicRecommendation/currentTrackPlan'

/**
 * Starts the yt-dlp of each saved session's current track at boot, before
 * the Discord login (deploy pause, 2026-12-06).
 *
 * On a deploy the old bot holds every session at the start of a track and
 * saves it; the new bot then spent about 2.6 s on that track's yt-dlp after
 * rejoining the call (2.101.0). Started here, the stream is ready by the time
 * the startup restore asks the bridge for it, a few seconds later. An unused
 * stream (the session is not restored) expires on its own: the prewarm entry
 * after PREWARM_MAX_AGE_MS, the yt-dlp child after its unread grace.
 *
 * Capped, because every yt-dlp competes with the boot for the bot's 2 CPUs.
 */
export const STARTUP_PREWARM_MAX_SESSIONS = 3
// Snapshots expire after 30 min, so a deploy sees a handful; these bound
// the read if that ever stops being true.
export const STARTUP_PREWARM_MAX_READS = 50
const STARTUP_PREWARM_READ_BATCH = 5
// Matches the startup restore: an older snapshot is not restored.
const STARTUP_PREWARM_MAX_AGE_MS = 30 * 60 * 1_000

export async function prewarmSnapshotStreams(
    now = Date.now(),
): Promise<number> {
    if (!ENVIRONMENT_CONFIG.MUSIC.SESSION_RESTORE_ENABLED) return 0
    let started = 0
    try {
        const guildIds = await musicSessionSnapshotService.listGuildIds()
        const candidates: Array<{
            guildId: string
            savedAt: number
            track: SnapshotTrack
        }> = []
        // Read in small parallel batches: the boot window is a few seconds,
        // and the read is bounded so a large snapshot table cannot flood
        // the database at boot.
        const snapshots = []
        const toRead = guildIds.slice(0, STARTUP_PREWARM_MAX_READS)
        for (let i = 0; i < toRead.length; i += STARTUP_PREWARM_READ_BATCH) {
            snapshots.push(
                ...(await Promise.all(
                    toRead
                        .slice(i, i + STARTUP_PREWARM_READ_BATCH)
                        .map((guildId) =>
                            musicSessionSnapshotService.getSnapshot(guildId),
                        ),
                )),
            )
        }
        for (const snapshot of snapshots) {
            const track = snapshot?.currentTrack
            if (!snapshot || !track || track.paused) continue
            if (now - snapshot.savedAt > STARTUP_PREWARM_MAX_AGE_MS) continue
            // Same rule the restore applies: a track that is almost over,
            // or would already have ended, does not come back.
            if (!planCurrentTrack(track, snapshot.savedAt, now).restore)
                continue
            candidates.push({
                guildId: snapshot.guildId,
                savedAt: snapshot.savedAt,
                track,
            })
        }
        // The most recent saves first: those are the sessions a deploy held.
        candidates.sort((a, b) => b.savedAt - a.savedAt)
        for (const { guildId, track } of candidates) {
            if (started >= STARTUP_PREWARM_MAX_SESSIONS) break
            if (await prewarmTrackStream(guildId, track)) started++
        }
    } catch (error) {
        warnLog({
            message: 'Startup prewarm: could not read the saved sessions',
            error,
        })
    }
    if (started > 0) {
        infoLog({
            message: `Startup prewarm: started ${started} saved track stream(s)`,
        })
    }
    return started
}

/**
 * The same prewarm for one guild the old bot just handed over (per-guild
 * deploy handover): its snapshot was saved at the start of a track a moment
 * ago, so the stream starts while the standby rejoins the call.
 */
export async function prewarmGuildSnapshotStream(
    guildId: string,
    now = Date.now(),
): Promise<boolean> {
    if (!ENVIRONMENT_CONFIG.MUSIC.SESSION_RESTORE_ENABLED) return false
    try {
        const snapshot = await musicSessionSnapshotService.getSnapshot(guildId)
        const track = snapshot?.currentTrack
        if (!snapshot || !track || track.paused) return false
        if (now - snapshot.savedAt > STARTUP_PREWARM_MAX_AGE_MS) return false
        if (!planCurrentTrack(track, snapshot.savedAt, now).restore)
            return false
        return await prewarmTrackStream(guildId, track)
    } catch (error) {
        warnLog({
            message: 'Handover prewarm: could not read the saved session',
            error,
            data: { guildId },
        })
        return false
    }
}
