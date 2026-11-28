import { describe, expect, it, jest } from '@jest/globals'
import { EventEmitter } from 'node:events'
import { getLogContext, runWithLogContext } from '@lucky/shared/utils'
import { scopeQueueEventLogs } from './queueLogContext'

// The real AsyncLocalStorage store, without the barrel's Prisma client.
jest.mock('@lucky/shared/utils', () =>
    jest.requireActual('@lucky/shared/utils/general/log/context'),
)

function setup() {
    const emitter = new EventEmitter()
    const player = {
        events: emitter as unknown as Parameters<
            typeof scopeQueueEventLogs
        >[0]['events'],
    }
    scopeQueueEventLogs(player)
    return { emitter, scoped: player }
}

const queueOf = (id: string) => ({ guild: { id } })

describe('scopeQueueEventLogs', () => {
    it("runs a queue event in that queue's guild, not the emitter's ambient guild", () => {
        const { emitter, scoped } = setup()
        let seen: unknown
        scoped.events.on('playerStart', () => {
            seen = getLogContext()
        })

        runWithLogContext({ guildId: 'other', correlationId: 'leaked' }, () =>
            emitter.emit('playerStart', queueOf('g1')),
        )

        expect(seen).toEqual({ guildId: 'g1' })
    })

    it('keeps the ambient context when it already belongs to the same guild', () => {
        const { emitter, scoped } = setup()
        let seen: unknown
        scoped.events.on('playerStart', () => {
            seen = getLogContext()
        })

        runWithLogContext({ guildId: 'g1', correlationId: 'play-cmd' }, () =>
            emitter.emit('playerStart', queueOf('g1')),
        )

        expect(seen).toEqual({ guildId: 'g1', correlationId: 'play-cmd' })
    })

    it('clears the context for an event without a queue', () => {
        const { emitter, scoped } = setup()
        let seen: unknown
        scoped.events.on('error', () => {
            seen = getLogContext()
        })

        runWithLogContext({ guildId: 'other' }, () =>
            emitter.emit('error', new Error('boom')),
        )

        expect(seen).toEqual({})
    })

    it('passes every argument through and patches the emitter only once', () => {
        const { emitter, scoped } = setup()
        const received: unknown[] = []
        scoped.events.on('playerSkip', (...args: unknown[]) => {
            received.push(...args)
        })

        const queue = queueOf('g1')
        emitter.emit('playerSkip', queue, 'track', 'reason')

        expect(received).toEqual([queue, 'track', 'reason'])

        const patched = emitter.on
        scopeQueueEventLogs(scoped)
        expect(emitter.on).toBe(patched)
    })

    it('removes the wrapper when the original handler is turned off', () => {
        const { emitter, scoped } = setup()
        let calls = 0
        const handler = () => {
            calls += 1
        }
        scoped.events.on('playerSkip', handler)
        expect(emitter.listenerCount('playerSkip')).toBe(1)

        emitter.off('playerSkip', handler)

        expect(emitter.listenerCount('playerSkip')).toBe(0)
        emitter.emit('playerSkip', queueOf('g1'))
        expect(calls).toBe(0)
    })
})
