import { partial } from '../../../tests/utils/partial.js'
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
        scheduler.start(partial({ channels: { fetch: jest.fn() } }))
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
        scheduler.start(partial({ channels: { fetch: jest.fn() } }))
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
        const client = partial({ channels: { fetch: jest.fn() } })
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
    return partial({
        channels: { fetch: jest.fn().mockResolvedValue(channel) },
    })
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

describe('ChannelPurgeScheduler.tick — what a purge does', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([])
        channelCleanupServiceMock.markPurgeExecuted.mockResolvedValue(undefined)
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

    const fullPage = () =>
        new Collection<string, any>(
            Array.from({ length: 100 }, (_, i) => [
                String(i),
                msg(String(i), 1000),
            ]),
        )

    it('fetches pages of 100 and bulk-deletes them skipping old messages', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const page = new Collection([['m1', msg('m1', 1000)]])
        const bulkDelete = jest.fn().mockResolvedValue({ size: 1 })
        const channel = makeChannel(page, bulkDelete)

        await runTick(makeClient(channel))

        expect(channel.messages.fetch).toHaveBeenCalledWith({ limit: 100 })
        expect(bulkDelete).toHaveBeenCalledWith(page, true)
    })

    it('audit-logs the total deleted across pages', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const fetch = jest
            .fn()
            .mockResolvedValueOnce(fullPage())
            .mockResolvedValueOnce(new Collection([['x', msg('x', 1000)]]))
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

        expect(serverLogServiceMock.createLog).toHaveBeenCalledWith(
            GUILD,
            'mod_action',
            'Channel purge executed',
            { deletedMessages: 101, configId: 'p1' },
            { channelId: CHANNEL },
        )
    })

    it('stops after 5 full pages in one tick', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const fetch = jest.fn().mockImplementation(async () => fullPage())
        const bulkDelete = jest.fn().mockResolvedValue({ size: 100 })
        const channel = {
            isTextBased: () => true,
            guild: { id: GUILD },
            messages: { fetch },
            bulkDelete,
        }

        await runTick(makeClient(channel))

        expect(bulkDelete).toHaveBeenCalledTimes(5)
        expect(serverLogServiceMock.createLog).toHaveBeenCalledWith(
            GUILD,
            'mod_action',
            'Channel purge executed',
            { deletedMessages: 500, configId: 'p1' },
            { channelId: CHANNEL },
        )
    })

    it('stops at the first failing page and keeps what it already deleted out of the retry', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const fetch = jest.fn().mockImplementation(async () => fullPage())
        const bulkDelete = jest
            .fn()
            .mockResolvedValueOnce({ size: 100 })
            .mockRejectedValueOnce(new Error('rate limited'))
        const channel = {
            isTextBased: () => true,
            guild: { id: GUILD },
            messages: { fetch },
            bulkDelete,
        }

        await runTick(makeClient(channel))

        expect(bulkDelete).toHaveBeenCalledTimes(2)
        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                data: { channelId: CHANNEL, guildId: GUILD, attempt: 2 },
            }),
        )
        expect(
            channelCleanupServiceMock.recordPurgeFailure,
        ).toHaveBeenCalledWith('p1', 'rate limited')
        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).not.toHaveBeenCalled()
    })

    it('records a non-Error rejection as its string form', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const bulkDelete = jest.fn().mockRejectedValue('50013')
        const channel = makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            bulkDelete,
        )

        await runTick(makeClient(channel))

        expect(
            channelCleanupServiceMock.recordPurgeFailure,
        ).toHaveBeenCalledWith('p1', '50013')
    })

    it('skips a channel that is not text-based', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const channel = {
            ...makeChannel(new Collection(), jest.fn()),
            isTextBased: () => false,
        }

        await runTick(makeClient(channel))

        expect(channel.messages.fetch).not.toHaveBeenCalled()
        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).not.toHaveBeenCalled()
    })

    it('skips a channel with no guild', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const { guild: _guild, ...dm } = makeChannel(
            new Collection(),
            jest.fn(),
        )

        await runTick(makeClient(dm))

        expect(dm.messages.fetch).not.toHaveBeenCalled()
    })

    it('treats a channel fetch rejection as a missing channel', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const client = {
            channels: {
                fetch: jest
                    .fn()
                    .mockRejectedValue(new Error('Unknown Channel')),
            },
        }

        await runTick(client)

        expect(client.channels.fetch).toHaveBeenCalledWith(CHANNEL)
        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).not.toHaveBeenCalled()
        expect(errorLog).not.toHaveBeenCalled()
    })

    it('still marks the purge executed when the audit log fails', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        serverLogServiceMock.createLog.mockRejectedValue(new Error('db down'))
        const channel = makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            jest.fn().mockResolvedValue({ size: 1 }),
        )

        await runTick(makeClient(channel))

        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).toHaveBeenCalledWith('p1')
        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Failed to log channel purge audit entry',
            }),
        )
    })

    it('keeps purging the next config after one fails', async () => {
        const other = { ...cfg, id: 'p2', channelId: 'c2' }
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([
            cfg,
            other,
        ])
        channelCleanupServiceMock.markPurgeExecuted
            .mockRejectedValueOnce(new Error('db down'))
            .mockResolvedValueOnce(undefined)
        const channel = makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            jest.fn().mockResolvedValue({ size: 1 }),
        )

        await runTick(makeClient(channel))

        expect(
            channelCleanupServiceMock.markPurgeExecuted,
        ).toHaveBeenNthCalledWith(2, 'p2')
    })
})

describe('ChannelPurgeScheduler — tick scheduling', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        jest.useFakeTimers()
    })

    afterEach(() => jest.useRealTimers())

    it('runs a tick right away on start()', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([])
        const scheduler = new ChannelPurgeScheduler({ tickIntervalMs: 60000 })

        scheduler.start(partial({ channels: { fetch: jest.fn() } }))
        await jest.advanceTimersByTimeAsync(0)
        scheduler.stop()

        expect(
            channelCleanupServiceMock.getPurgeConfigsDue,
        ).toHaveBeenCalledTimes(1)
    })

    it('skips a tick while the previous one is still running', async () => {
        let release: (v: unknown[]) => void = () => undefined
        channelCleanupServiceMock.getPurgeConfigsDue.mockImplementation(
            () => new Promise((resolve) => (release = resolve)),
        )
        const scheduler = new ChannelPurgeScheduler({ tickIntervalMs: 1000 })

        scheduler.start(partial({ channels: { fetch: jest.fn() } }))
        await jest.advanceTimersByTimeAsync(3000)
        expect(
            channelCleanupServiceMock.getPurgeConfigsDue,
        ).toHaveBeenCalledTimes(1)

        release([])
        await jest.advanceTimersByTimeAsync(1000)
        scheduler.stop()
        expect(
            channelCleanupServiceMock.getPurgeConfigsDue,
        ).toHaveBeenCalledTimes(2)
    })

    it('logs a failed tick and runs the next one', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue
            .mockRejectedValueOnce(new Error('db down'))
            .mockResolvedValue([])
        const scheduler = new ChannelPurgeScheduler({ tickIntervalMs: 1000 })

        scheduler.start(partial({ channels: { fetch: jest.fn() } }))
        await jest.advanceTimersByTimeAsync(1000)
        scheduler.stop()

        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Error in channel purge scheduler tick',
            }),
        )
        expect(
            channelCleanupServiceMock.getPurgeConfigsDue,
        ).toHaveBeenCalledTimes(2)
    })

    it('does nothing when ticked before start()', async () => {
        const scheduler = new ChannelPurgeScheduler()
        await (scheduler as unknown as { tick: () => Promise<void> }).tick()
        expect(
            channelCleanupServiceMock.getPurgeConfigsDue,
        ).not.toHaveBeenCalled()
    })
})

describe('ChannelPurgeScheduler.tick — failure signals', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        channelCleanupServiceMock.markPurgeExecuted.mockResolvedValue(undefined)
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

    const failingChannel = () =>
        makeChannel(
            new Collection([['m1', msg('m1', 1000)]]),
            jest.fn().mockRejectedValue(new Error('missing ManageMessages')),
        )

    it('skips a channel whose guild is null without raising', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        const channel = {
            ...makeChannel(new Collection(), jest.fn()),
            guild: null,
        }

        await runTick(makeClient(channel))

        expect(channel.messages.fetch).not.toHaveBeenCalled()
        expect(errorLog).not.toHaveBeenCalled()
    })

    it('logs when recording the failure itself fails', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        channelCleanupServiceMock.recordPurgeFailure.mockRejectedValue(
            new Error('db down'),
        )

        await runTick(makeClient(failingChannel()))

        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Failed to record channel purge failure',
                data: { channelId: CHANNEL, guildId: GUILD },
            }),
        )
    })

    it('logs when the auto-disable audit entry cannot be written', async () => {
        channelCleanupServiceMock.getPurgeConfigsDue.mockResolvedValue([cfg])
        channelCleanupServiceMock.recordPurgeFailure.mockResolvedValue({
            enabled: false,
            consecutiveFailures: 5,
            lastError: 'missing ManageMessages',
        })
        serverLogServiceMock.createLog.mockRejectedValue(new Error('db down'))

        await runTick(makeClient(failingChannel()))

        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Channel purge auto-disabled after repeated failures',
                data: expect.objectContaining({ consecutiveFailures: 5 }),
            }),
        )
        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Failed to log channel purge auto-disable audit entry',
            }),
        )
    })
})
