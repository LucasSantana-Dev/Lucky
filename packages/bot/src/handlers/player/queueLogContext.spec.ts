import { describe, expect, it, jest } from '@jest/globals'
import { EventEmitter } from 'node:events'
import { getLogContext, runWithLogContext } from '@lucky/shared/utils'
import {
    rememberStreamGuild,
    runInStreamLogContext,
    scopeQueueEventLogs,
    scopeVoiceStateLogs,
} from './queueLogContext'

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

    it.each(['once', 'prependOnceListener'] as const)(
        'removes a %s handler turned off before it fires, and drops it after it fires',
        (method) => {
            const { emitter } = setup()
            let calls = 0
            const handler = () => {
                calls += 1
            }
            emitter[method]('playerSkip', handler)
            emitter.off('playerSkip', handler)
            expect(emitter.listenerCount('playerSkip')).toBe(0)
            emitter.emit('playerSkip', queueOf('g1'))
            expect(calls).toBe(0)

            emitter[method]('playerSkip', handler)
            emitter.emit('playerSkip', queueOf('g1'))
            emitter.emit('playerSkip', queueOf('g1'))
            expect(calls).toBe(1)
            expect(emitter.listenerCount('playerSkip')).toBe(0)
        },
    )

    it("logs two guilds' interleaved events, across awaits, under their own guild", async () => {
        const { emitter, scoped } = setup()
        const lines: { event: string; ctx: unknown }[] = []
        const log = (event: string) =>
            lines.push({ event, ctx: getLogContext() })
        scoped.events.on('playerStart', async (queue: unknown) => {
            log(`start ${(queue as { guild: { id: string } }).guild.id}`)
            await new Promise((resolve) => setTimeout(resolve, 5))
            log(`started ${(queue as { guild: { id: string } }).guild.id}`)
        })
        scoped.events.on('emptyQueue', (queue: unknown) => {
            log(`empty ${(queue as { guild: { id: string } }).guild.id}`)
        })

        // Every emit runs from guild A's /play context, as discord-player's
        // play chain does once the first command started it.
        await runWithLogContext(
            { guildId: 'gA', correlationId: 'play-in-A' },
            async () => {
                emitter.emit('playerStart', queueOf('gB'))
                emitter.emit('playerStart', queueOf('gA'))
                emitter.emit('emptyQueue', queueOf('gB'))
                await new Promise((resolve) => setTimeout(resolve, 20))
            },
        )

        const byEvent = Object.fromEntries(
            lines.map(({ event, ctx }) => [event, ctx]),
        )
        expect(byEvent).toEqual({
            'start gB': { guildId: 'gB' },
            'started gB': { guildId: 'gB' },
            'empty gB': { guildId: 'gB' },
            'start gA': { guildId: 'gA', correlationId: 'play-in-A' },
            'started gA': { guildId: 'gA', correlationId: 'play-in-A' },
        })
    })

    it.each(['addListener', 'prependListener', 'once'] as const)(
        'scopes a handler added with %s too',
        (method) => {
            const { emitter } = setup()
            let seen: unknown
            emitter[method]('playerStart', () => {
                seen = getLogContext()
            })

            runWithLogContext(
                { guildId: 'other', correlationId: 'leaked' },
                () => emitter.emit('playerStart', queueOf('g1')),
            )

            expect(seen).toEqual({ guildId: 'g1' })
            expect(emitter.listenerCount('playerStart')).toBe(
                method === 'once' ? 0 : 1,
            )
        },
    )
})

describe('scopeVoiceStateLogs', () => {
    const stateOf = (id: string | null) => ({ guild: id ? { id } : null })

    it('runs a voice update in the guild of its voice state, not the leaked one', () => {
        const handler = scopeVoiceStateLogs(() => getLogContext())

        const seen = runWithLogContext(
            { guildId: 'other', correlationId: 'leaked' },
            () => handler(stateOf('g1'), stateOf('g1')),
        )

        expect(seen).toEqual({ guildId: 'g1' })
    })

    it('falls back to the old state guild, and clears the context when neither has one', () => {
        const handler = scopeVoiceStateLogs(() => getLogContext())

        const fromOld = runWithLogContext({ guildId: 'other' }, () =>
            handler(stateOf('g2'), stateOf(null)),
        )
        const none = runWithLogContext({ guildId: 'other' }, () =>
            handler(stateOf(null), stateOf(null)),
        )

        expect(fromOld).toEqual({ guildId: 'g2' })
        expect(none).toEqual({})
    })
})

describe('runInStreamLogContext', () => {
    const passOf = (scope: object) => ({ context: { getContext: () => scope } })

    it('logs a stream under the guild whose queue asked for it, not the leaked one', () => {
        const track = {}
        rememberStreamGuild(track, 'g1')

        const seen = runWithLogContext(
            { guildId: 'other', correlationId: 'leaked' },
            () => runInStreamLogContext(track, undefined, getLogContext),
        )

        expect(seen).toEqual({ guildId: 'g1' })
    })

    it('gives the fallback hit of the same extraction pass the same guild', () => {
        const original = {}
        const fallbackHit = {}
        const pass = passOf({})
        rememberStreamGuild(original, 'g1')
        runInStreamLogContext(original, pass, () => undefined)

        const seen = runWithLogContext({ guildId: 'other' }, () =>
            runInStreamLogContext(fallbackHit, pass, getLogContext),
        )

        expect(seen).toEqual({ guildId: 'g1' })
    })

    it('clears a leaked context when the guild is unknown', () => {
        const seen = runWithLogContext(
            { guildId: 'other', correlationId: 'leaked' },
            () => runInStreamLogContext({}, passOf({}), getLogContext),
        )

        expect(seen).toEqual({})
    })
})
