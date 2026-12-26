import type { GuildQueue, Track } from 'discord-player'
import { providerHealthService } from '../../services/musicManagement/search/providerHealth'

// The recovery watch measures a handoff. Only a matching playerStart can
// clear the provider's failure streak. Queue and Track identities are local.
const pending = new WeakMap<GuildQueue, WeakSet<Track>>()

export function expectReplacement(queue: GuildQueue, track: Track): void {
    let tracks = pending.get(queue)
    if (!tracks) {
        tracks = new WeakSet()
        pending.set(queue, tracks)
    }
    tracks.add(track)
}

export function discardReplacement(queue: GuildQueue, track: Track): void {
    pending.get(queue)?.delete(track)
}

export function observeReplacementStart(
    queue: GuildQueue,
    track: Track,
    resumed: boolean,
): void {
    if (pending.get(queue)?.delete(track) && !resumed) {
        providerHealthService.recordSuccess('youtube')
    }
}
