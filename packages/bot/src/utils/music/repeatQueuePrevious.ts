import { QueueRepeatMode, type GuildQueue, type Track } from 'discord-player'

/**
 * The song that played before the current one while the queue repeats.
 *
 * With repeat set to the whole queue, discord-player moves every finished
 * track out of the history and onto the end of the queue, so the history
 * stays empty for the whole session and history.previous() has nothing to
 * go back to. The track that just finished is the last one in the queue.
 * Null in any other repeat mode, or when the queue holds nothing.
 */
export function repeatQueuePrevious(queue: GuildQueue): Track | null {
    if (queue.repeatMode !== QueueRepeatMode.QUEUE) return null
    const upcoming = queue.tracks.toArray()
    return upcoming[upcoming.length - 1] ?? null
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
    await queue.node.play(previous, { queue: false })
    if (current) queue.node.insert(current, 0)
    return true
}
