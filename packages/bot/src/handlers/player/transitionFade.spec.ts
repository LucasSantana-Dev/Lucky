jest.mock('@lucky/shared/utils', () => ({ debugLog: jest.fn() }))

import {
    FADE_IN_MS,
    FADE_OUT_MS,
    FADE_TICK_MS,
    fadeFactor,
    isTransitionFadeEnabled,
    reapplyTransitionFade,
    startTransitionFade,
    stopTransitionFade,
} from './transitionFade'

const GUILD = '123456789012345678'

/**
 * Mirrors discord-player: the transformer write is what node.volume reads,
 * and the dispatcher's volume event copies it into the filters cache.
 */
function fakeQueue({
    current = 0 as number | null,
    durationMS = 200_000,
    chosen = 80,
}: { current?: number | null; durationMS?: number; chosen?: number } = {}) {
    const state = { current }
    const queue = {
        guild: { id: GUILD },
        deleted: false,
        currentTrack: { durationMS } as { durationMS: number } | null,
        node: {
            volume: chosen,
            getTimestamp: () =>
                state.current === null
                    ? null
                    : { current: { value: state.current } },
            setVolume(volume: number) {
                setVolume(volume)
            },
        },
        filters: {
            volume: { setVolume: (volume: number) => setVolume(volume) } as {
                setVolume(volume: number): boolean
            } | null,
            _lastFiltersCache: { volume: chosen },
        },
    }
    const setVolume = jest.fn((volume: number) => {
        queue.node.volume = volume
        queue.filters._lastFiltersCache.volume = volume
        return true
    })
    return { queue, setVolume, state }
}

describe('transitionFade', () => {
    const original = process.env.TRANSITION_FADE_GUILD_IDS

    beforeEach(() => {
        jest.useFakeTimers()
        process.env.TRANSITION_FADE_GUILD_IDS = `${GUILD}, not-an-id`
    })

    afterEach(() => {
        stopTransitionFade(GUILD)
        jest.useRealTimers()
        if (original === undefined) delete process.env.TRANSITION_FADE_GUILD_IDS
        else process.env.TRANSITION_FADE_GUILD_IDS = original
    })

    it('is on only for the listed guilds', () => {
        expect(isTransitionFadeEnabled(GUILD)).toBe(true)
        expect(isTransitionFadeEnabled('999999999999999999')).toBe(false)
        expect(isTransitionFadeEnabled('not-an-id')).toBe(false)
    })

    it('ramps in at the start and out over the last seconds', () => {
        expect(fadeFactor(0, 200_000)).toBe(0)
        expect(fadeFactor(FADE_IN_MS / 2, 200_000)).toBeCloseTo(0.5)
        expect(fadeFactor(60_000, 200_000)).toBe(1)
        expect(fadeFactor(200_000 - FADE_OUT_MS / 2, 200_000)).toBeCloseTo(0.5)
        expect(fadeFactor(200_000, 200_000)).toBe(0)
    })

    it('only fades in a live stream', () => {
        expect(fadeFactor(10 * 60_000, 0)).toBe(1)
    })

    it('starts silent and follows the track toward the chosen volume', () => {
        const { queue, setVolume, state } = fakeQueue()

        startTransitionFade(queue as never)
        expect(setVolume).toHaveBeenLastCalledWith(0)

        state.current = FADE_IN_MS / 2
        jest.advanceTimersByTime(FADE_TICK_MS)
        expect(setVolume).toHaveBeenLastCalledWith(40)

        state.current = 60_000
        jest.advanceTimersByTime(FADE_TICK_MS)
        expect(setVolume).toHaveBeenLastCalledWith(80)
    })

    it('fades back to what /volume set mid-track', () => {
        const { queue, setVolume, state } = fakeQueue()
        startTransitionFade(queue as never)

        queue.node.setVolume(50)
        reapplyTransitionFade(queue as never)
        state.current = 60_000
        jest.advanceTimersByTime(FADE_TICK_MS)

        expect(setVolume).toHaveBeenLastCalledWith(50)
    })

    it('keeps the chosen volume although the ramp writes the cache', () => {
        const { queue, setVolume, state } = fakeQueue()
        startTransitionFade(queue as never)
        expect(queue.filters._lastFiltersCache.volume).toBe(0)

        state.current = 60_000
        jest.advanceTimersByTime(FADE_TICK_MS)

        expect(setVolume).toHaveBeenLastCalledWith(80)
    })

    it('waits for the timestamp instead of staying silent', () => {
        const { queue, setVolume, state } = fakeQueue({ current: null })
        startTransitionFade(queue as never)

        jest.advanceTimersByTime(FADE_TICK_MS * 2)
        expect(setVolume).toHaveBeenLastCalledWith(0)
        expect(jest.getTimerCount()).toBe(1)

        state.current = 60_000
        jest.advanceTimersByTime(FADE_TICK_MS)
        expect(setVolume).toHaveBeenLastCalledWith(80)
    })

    it('puts the chosen volume back when a step throws', () => {
        const { queue, setVolume } = fakeQueue()
        startTransitionFade(queue as never)
        queue.node.getTimestamp = () => {
            throw new Error('boom')
        }

        jest.advanceTimersByTime(FADE_TICK_MS)

        expect(setVolume).toHaveBeenLastCalledWith(80)
        expect(jest.getTimerCount()).toBe(0)
    })

    it('does not mute a track whose duration is wrong', () => {
        expect(fadeFactor(10_000, 500)).toBe(1)
        expect(fadeFactor(250_000, 200_000)).toBe(1)
    })

    it('stops and restores the volume when the track is gone', () => {
        const { queue, setVolume } = fakeQueue()
        startTransitionFade(queue as never)
        queue.currentTrack = null

        jest.advanceTimersByTime(FADE_TICK_MS * 3)

        expect(setVolume).toHaveBeenCalledTimes(2)
        expect(setVolume).toHaveBeenLastCalledWith(80)
        expect(jest.getTimerCount()).toBe(0)
    })

    it('stops once the queue is deleted', () => {
        const { queue, setVolume } = fakeQueue()
        startTransitionFade(queue as never)
        queue.deleted = true

        jest.advanceTimersByTime(FADE_TICK_MS * 3)

        expect(setVolume).toHaveBeenCalledTimes(1)
        expect(jest.getTimerCount()).toBe(0)
    })

    it('replaces the previous ramp when the next track starts', () => {
        const first = fakeQueue()
        const second = fakeQueue()
        startTransitionFade(first.queue as never)
        startTransitionFade(second.queue as never)

        jest.advanceTimersByTime(FADE_TICK_MS)

        expect(jest.getTimerCount()).toBe(1)
        expect(first.setVolume).toHaveBeenCalledTimes(1)
        expect(second.setVolume).toHaveBeenCalledTimes(2)
    })

    it('applies a /volume change mid-fade at once', () => {
        const { queue, setVolume, state } = fakeQueue()
        startTransitionFade(queue as never)
        state.current = FADE_IN_MS / 2
        queue.node.setVolume(100)

        reapplyTransitionFade(queue as never)

        expect(setVolume).toHaveBeenLastCalledWith(50)
    })

    it('leaves the volume alone without a running fade', () => {
        const { queue, setVolume } = fakeQueue()

        reapplyTransitionFade(queue as never)

        expect(setVolume).not.toHaveBeenCalled()
    })

    it('does nothing for a guild that is not listed', () => {
        process.env.TRANSITION_FADE_GUILD_IDS = ''
        const { queue, setVolume } = fakeQueue()

        startTransitionFade(queue as never)
        jest.advanceTimersByTime(FADE_TICK_MS * 3)

        expect(setVolume).not.toHaveBeenCalled()
    })
})
