import { createHash } from 'node:crypto'
import type { GuildQueue } from 'discord-player'

// Session snapshots depend on these helpers, so keep their input structural.
type SessionEndSnapshot = {
    sessionSnapshotId: string
    currentTrack: {
        sessionTally?: { tracks: number; sessionEndKey?: string }
    } | null
}

export function validSessionEndKey(value: unknown): string | undefined {
    return typeof value === 'string' &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-[48][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
            value,
        )
        ? value.toLowerCase()
        : undefined
}

export function hadPlayback(snapshot: SessionEndSnapshot): boolean {
    // Legacy snapshots predate tallies. An explicit zero means only errors.
    const track = snapshot.currentTrack
    if (!track) return false
    const tracks = track.sessionTally?.tracks
    return tracks === undefined || (Number.isSafeInteger(tracks) && tracks > 0)
}

export function snapshotEndKey(
    snapshot: SessionEndSnapshot,
): string | undefined {
    if (!hadPlayback(snapshot)) return undefined
    const key = validSessionEndKey(
        snapshot.currentTrack?.sessionTally?.sessionEndKey,
    )
    const id = snapshot.sessionSnapshotId
    if (key && key !== id?.toLowerCase()) return key
    if (!id) return undefined

    // UUIDv8, namespaced SHA-256. Retry the same legacy snapshot with the
    // same key, without storing its public Discord identifier as the key.
    const bytes = createHash('sha256')
        .update('lucky:session-end:v1:')
        .update(id)
        .digest()
    bytes[6] = (bytes[6] & 0x0f) | 0x80
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    return [
        bytes.subarray(0, 4),
        bytes.subarray(4, 6),
        bytes.subarray(6, 8),
        bytes.subarray(8, 10),
        bytes.subarray(10, 16),
    ]
        .map((part) => part.toString('hex'))
        .join('-')
}

// An aborted search can unwind before prepareIntentionalStop finishes
// deleting the snapshot. Keep only the key until that queue is deleted.
const restoring = new WeakMap<GuildQueue, string>()

export function bindRestoringSession(
    queue: GuildQueue,
    key: string | undefined,
    signal?: AbortSignal,
): () => void {
    if (!key || restoring.has(queue)) return () => {}
    restoring.set(queue, key)
    return () => {
        if (!signal?.aborted) restoring.delete(queue)
    }
}

export function takeRestoringKey(queue: GuildQueue): string | undefined {
    const key = restoring.get(queue)
    restoring.delete(queue)
    return key
}
