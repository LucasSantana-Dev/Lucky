import type { GuildQueue, Track } from 'discord-player'
import { warnLog } from '@lucky/shared/utils'
import { recoverFromStreamExtractionError } from './streamRecovery'
import { isRecommendationAutoplay } from './autoplayOutcomeTracking'

/**
 * A stream that ends this soon after playerStart never really played. With
 * YouTube down the bridge streams from SoundCloud, and some of those streams
 * end about 100 ms after they start, with no playerError: discord-player
 * reports a normal finish and moves on. A requested song died like that and
 * the autoplay pick behind it played instead, so it looked like the autoplay
 * jumped the queue (Palácio do Loló, 2026-12-02 02:52 UTC).
 */
export const COLLAPSED_STREAM_MAX_MS = 1_500
// Shorter tracks (jingles, intros) can legitimately be over this fast.
const COLLAPSED_STREAM_MIN_DURATION_MS = 15_000

export function isCollapsedStream(
    track: Track | undefined,
    startTime: number | undefined,
    now = Date.now(),
): track is Track {
    if (!track || startTime === undefined) return false
    if (
        !track.durationMS ||
        track.durationMS < COLLAPSED_STREAM_MIN_DURATION_MS
    )
        return false
    return now - startTime < COLLAPSED_STREAM_MAX_MS
}

// Autoplay picks set aside so a recovered request plays first. Their skip is
// not a listener's rejection and records nothing.
const displacedPicks = new WeakSet<Track>()

export function takeDisplacedAutoplayPick(track: Track | undefined): boolean {
    return track !== undefined && displacedPicks.delete(track)
}

type RecoverDeps = {
    recover: (queue: GuildQueue, track: Track) => Promise<Track | null>
}

/**
 * Finds the collapsed request again on another source and plays it before
 * the autoplay pick that started in its place. That pick goes back right
 * after the request, so nothing the autoplay chose is lost. When no
 * replacement is found the channel hears about it from the recovery, instead
 * of the request silently disappearing.
 */
export async function recoverCollapsedRequest(
    queue: GuildQueue,
    track: Track,
    deps: RecoverDeps = { recover: recoverFromStreamExtractionError },
): Promise<void> {
    warnLog({
        message: 'Requested track ended right after it started, recovering',
        data: {
            guildId: queue.guild.id,
            title: track.title,
            url: track.url,
        },
    })
    let replacement: Track | null
    try {
        replacement = await deps.recover(queue, track)
    } catch (error) {
        warnLog({
            message: 'Recovery of a collapsed request failed',
            error,
            data: { guildId: queue.guild.id, title: track.title },
        })
        return
    }
    if (!replacement) return

    const current = queue.currentTrack
    if (!current || current === replacement) return
    if (!isRecommendationAutoplay(current)) return

    displacedPicks.add(current)
    queue.insertTrack(current, 1)
    queue.node.skip()
}
