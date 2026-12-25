import type { GuildQueue } from 'discord-player'

/**
 * What the session was asked to stick to with `/play dj`, `/play artist X`
 * or `/play genre X`. While it is set, autoplay refills only from it
 * (focusRefill.ts) instead of following the song that is playing.
 */
export type SessionFocus =
    | { kind: 'dj' }
    | { kind: 'artist'; name: string }
    | { kind: 'genre'; name: string }

// Keyed by the queue, so a stopped session takes its focus with it. A restart
// carries it in the session snapshot (sessionSnapshots.ts).
const focusByQueue = new WeakMap<GuildQueue, SessionFocus>()

export function getSessionFocus(queue: GuildQueue): SessionFocus | undefined {
    return focusByQueue.get(queue)
}

export function setSessionFocus(queue: GuildQueue, focus: SessionFocus): void {
    focusByQueue.set(queue, focus)
}

export function clearSessionFocus(queue: GuildQueue): void {
    focusByQueue.delete(queue)
}

/** Reads a focus back from a stored snapshot; null when absent or bad. */
export function parseSessionFocus(value: unknown): SessionFocus | null {
    if (typeof value !== 'object' || value === null) return null
    const { kind, name } = value as { kind?: unknown; name?: unknown }
    if (kind === 'dj') return { kind }
    if (kind !== 'artist' && kind !== 'genre') return null
    return typeof name === 'string' && name ? { kind, name } : null
}
