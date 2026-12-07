import type { GuildQueue, Track } from 'discord-player'
import type { User } from 'discord.js'
import type { QueueMetadata } from '../../../types/QueueMetadata'

/**
 * Whose taste feeds the requester-gated collectors (Last.fm, genres).
 * A session restored after a restart or a bot handover has no requestedBy
 * on its tracks (only the requestedById saved in the snapshot), so these
 * collectors were skipped and long autoplay sessions looped on history
 * replay (Lucky and Wiggler, 6/12: 17 of 25 empty pools in 7 days).
 * Falls back to the saved requester when still in the call, then to any
 * person in the call, then to the saved requester.
 */
export function getRequestedBy(
    queue: GuildQueue,
    currentTrack: Track,
): User | null {
    const metadata = queue.metadata as QueueMetadata | undefined
    const direct = currentTrack.requestedBy ?? metadata?.requestedBy
    if (direct) return direct

    const savedId = savedRequesterId(currentTrack)
    const listeners = humanListeners(queue)
    const savedListener = savedId
        ? listeners.find((user) => user.id === savedId)
        : undefined
    if (savedListener) return savedListener
    if (listeners.length > 0) return listeners[0]
    return savedId ? cachedUser(queue, savedId) : null
}

function cachedUser(queue: GuildQueue, id: string): User | null {
    const member = queue.guild.members?.cache?.get(id)
    if (member) return member.user
    return queue.player?.client?.users?.cache?.get(id) ?? null
}

function savedRequesterId(track: Track): string | undefined {
    const meta = track.metadata as { requestedById?: unknown } | null
    return typeof meta?.requestedById === 'string'
        ? meta.requestedById
        : undefined
}

function humanListeners(queue: GuildQueue): User[] {
    const members = queue.channel?.members
    if (!members) return []
    return [...members.values()]
        .filter((member) => !member.user.bot)
        .map((member) => member.user)
}
