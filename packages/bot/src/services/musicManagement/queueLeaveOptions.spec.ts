const mockGetGuildSettings = jest.fn()

jest.mock('@lucky/shared/services', () => ({
    guildSettingsService: {
        getGuildSettings: (...a: unknown[]) => mockGetGuildSettings(...a),
    },
}))

import {
    QUEUE_LEAVE_OPTIONS,
    STAY_CONNECTED_LEAVE_OPTIONS,
    applyLeaveOptionsToQueue,
    pauseInEmptyChannel,
    queueLeaveOptionsFor,
} from './queueLeaveOptions'

describe('queueLeaveOptionsFor', () => {
    beforeEach(() => jest.clearAllMocks())

    it('leaves on end and on empty by default', async () => {
        mockGetGuildSettings.mockResolvedValue({ stayConnected: false })

        await expect(queueLeaveOptionsFor('g-1')).resolves.toEqual(
            QUEUE_LEAVE_OPTIONS,
        )
        expect(mockGetGuildSettings).toHaveBeenCalledWith('g-1')
    })

    it('stays connected when 24/7 mode is on', async () => {
        mockGetGuildSettings.mockResolvedValue({ stayConnected: true })

        const options = await queueLeaveOptionsFor('g-1')

        expect(options).toEqual(STAY_CONNECTED_LEAVE_OPTIONS)
        expect(options.leaveOnEnd).toBe(false)
        expect(options.leaveOnEmpty).toBe(false)
    })

    it('keeps the cooldowns that let an autoplay refill land (#2932)', () => {
        expect(QUEUE_LEAVE_OPTIONS.leaveOnEndCooldown).toBe(300_000)
        expect(QUEUE_LEAVE_OPTIONS.leaveOnEmptyCooldown).toBe(30_000)
    })

    it('falls back to leaving when the guild has no settings row', async () => {
        mockGetGuildSettings.mockResolvedValue(null)

        await expect(queueLeaveOptionsFor('g-1')).resolves.toEqual(
            QUEUE_LEAVE_OPTIONS,
        )
    })

    it('falls back to leaving when the settings read throws', async () => {
        mockGetGuildSettings.mockRejectedValue(new Error('db down'))

        await expect(queueLeaveOptionsFor('g-1')).resolves.toEqual(
            QUEUE_LEAVE_OPTIONS,
        )
    })
})

describe('applyLeaveOptionsToQueue', () => {
    function liveQueue() {
        return {
            options: { ...QUEUE_LEAVE_OPTIONS, pauseOnEmpty: true },
        } as any
    }

    it('turns leaving off on a running queue', () => {
        const queue = liveQueue()

        applyLeaveOptionsToQueue(queue, true)

        expect(queue.options.leaveOnEnd).toBe(false)
        expect(queue.options.leaveOnEmpty).toBe(false)
        // Never stream to an empty channel.
        expect(queue.options.pauseOnEmpty).toBe(true)
    })

    it('turns leaving back on', () => {
        const queue = liveQueue()
        applyLeaveOptionsToQueue(queue, true)

        applyLeaveOptionsToQueue(queue, false)

        expect(queue.options.leaveOnEnd).toBe(true)
        expect(queue.options.leaveOnEmpty).toBe(true)
    })
})

describe('pauseInEmptyChannel', () => {
    function queueIn({
        humans = 0,
        playing = true,
        paused = false,
        pauseOnEmpty = true,
    } = {}) {
        const members = [
            { user: { bot: true } },
            ...Array.from({ length: humans }, () => ({ user: { bot: false } })),
        ]
        const state = { paused }
        return {
            options: { ...STAY_CONNECTED_LEAVE_OPTIONS, pauseOnEmpty },
            channel: {
                members: {
                    filter: (fn: (m: (typeof members)[number]) => boolean) => {
                        const kept = members.filter(fn)
                        return { size: kept.length }
                    },
                },
            },
            node: {
                isPlaying: () => playing,
                isPaused: () => state.paused,
                setPaused: jest.fn((value: boolean) => {
                    state.paused = value
                    return true
                }),
            },
        } as any
    }

    // discord-player resumes on the next join only when this flag is set,
    // exactly as its own pauseOnEmpty leaves it when listeners walk out.
    it('pauses a playing queue in an empty channel and marks it for resume on join', () => {
        const queue = queueIn()

        expect(pauseInEmptyChannel(queue)).toBe(true)

        expect(queue.node.setPaused).toHaveBeenCalledWith(true)
        expect(Reflect.get(queue, '__pausedOnEmpty')).toBe(true)
    })

    it('leaves a queue alone when someone is listening', () => {
        const queue = queueIn({ humans: 1 })

        expect(pauseInEmptyChannel(queue)).toBe(false)
        expect(queue.node.setPaused).not.toHaveBeenCalled()
    })

    // A snapshot from before the fix stored an empty-channel pause as a plain
    // pause; without the flag nobody joining would ever resume it.
    it('takes over a track restored paused so the next join resumes it', () => {
        const queue = queueIn({ playing: false, paused: true })

        expect(pauseInEmptyChannel(queue)).toBe(true)

        expect(queue.node.setPaused).not.toHaveBeenCalled()
        expect(Reflect.get(queue, '__pausedOnEmpty')).toBe(true)
    })

    it('does nothing when the queue has no channel', () => {
        const queue = queueIn()
        queue.channel = null

        expect(pauseInEmptyChannel(queue)).toBe(false)
        expect(queue.node.setPaused).not.toHaveBeenCalled()
        expect(Reflect.get(queue, '__pausedOnEmpty')).toBeUndefined()
    })

    it('does nothing when nothing is playing', () => {
        const queue = queueIn({ playing: false })

        expect(pauseInEmptyChannel(queue)).toBe(false)
        expect(queue.node.setPaused).not.toHaveBeenCalled()
    })

    it('does nothing when the queue has pauseOnEmpty off', () => {
        const queue = queueIn({ pauseOnEmpty: false })

        expect(pauseInEmptyChannel(queue)).toBe(false)
        expect(queue.node.setPaused).not.toHaveBeenCalled()
    })
})
