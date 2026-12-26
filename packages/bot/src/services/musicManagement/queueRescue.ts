import { discardReplacement } from '../../handlers/player/replacementHealth'
import { invalidatePrewarm } from '../../handlers/player/prewarmIdentity'
import { QueryType, type Track, type GuildQueue } from 'discord-player'
import { errorLog, debugLog } from '@lucky/shared/utils'
import { replenishQueue } from '../../services/musicRecommendation/autoplay/replenisher'
import { getAllHistoryTracks } from '../../utils/music/historyTracks'

const HISTORY_SEED_LIMIT = 3
const QUEUE_RESCUE_PROBE_TIMEOUT_MS = Number.parseInt(
    process.env.QUEUE_RESCUE_PROBE_TIMEOUT_MS ?? '5000',
    10,
)
const QUEUE_RESCUE_REFILL_THRESHOLD = Number.parseInt(
    process.env.QUEUE_RESCUE_REFILL_THRESHOLD ?? '3',
    10,
)

export type QueueRescueResult = {
    removedTracks: number
    keptTracks: number
    addedTracks: number
}

export type RescueQueueOptions = {
    probeResolvable?: boolean
    probeTimeoutMs?: number
    refillThreshold?: number
}

function isPlayableTrack(track: Track): boolean {
    return Boolean(track.url) && Boolean(track.title) && Boolean(track.author)
}

async function probeTrackResolvable(
    queue: GuildQueue,
    track: Track,
    timeoutMs: number,
): Promise<boolean | null> {
    const query = track.url || `${track.title} ${track.author}`.trim()
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    try {
        const result = await Promise.race([
            queue.player.search(query, { searchEngine: QueryType.AUTO }),
            new Promise<null>(
                (resolve) =>
                    (timeoutId = setTimeout(() => resolve(null), timeoutMs)),
            ),
        ])
        // A timeout is inconclusive, not evidence that the Track is gone.
        return result === null ? null : result.tracks.length > 0
    } catch (error) {
        // The timeout race resolves to `null` above rather than throwing, so
        // reaching here means the probe itself errored (network blip,
        // extractor crash), not a confirmed "track is gone." Debug, not
        // warn/error: one probe failing is expected occasionally and the
        // rescue flow already errorLogs if it fails overall (#2134).
        debugLog({
            message: 'Track resolvability probe failed',
            data: { query, error: String(error) },
        })
        return null
    } finally {
        if (timeoutId) {
            clearTimeout(timeoutId)
        }
    }
}

export async function rescueQueue(
    queue: GuildQueue,
    opts: RescueQueueOptions = {},
): Promise<QueueRescueResult> {
    const {
        probeResolvable = false,
        probeTimeoutMs = QUEUE_RESCUE_PROBE_TIMEOUT_MS,
        refillThreshold = QUEUE_RESCUE_REFILL_THRESHOLD,
    } = opts

    try {
        const tracks = queue.tracks.toArray()
        const keptTracks: Track[] = []
        let removedTracks = 0

        for (const track of tracks) {
            if (!isPlayableTrack(track)) {
                removedTracks++
                continue
            }
            if (probeResolvable) {
                const resolvable = await probeTrackResolvable(
                    queue,
                    track,
                    probeTimeoutMs,
                )
                if (resolvable === false) {
                    removedTracks++
                    continue
                }
            }
            keptTracks.push(track)
        }

        // tracks.clear(), not queue.clear(): that also wipes the history
        // and leaves the Back button with nothing to go back to.
        invalidatePrewarm(queue)
        // clear emits no removal events. A cached Track can survive in another slot.
        const retained = new Set(keptTracks)
        for (const track of queue.tracks.toArray()) {
            if (!retained.has(track)) discardReplacement(queue, track)
        }
        queue.tracks.clear()
        for (const track of keptTracks) {
            queue.addTrack(track)
        }

        const beforeReplenish = queue.tracks.size
        if (queue.currentTrack && queue.tracks.size < refillThreshold) {
            await replenishQueue(queue)
        }
        const addedTracks = Math.max(0, queue.tracks.size - beforeReplenish)

        return {
            removedTracks,
            keptTracks: keptTracks.length,
            addedTracks,
        }
    } catch (error) {
        errorLog({ message: 'Error rescuing queue:', error })
        return {
            removedTracks: 0,
            keptTracks: queue.tracks.size,
            addedTracks: 0,
        }
    }
}

export function getHistoryTracks(queue: GuildQueue): Track[] {
    return getAllHistoryTracks(queue).slice(0, HISTORY_SEED_LIMIT)
}

export { buildVcContributionWeights } from '../../services/musicRecommendation/autoplay/vcWeights'
