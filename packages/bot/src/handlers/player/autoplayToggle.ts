import { QueueRepeatMode, type GuildQueue } from 'discord-player'
import { isRecommendationAutoplay } from './autoplayOutcomeTracking'
import { resumeAutoplay } from './autoplayFailureStreak'
import { invalidatePrewarm } from './prewarmIdentity'
import { clearSessionFocus } from '../../services/musicRecommendation/autoplay/sessionFocus'
import { isReplenishSuppressed } from '../../services/musicManagement/replenishSuppressionStore'

/**
 * Whether autoplay may still add songs. A refill checks it again right before
 * it writes to the queue, so one that was searching when somebody turned
 * autoplay off adds nothing.
 */
export function autoplayWantsTracks(queue: GuildQueue): boolean {
    return (
        queue.repeatMode === QueueRepeatMode.AUTOPLAY &&
        !isReplenishSuppressed(queue.guild.id)
    )
}

/**
 * Turns autoplay off for this session and drops the picks it had queued.
 * Songs people asked for stay. It also ends a /play dj, artist or genre
 * session, so turning autoplay back on follows the music again.
 * Returns how many picks were removed.
 */
export function turnAutoplayOff(queue: GuildQueue): number {
    clearSessionFocus(queue)
    if (queue.repeatMode === QueueRepeatMode.AUTOPLAY) {
        queue.setRepeatMode(QueueRepeatMode.OFF)
    }
    const picks = queue.tracks.toArray().filter(isRecommendationAutoplay)
    if (picks.length === 0) return 0

    // The prewarmed next song may be one of the picks.
    invalidatePrewarm(queue)
    for (const pick of picks) queue.removeTrack(pick)
    return picks.length
}

export function turnAutoplayOn(queue: GuildQueue): void {
    queue.setRepeatMode(QueueRepeatMode.AUTOPLAY)
    resumeAutoplay(queue.guild.id)
}
