import { QueueRepeatMode, type GuildQueue, type Track } from 'discord-player'

// The last track each queue finished, recorded on playerFinish.
const lastFinished = new WeakMap<GuildQueue, Track>()

/**
 * Records the track a queue just finished. Call it synchronously from the
 * playerFinish handler: discord-player emits that event between pushing the
 * track to the history and, on a repeating queue, moving it to the queue's
 * tail.
 */
export function rememberFinishedTrack(queue: GuildQueue, track: Track): void {
    lastFinished.set(queue, track)
}

/**
 * The song that played before the current one while the queue repeats.
 *
 * With repeat set to the whole queue, discord-player moves every finished
 * track out of the history onto the end of the queue, so the history stays
 * empty for the whole session and history.previous() has nothing to go back
 * to. The track that just finished is then the last one in the queue.
 *
 * Only that recorded track counts: on the first pass nothing has finished
 * yet, and a shuffle or a reorder can move another track to the tail, which
 * would not be the song before. Null in any other repeat mode too.
 */
export function repeatQueuePrevious(queue: GuildQueue): Track | null {
    if (queue.repeatMode !== QueueRepeatMode.QUEUE) return null
    const finished = lastFinished.get(queue)
    if (!finished) return null
    const upcoming = queue.tracks.toArray()
    const tail = upcoming[upcoming.length - 1]
    return tail === finished ? tail : null
}

/**
 * Goes back one song in a repeating queue: plays the last track of the queue
 * and puts the current one at the head, the same moves history.previous()
 * makes. Returns false when there is nothing to go back to.
 */
export async function playRepeatQueuePrevious(
    queue: GuildQueue,
): Promise<boolean> {
    const previous = repeatQueuePrevious(queue)
    if (!previous) return false
    const current = queue.currentTrack
    queue.node.remove(previous)
    lastFinished.delete(queue)
    await queue.node.play(previous, { queue: false })
    if (current && !queue.tracks.toArray().includes(current)) {
        queue.node.insert(current, 0)
    }
    return true
}
