import type { GuildQueue, Track } from 'discord-player'

/**
 * The /play reply goes out as soon as the search ends, a moment before the
 * song enters the queue, so a quick press waits this long and looks again.
 */
const QUEUE_ADD_WAIT_MS = 1500

function findQueued(queue: GuildQueue, trackId: string): Track | undefined {
    return queue.tracks.toArray().find((track) => track.id === trackId)
}

/**
 * Moves a queued song to the front and skips what is playing. Returns the
 * song (also when it is the one playing), or null when it already played or left the queue.
 */
export async function playQueuedNow(
    queue: GuildQueue,
    trackId: string,
): Promise<Track | null> {
    // Its turn came, or someone pressed first: nothing to skip.
    if (queue.currentTrack?.id === trackId) return queue.currentTrack
    let track = findQueued(queue, trackId)
    if (!track) {
        await new Promise((resolve) => setTimeout(resolve, QUEUE_ADD_WAIT_MS))
        track = findQueued(queue, trackId)
    }
    if (!track) return null
    // Already next: left in place, so its preloaded stream is still used.
    if (queue.tracks.at(0) !== track) {
        queue.node.remove(track)
        queue.insertTrack(track, 0)
    }
    queue.node.skip()
    return track
}
