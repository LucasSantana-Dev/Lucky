import { Collection } from 'discord.js'

const channelCleanupServiceMock = {
    getPurgeConfigsDue: jest.fn() as jest.MockedFunction<any>,
    getTtlConfigs: jest.fn() as jest.MockedFunction<any>,
    markPurgeExecuted: jest.fn() as jest.MockedFunction<any>,
    recordPurgeFailure: jest.fn() as jest.MockedFunction<any>,
}

const serverLogServiceMock = {
    createLog: jest.fn() as jest.MockedFunction<any>,
}

jest.mock('@lucky/shared/services', () => ({
    channelCleanupService: channelCleanupServiceMock,
    serverLogService: serverLogServiceMock,
}))
jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    infoLog: jest.fn(),
}))

import { ChannelPurgeScheduler } from './channelPurgeScheduler'
import { errorLog } from '@lucky/shared/utils'

describe('ChannelPurgeScheduler — lifecycle & config', () => {
    const ORIGINAL_ENV = process.env

    beforeEach(() => {
        jest.clearAllMocks()
        jest.useFakeTimers()
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([])
        channelCleanupServiceMock.getTtlConfigs.mockResolvedValue([])
    })

    afterEach(() => {
        jest.useRealTimers()
        process.env = ORIGINAL_ENV
    })

    // Ticks seen after `ms` of fake time: one at start(), one per interval.
    async function ticksAfter(scheduler: ChannelPurgeScheduler, ms: number) {
        scheduler.start({ channels: { fetch: jest.fn() } } as never)
        await jest.advanceTimersByTimeAsync(ms)
        scheduler.stop()
        return channelCleanupServiceMock.getPurgeConfigsDue.mock.calls.length
    }

    it.each([['not-a-number'], ['0'], ['-5']])(
        'falls back to the 5 min default on an invalid env value (%s)',
        async (raw) => {
            process.env = {
                ...ORIGINAL_ENV,
                CHANNEL_PURGE_TICK_INTERVAL_MS: raw,
            }
            const scheduler = new ChannelPurgeScheduler()

            expect(errorLog).toHaveBeenCalledWith({
                message:
                    'Invalid CHANNEL_PURGE_TICK_INTERVAL_MS env value, falling back to default',
                data: { raw, fallback: 300000 },
            })
            expect(await ticksAfter(scheduler, 300000 - 1)).toBe(1)
        },
    )

    it('uses the default interval when the env var is unset', async () => {
        process.env = { ...ORIGINAL_ENV }
        delete process.env.CHANNEL_PURGE_TICK_INTERVAL_MS
        const scheduler = new ChannelPurgeScheduler()

        expect(errorLog).not.toHaveBeenCalled()
        scheduler.start({ channels: { fetch: jest.fn() } } as never)
        await jest.advanceTimersByTimeAsync(300000)
        scheduler.stop()
        expect(
            channelCleanupServiceMock.getPurgeConfigsDue,
        ).toHaveBeenCalledTimes(2)
    })

    it('accepts a valid env interval', async () => {
        process.env = {
            ...ORIGINAL_ENV,
            CHANNEL_PURGE_TICK_INTERVAL_MS: '120000',
        }
        const scheduler = new ChannelPurgeScheduler()

        expect(errorLog).not.toHaveBeenCalled()
        // start tick + one at 120 s, nothing more before 240 s
        expect(await ticksAfter(scheduler, 239999)).toBe(2)
    })

    it('start() schedules a timer and stop() clears it (idempotent)', () => {
        const scheduler = new ChannelPurgeScheduler({ tickIntervalMs: 60000 })
        const client = { channels: { fetch: jest.fn() } } as never
        scheduler.start(client)
        // Second start is a no-op (timer already set).
        scheduler.start(client)
        expect(jest.getTimerCount()).toBe(1)
        scheduler.stop()
        expect(jest.getTimerCount()).toBe(0)
        // Second stop is a no-op.
        expect(() => scheduler.stop()).not.toThrow()
        // stop() cleared the handle, so a new start() schedules again.
        scheduler.start(client)
        expect(jest.getTimerCount()).toBe(1)
        scheduler.stop()
    })
})

const GUILD = 'g1'
const CHANNEL = 'c1'

/** Fake TextChannel returning `messages`; bulkDelete uses `bulkDelete` impl. */
function makeChannel(
    messages: Collection<string, any>,
    bulkDelete: jest.MockedFunction<any>,
) {
    return {
        isTextBased: () => true,
        guild: { id: GUILD },
        messages: { fetch: jest.fn().mockResolvedValue(messages) },
        bulkDelete,
    }
}

function makeClient(channel: unknown) {
    return {
        channels: { fetch: jest.fn().mockResolvedValue(channel) },
    } as never
}

/** Invoke one full tick deterministically (await to completion). */
async function runTick(client: unknown) {
    const scheduler = new ChannelPurgeScheduler()
    ;(scheduler as unknown as { client: unknown }).client = client
    await (scheduler as unknown as { tick: () => Promise<void> }).tick()
}

function msg(id: string, ageMs: number, bot = false) {
    return { id, author: { bot }, createdTimestamp: Date.now() - ageMs }
}

describe('ChannelPurgeScheduler.tick — purge', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([])
        channelCleanupServiceMock.getTtlConfigs.mockResolvedValue([])
        channelCleanupServiceMock.recordPurgeFailure.mockResolvedValue({
            enabled: true,
            consecutiveFailures: 1,
            lastError: null,
        })
        serverLogServiceMock.createLog.mockResolvedValue(undefined)
    })

    const purgeConfig = {
        id: 'p1',
        guildId: GUILD,
        channelId: CHANNEL,
        mode: 'purge_interval',
        intervalMinutes: 60,
        ttlSeconds: null,
    }

    it('marks purge executed after a successful delete', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([
            purgeConfig,
        ])
        const bulkDelete = jest.fn().mockResolvedValue({ size: 1 })
        const channel = makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            bulkDelete,
        )

        await runTick(makeClient(channel))

        expect(bulkDelete).toHaveBeenCalledTimes(1)
        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).toHaveBeenCalledWith('p1')
    })

    it('does NOT mark executed when a delete fails, so the next tick retries', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([
            purgeConfig,
        ])
        const bulkDelete = jest
            .fn()
            .mockRejectedValue(new Error('missing ManageMessages'))
        const channel = makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            bulkDelete,
        )

        await runTick(makeClient(channel))

        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).not.toHaveBeenCalled()
    })

    it('records a purge failure with the error message on a delete failure', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([
            purgeConfig,
        ])
        const bulkDelete = jest
            .fn()
            .mockRejectedValue(new Error('missing ManageMessages'))
        const channel = makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            bulkDelete,
        )

        await runTick(makeClient(channel))

        expect(
            channelCleanupServiceMock.recordPurgeFailure,
        ).toHaveBeenCalledWith('p1', 'missing ManageMessages')
    })

    it('does not audit-log when recordPurgeFailure keeps the config enabled', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([
            purgeConfig,
        ])
        channelCleanupServiceMock.recordPurgeFailure.mockResolvedValue({
            enabled: true,
            consecutiveFailures: 2,
            lastError: 'missing ManageMessages',
        })
        const bulkDelete = jest
            .fn()
            .mockRejectedValue(new Error('missing ManageMessages'))
        const channel = makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            bulkDelete,
        )

        await runTick(makeClient(channel))

        expect(serverLogServiceMock.createLog).not.toHaveBeenCalled()
    })

    it('audit-logs an auto-disable when recordPurgeFailure disables the config', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([
            purgeConfig,
        ])
        channelCleanupServiceMock.recordPurgeFailure.mockResolvedValue({
            enabled: false,
            consecutiveFailures: 5,
            lastError: 'missing ManageMessages',
        })
        const bulkDelete = jest
            .fn()
            .mockRejectedValue(new Error('missing ManageMessages'))
        const channel = makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            bulkDelete,
        )

        await runTick(makeClient(channel))

        expect(serverLogServiceMock.createLog).toHaveBeenCalledWith(
            GUILD,
            'mod_action',
            'Channel purge auto-disabled after repeated failures',
            expect.objectContaining({
                consecutiveFailures: 5,
                lastError: 'missing ManageMessages',
                configId: 'p1',
            }),
            { channelId: CHANNEL },
        )
    })

    it('swallows a recordPurgeFailure rejection without breaking the tick', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([
            purgeConfig,
        ])
        channelCleanupServiceMock.recordPurgeFailure.mockRejectedValue(
            new Error('db down'),
        )
        const bulkDelete = jest
            .fn()
            .mockRejectedValue(new Error('missing ManageMessages'))
        const channel = makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            bulkDelete,
        )

        await expect(runTick(makeClient(channel))).resolves.toBeUndefined()
    })
})

describe('ChannelPurgeScheduler.tick — purge branches', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([])
        channelCleanupServiceMock.getTtlConfigs.mockResolvedValue([])
        channelCleanupServiceMock.recordPurgeFailure.mockResolvedValue({
            enabled: true,
            consecutiveFailures: 1,
            lastError: null,
        })
        serverLogServiceMock.createLog.mockResolvedValue(undefined)
    })

    const cfg = {
        id: 'p1',
        guildId: GUILD,
        channelId: CHANNEL,
        mode: 'purge_interval',
        intervalMinutes: 60,
        ttlSeconds: null,
    }

    it('skips and does not mark executed when the channel is not found', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])

        await runTick(makeClient(null))

        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).not.toHaveBeenCalled()
    })

    it('skips a channel that belongs to another guild', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const bulkDelete = jest.fn()
        const channel = {
            isTextBased: () => true,
            guild: { id: 'other-guild' },
            messages: { fetch: jest.fn() },
            bulkDelete,
        }

        await runTick(makeClient(channel))

        expect(bulkDelete).not.toHaveBeenCalled()
        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).not.toHaveBeenCalled()
    })

    it('marks executed (no delete) when the channel is already empty', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const bulkDelete = jest.fn()
        const channel = makeChannel(new Collection(), bulkDelete)

        await runTick(makeClient(channel))

        expect(bulkDelete).not.toHaveBeenCalled()
        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).toHaveBeenCalledWith('p1')
    })

    it('loops across a full page then stops on a short page', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const full = new Collection<string, any>(
            Array.from({ length: 100 }, (_, i) => [
                String(i),
                msg(String(i), 1000),
            ]),
        )
        const short = new Collection<string, any>([['x', msg('x', 1000)]])
        const fetch = jest
            .fn()
            .mockResolvedValueOnce(full)
            .mockResolvedValueOnce(short)
        const bulkDelete = jest
            .fn()
            .mockResolvedValueOnce({ size: 100 })
            .mockResolvedValueOnce({ size: 1 })
        const channel = {
            isTextBased: () => true,
            guild: { id: GUILD },
            messages: { fetch },
            bulkDelete,
        }

        await runTick(makeClient(channel))

        expect(bulkDelete).toHaveBeenCalledTimes(2)
        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).toHaveBeenCalledWith('p1')
    })

    it('swallows an unexpected per-config error (e.g. markPurgeExecuted throws)', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        channelCleanupServiceMock.markPurgeExecuted.mockRejectedValue(
            new Error('db down'),
        )
        const bulkDelete = jest.fn().mockResolvedValue({ size: 1 })
        const channel = makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            bulkDelete,
        )

        // A throw in one config must not break the whole tick.
        await expect(runTick(makeClient(channel))).resolves.toBeUndefined()
    })
})
