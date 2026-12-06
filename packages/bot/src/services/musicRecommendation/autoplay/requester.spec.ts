import type { GuildQueue, Track } from 'discord-player'
import type { User } from 'discord.js'
import { getRequestedBy } from './requester'

function user(id: string, bot = false): User {
    return { id, bot } as unknown as User
}

function buildQueue({
    listeners = [],
    metadataRequester,
    guildMembers = [],
    clientUsers = [],
}: {
    listeners?: User[]
    metadataRequester?: User
    guildMembers?: User[]
    clientUsers?: User[]
} = {}): GuildQueue {
    const toMembers = (users: User[]) =>
        new Map(users.map((u) => [u.id, { user: u }]))
    return {
        metadata: metadataRequester ? { requestedBy: metadataRequester } : {},
        channel: { members: toMembers(listeners) },
        guild: { members: { cache: toMembers(guildMembers) } },
        player: {
            client: {
                users: { cache: new Map(clientUsers.map((u) => [u.id, u])) },
            },
        },
    } as unknown as GuildQueue
}

function track(requestedBy?: User, requestedById?: string): Track {
    return {
        requestedBy: requestedBy ?? null,
        metadata: requestedById ? { requestedById } : {},
    } as unknown as Track
}

describe('getRequestedBy', () => {
    it('uses the track requester when the track has one', () => {
        const alice = user('alice')
        const queue = buildQueue({ listeners: [user('bob')] })
        expect(getRequestedBy(queue, track(alice))).toBe(alice)
    })

    it('uses the queue metadata requester next', () => {
        const carol = user('carol')
        const queue = buildQueue({
            metadataRequester: carol,
            listeners: [user('bob')],
        })
        expect(getRequestedBy(queue, track())).toBe(carol)
    })

    it('restored track: picks the saved requester when still in the call', () => {
        const bob = user('bob')
        const dave = user('dave')
        const queue = buildQueue({ listeners: [bob, dave] })
        expect(getRequestedBy(queue, track(undefined, 'dave'))).toBe(dave)
    })

    it('restored track: falls back to a person in the call, never a bot', () => {
        const bot = user('lucky', true)
        const bob = user('bob')
        const queue = buildQueue({ listeners: [bot, bob] })
        expect(getRequestedBy(queue, track(undefined, 'gone'))).toBe(bob)
    })

    it('nobody in the call: resolves the saved requester from the cache', () => {
        const erin = user('erin')
        expect(
            getRequestedBy(
                buildQueue({ guildMembers: [erin] }),
                track(undefined, 'erin'),
            ),
        ).toBe(erin)
        expect(
            getRequestedBy(
                buildQueue({ clientUsers: [erin] }),
                track(undefined, 'erin'),
            ),
        ).toBe(erin)
    })

    it('returns null when there is nobody to attribute', () => {
        expect(getRequestedBy(buildQueue(), track())).toBeNull()
        expect(
            getRequestedBy(
                buildQueue({ listeners: [user('lucky', true)] }),
                track(undefined, 'unknown'),
            ),
        ).toBeNull()
    })

    it('tolerates a queue without a voice channel', () => {
        const queue = {
            ...buildQueue(),
            channel: null,
        } as unknown as GuildQueue
        expect(getRequestedBy(queue, track())).toBeNull()
    })
})
