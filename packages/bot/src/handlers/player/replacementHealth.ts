import type { GuildQueue, Track } from 'discord-player'
import { providerHealthService } from '../../services/musicManagement/search/providerHealth'

// The recovery watch measures a handoff. Only a matching playerStart can
// clear the provider's failure streak. Queue and Track identities are local.
const pending = new WeakMap<GuildQueue, WeakMap<Track, 'pending' | 'removed'>>()

export function expectReplacement(queue: GuildQueue, track: Track): void {
    let tracks = pending.get(queue)
    if (!tracks) {
        tracks = new WeakMap()
        pending.set(queue, tracks)
    }
    tracks.set(track, 'pending')
}

export function discardReplacement(queue: GuildQueue, track: Track): void {
    pending.get(queue)?.delete(track)
}

// discord-player 7.2 emits a single removal mid-skipTo/move. Reconcile
// after the synchronous edit, before a later request can reuse a cached Track.
export function noteReplacementRemoval(queue: GuildQueue, track: Track): void {
    const tracks = pending.get(queue)
    if (!tracks?.has(track)) return
    tracks.set(track, 'removed')
    queueMicrotask(() => {
        if (tracks.get(track) !== 'removed') return
        if (queue.tracks.toArray().includes(track)) tracks.set(track, 'pending')
        else tracks.delete(track)
    })
}

export function reconcileRemovedTracks(
    queue: GuildQueue,
    removed: Track[],
): void {
    const tracks = pending.get(queue)
    if (!tracks) return
    // skipTo reinserts its target before emitting this batch, which can
    // also name a surviving follower. skip() can consume the head next.
    const retained = queue.tracks.toArray()
    const head = retained[0]
    if (head && tracks.get(head) === 'removed') tracks.set(head, 'pending')
    const kept = new Set(retained)
    for (const track of removed) if (!kept.has(track)) tracks.delete(track)
}

// Destructive clears emit no removal events. Preserve in-flight starts
// outside the queue and leave temporary clears during shuffle alone.
export function discardQueuedReplacements(queue: GuildQueue): void {
    const tracks = pending.get(queue)
    if (!tracks) return
    for (const track of queue.tracks.toArray()) tracks.delete(track)
}

export function observeReplacementStart(
    queue: GuildQueue,
    track: Track,
    resumed: boolean,
): void {
    const expected = pending.get(queue)?.get(track) === 'pending'
    discardReplacement(queue, track)
    if (expected && !resumed) {
        providerHealthService.recordSuccess('youtube')
    }
}
