/**
 * The flag discord-player's voice state handler sets when `pauseOnEmpty`
 * pauses a queue, and reads to resume it once someone joins again.
 */
const PAUSED_ON_EMPTY = '__pausedOnEmpty'

/** Whether the queue is paused because its voice channel emptied, not by a user. */
export function isPausedOnEmpty(queue: object): boolean {
    return Reflect.get(queue, PAUSED_ON_EMPTY) === true
}

/** Marks a pause as discord-player's own, so the next join resumes it. */
export function markPausedOnEmpty(queue: object): void {
    Reflect.set(queue, PAUSED_ON_EMPTY, true)
}
