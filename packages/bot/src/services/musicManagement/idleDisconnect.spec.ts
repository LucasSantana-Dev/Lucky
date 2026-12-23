const mockGetGuildSettings = jest.fn()
const mockMarkIntentionalStop = jest.fn()
const mockClearGuildState = jest.fn()
const mockDebugLog = jest.fn()
const mockErrorLog = jest.fn()
const mockWarnLog = jest.fn()

jest.mock('@lucky/shared/services', () => ({
    guildSettingsService: {
        getGuildSettings: mockGetGuildSettings,
    },
}))
jest.mock('@lucky/shared/utils', () => ({
    debugLog: mockDebugLog,
    errorLog: mockErrorLog,
    warnLog: mockWarnLog,
}))
jest.mock('./watchdog', () => ({
    musicWatchdogService: {
        markIntentionalStop: mockMarkIntentionalStop,
    },
}))
jest.mock('../musicRecommendation/collaborativePlaylist', () => ({
    collaborativePlaylistService: {
        clearGuildState: mockClearGuildState,
    },
}))

const translatorForInteractionMock = jest.fn()
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: (...args: unknown[]) =>
        translatorForInteractionMock(...args),
}))

import { translatorFor } from '../../i18n'
import {
    scheduleIdleDisconnect,
    clearIdleTimer,
    leaveIfIdle,
} from './idleDisconnect'
import {
    armEndLeaveNotice,
    isEndLeave,
    resetLeaveNoticesForTests,
} from './leaveNotice'

function makeQueue(overrides: Record<string, unknown> = {}) {
    return {
        guild: { id: 'guild-1' },
        metadata: {},
        delete: jest.fn(),
        ...overrides,
    } as any
}

describe('idleDisconnect', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        translatorForInteractionMock.mockResolvedValue(translatorFor('pt-BR'))
        jest.useFakeTimers()
    })

    afterEach(() => {
        clearIdleTimer('guild-1')
        jest.useRealTimers()
    })

    it('disarms an armed queue-end notice: the idle leave posts its own farewell', async () => {
        resetLeaveNoticesForTests()
        mockGetGuildSettings.mockResolvedValueOnce({ idleTimeoutMinutes: 5 })
        const queue = makeQueue({
            currentTrack: null,
            tracks: { size: 0 },
            options: { leaveOnEnd: true, leaveOnEndCooldown: 300_000 },
        })
        armEndLeaveNotice(queue, 0)
        expect(isEndLeave(queue, 300_000)).toBe(true)

        scheduleIdleDisconnect(queue)
        await jest.runOnlyPendingTimersAsync()
        await jest.advanceTimersByTimeAsync(5 * 60 * 1000)

        expect(queue.delete).toHaveBeenCalled()
        expect(isEndLeave(queue, 300_000)).toBe(false)
    })

    it('does nothing when idle timeout is disabled', async () => {
        mockGetGuildSettings.mockResolvedValueOnce({ idleTimeoutMinutes: 0 })
        const queue = makeQueue()

        scheduleIdleDisconnect(queue)
        await jest.runOnlyPendingTimersAsync()

        expect(queue.delete).not.toHaveBeenCalled()
    })

    it('never idles out while 24/7 mode is on', async () => {
        mockGetGuildSettings.mockResolvedValueOnce({
            idleTimeoutMinutes: 5,
            stayConnected: true,
        })
        const queue = makeQueue()

        scheduleIdleDisconnect(queue)
        await jest.advanceTimersByTimeAsync(10 * 60 * 1000)

        expect(queue.delete).not.toHaveBeenCalled()
        expect(mockMarkIntentionalStop).not.toHaveBeenCalled()
    })

    it('says goodbye in the language of the server and disconnects the queue after the idle timeout elapses', async () => {
        mockGetGuildSettings.mockResolvedValueOnce({ idleTimeoutMinutes: 5 })
        const send = jest.fn().mockResolvedValue(undefined)
        const queue = makeQueue({ metadata: { channel: { send } } })

        scheduleIdleDisconnect(queue)
        await jest.advanceTimersByTimeAsync(5 * 60 * 1000)

        expect(mockMarkIntentionalStop).toHaveBeenCalledWith('guild-1')
        expect(queue.delete).toHaveBeenCalled()
        expect(mockClearGuildState).toHaveBeenCalledWith('guild-1')
        expect(send).toHaveBeenCalledWith(
            '👋 Saí do canal de voz por inatividade. Use `/play` para me chamar de volta.',
        )
    })

    it('skips the channel notice when there is no channel in metadata', async () => {
        mockGetGuildSettings.mockResolvedValueOnce({ idleTimeoutMinutes: 5 })
        const queue = makeQueue({ metadata: {} })

        scheduleIdleDisconnect(queue)
        await jest.advanceTimersByTimeAsync(5 * 60 * 1000)

        expect(queue.delete).toHaveBeenCalled()
    })

    it('warns (not just debug-logs) when queue.delete throws, and includes the guildId', async () => {
        mockGetGuildSettings.mockResolvedValueOnce({ idleTimeoutMinutes: 5 })
        const queue = makeQueue()
        queue.delete.mockImplementation(() => {
            throw new Error('boom')
        })

        scheduleIdleDisconnect(queue)
        await jest.advanceTimersByTimeAsync(5 * 60 * 1000)

        expect(mockWarnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Error during idle disconnect',
                data: expect.objectContaining({
                    guildId: 'guild-1',
                    error: 'Error: boom',
                }),
            }),
        )
    })

    it('keeps a failed farewell message at debug without masking a successful teardown', async () => {
        mockGetGuildSettings.mockResolvedValueOnce({ idleTimeoutMinutes: 5 })
        const send = jest.fn().mockRejectedValue(new Error('missing access'))
        const queue = makeQueue({ metadata: { channel: { send } } })

        scheduleIdleDisconnect(queue)
        await jest.advanceTimersByTimeAsync(5 * 60 * 1000)

        expect(queue.delete).toHaveBeenCalled()
        expect(mockClearGuildState).toHaveBeenCalledWith('guild-1')
        expect(mockDebugLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Failed to send idle disconnect farewell message',
                data: expect.objectContaining({ guildId: 'guild-1' }),
            }),
        )
        expect(mockWarnLog).not.toHaveBeenCalled()
    })

    it('logs and does not throw when settings lookup rejects', async () => {
        mockGetGuildSettings.mockRejectedValueOnce(new Error('db down'))
        const queue = makeQueue()

        scheduleIdleDisconnect(queue)
        await jest.runOnlyPendingTimersAsync()

        expect(mockErrorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Failed to schedule idle disconnect in guild guild-1',
            }),
        )
    })

    it('clearIdleTimer cancels a pending timer before it fires', async () => {
        mockGetGuildSettings.mockResolvedValueOnce({ idleTimeoutMinutes: 5 })
        const queue = makeQueue()

        scheduleIdleDisconnect(queue)
        await jest.advanceTimersByTimeAsync(0)
        clearIdleTimer('guild-1')
        await jest.advanceTimersByTimeAsync(5 * 60 * 1000)

        expect(queue.delete).not.toHaveBeenCalled()
    })

    it('clearIdleTimer is a no-op for a guild with no timer', () => {
        expect(() => clearIdleTimer('unknown-guild')).not.toThrow()
    })

    it('two rapid calls before settings resolve leave exactly one timer armed', async () => {
        const resolvers: Array<
            (value: { idleTimeoutMinutes: number }) => void
        > = []
        mockGetGuildSettings.mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolvers.push(resolve)
                }),
        )
        const queue = makeQueue()

        // Both calls run before either settings lookup resolves, reproducing
        // the race from #2218: the second call's clearIdleTimer used to run
        // before the first call's idleTimers.set, leaving two timers armed.
        scheduleIdleDisconnect(queue)
        scheduleIdleDisconnect(queue)

        resolvers[0]?.({ idleTimeoutMinutes: 5 })
        resolvers[1]?.({ idleTimeoutMinutes: 5 })
        await jest.advanceTimersByTimeAsync(0)

        expect(jest.getTimerCount()).toBe(1)

        await jest.advanceTimersByTimeAsync(5 * 60 * 1000)

        expect(queue.delete).toHaveBeenCalledTimes(1)
    })

    it('clearIdleTimer before settings resolve leaves zero timers armed', async () => {
        let resolveSettings: (value: {
            idleTimeoutMinutes: number
        }) => void = () => {}
        mockGetGuildSettings.mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolveSettings = resolve
                }),
        )
        const queue = makeQueue()

        // playerStart calls clearIdleTimer on playback resume; if the
        // in-flight settings fetch is not invalidated, its callback can
        // arm a timer that later kills the now-active playback (#2218 P1).
        scheduleIdleDisconnect(queue)
        clearIdleTimer('guild-1')
        resolveSettings({ idleTimeoutMinutes: 5 })
        await jest.advanceTimersByTimeAsync(0)

        expect(jest.getTimerCount()).toBe(0)

        await jest.advanceTimersByTimeAsync(5 * 60 * 1000)

        expect(queue.delete).not.toHaveBeenCalled()
    })

    it('schedule, clear, reschedule: exactly one timer, belonging to the second schedule', async () => {
        const resolvers: Array<
            (value: { idleTimeoutMinutes: number }) => void
        > = []
        mockGetGuildSettings.mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolvers.push(resolve)
                }),
        )
        const queueA = makeQueue()
        const queueB = makeQueue()

        // Regression for a fix that deleted the generation entry on clear:
        // the next schedule then restarted at generation 1 and collided with
        // A's still-pending captured generation, letting A's callback arm a
        // second timer once its settings fetch resolved.
        scheduleIdleDisconnect(queueA)
        clearIdleTimer('guild-1')
        scheduleIdleDisconnect(queueB)

        resolvers[0]?.({ idleTimeoutMinutes: 5 })
        resolvers[1]?.({ idleTimeoutMinutes: 5 })
        await jest.advanceTimersByTimeAsync(0)

        expect(jest.getTimerCount()).toBe(1)

        await jest.advanceTimersByTimeAsync(5 * 60 * 1000)

        expect(queueA.delete).not.toHaveBeenCalled()
        expect(queueB.delete).toHaveBeenCalledTimes(1)
    })

    it('rescheduling clears any prior timer for the guild', async () => {
        mockGetGuildSettings.mockResolvedValue({ idleTimeoutMinutes: 5 })
        const queue = makeQueue()

        scheduleIdleDisconnect(queue)
        await jest.advanceTimersByTimeAsync(0)
        scheduleIdleDisconnect(queue)
        await jest.advanceTimersByTimeAsync(5 * 60 * 1000)

        expect(queue.delete).toHaveBeenCalledTimes(1)
    })

    describe('leaveIfIdle', () => {
        const members = (...bots: boolean[]) => ({
            members: {
                filter: (fn: (m: unknown) => boolean) => ({
                    size: bots.map((bot) => ({ user: { bot } })).filter(fn)
                        .length,
                }),
            },
        })

        it('leaves a queue with nothing left to play', () => {
            const queue = makeQueue({
                currentTrack: null,
                tracks: { size: 0 },
                channel: members(false),
            })
            expect(leaveIfIdle(queue)).toBe(true)
            expect(mockMarkIntentionalStop).toHaveBeenCalledWith('guild-1')
            expect(queue.delete).toHaveBeenCalled()
        })

        it('leaves a channel with only bots in it', () => {
            const queue = makeQueue({
                currentTrack: { title: 'x' },
                tracks: { size: 2 },
                channel: members(true),
            })
            expect(leaveIfIdle(queue)).toBe(true)
            expect(queue.delete).toHaveBeenCalled()
        })

        it('stays while something plays to listeners', () => {
            const queue = makeQueue({
                currentTrack: { title: 'x' },
                tracks: { size: 0 },
                channel: members(false, true),
            })
            expect(leaveIfIdle(queue)).toBe(false)
            expect(queue.delete).not.toHaveBeenCalled()
        })
    })
})
