import { partial } from '../../../tests/utils/partial.js'
import type { GuildQueue } from 'discord-player'
const errorLog = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: (...args: unknown[]) => errorLog(...args),
}))

const findGuildSettings = jest.fn()
jest.mock('@lucky/shared/services', () => ({
    guildSettingsService: {
        findGuildSettings: (...args: unknown[]) => findGuildSettings(...args),
    },
}))

import {
    FADE_IN_MS,
    FADE_OUT_MS,
    FADE_TICK_MS,
    fadeFactor,
    clearTransitionFadePreferences,
    isTransitionFadeEnabled,
    reapplyTransitionFade,
    setChosenVolume,
    setTransitionFadePreference,
    startTransitionFade,
    stopTransitionFade,
} from './transitionFade'
import { chosenVolume, clearChosenVolumes } from './chosenVolume'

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
    const original = process.env.TRANSITION_FADE_ENABLED

    beforeEach(() => {
        jest.useFakeTimers()
        findGuildSettings.mockReset()
        delete process.env.TRANSITION_FADE_ENABLED
        clearTransitionFadePreferences()
        setTransitionFadePreference(GUILD, true)
    })

    afterEach(() => {
        stopTransitionFade(GUILD)
        jest.useRealTimers()
        if (original === undefined) delete process.env.TRANSITION_FADE_ENABLED
        else process.env.TRANSITION_FADE_ENABLED = original
    })

    it('follows the saved choice of each guild', () => {
        setTransitionFadePreference('999999999999999999', false)

        expect(isTransitionFadeEnabled(GUILD)).toBe(true)
        expect(isTransitionFadeEnabled('999999999999999999')).toBe(false)
    })

    it('skips the fade while a guild setting loads, then uses it', async () => {
        const other = '222222222222222222'
        findGuildSettings.mockResolvedValue({ transitionFade: true })

        expect(isTransitionFadeEnabled(other)).toBe(false)
        await Promise.resolve()
        await Promise.resolve()

        expect(findGuildSettings).toHaveBeenCalledWith(other)
        expect(isTransitionFadeEnabled(other)).toBe(true)
    })

    it('treats a guild with no settings row as on', async () => {
        const other = '333333333333333333'
        findGuildSettings.mockResolvedValue(null)

        isTransitionFadeEnabled(other)
        await Promise.resolve()
        await Promise.resolve()

        expect(isTransitionFadeEnabled(other)).toBe(true)
    })

    it('keeps a guild that turned it off off', async () => {
        const other = '444444444444444444'
        findGuildSettings.mockResolvedValue({ transitionFade: false })

        isTransitionFadeEnabled(other)
        await Promise.resolve()
        await Promise.resolve()

        expect(isTransitionFadeEnabled(other)).toBe(false)
    })

    it('caches nothing when the read fails, so the next track retries', async () => {
        const other = '666666666666666666'
        findGuildSettings.mockRejectedValueOnce(new Error('db down'))
        findGuildSettings.mockResolvedValueOnce({ transitionFade: false })

        isTransitionFadeEnabled(other)
        await Promise.resolve()
        await Promise.resolve()
        expect(isTransitionFadeEnabled(other)).toBe(false)
        await Promise.resolve()
        await Promise.resolve()

        expect(findGuildSettings).toHaveBeenCalledTimes(2)
        expect(isTransitionFadeEnabled(other)).toBe(false)
        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'transition fade setting read failed',
                data: { guildId: other },
            }),
        )
    })

    it('reads each guild setting only once at a time', () => {
        const other = '555555555555555555'
        findGuildSettings.mockReturnValue(new Promise(() => undefined))

        isTransitionFadeEnabled(other)
        isTransitionFadeEnabled(other)

        expect(findGuildSettings).toHaveBeenCalledTimes(1)
    })

    it('is off everywhere when TRANSITION_FADE_ENABLED is false', () => {
        process.env.TRANSITION_FADE_ENABLED = 'false'

        expect(isTransitionFadeEnabled(GUILD)).toBe(false)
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

        startTransitionFade(partial<GuildQueue>(queue))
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
        startTransitionFade(partial<GuildQueue>(queue))

        queue.node.setVolume(50)
        reapplyTransitionFade(partial<GuildQueue>(queue))
        state.current = 60_000
        jest.advanceTimersByTime(FADE_TICK_MS)

        expect(setVolume).toHaveBeenLastCalledWith(50)
    })

    it('keeps a volume set from the web player mid-track', () => {
        clearChosenVolumes()
        const { queue, setVolume, state } = fakeQueue()
        startTransitionFade(partial<GuildQueue>(queue))
        state.current = 60_000
        jest.advanceTimersByTime(FADE_TICK_MS)
        expect(setVolume).toHaveBeenLastCalledWith(80)

        // Before: only node.setVolume, and the next tick wrote 80 back.
        setChosenVolume(partial<GuildQueue>(queue), 30)
        jest.advanceTimersByTime(FADE_TICK_MS * 3)

        expect(setVolume).toHaveBeenLastCalledWith(30)
        expect(chosenVolume(GUILD)).toBe(30)
        clearChosenVolumes()
    })

    it('keeps the chosen volume although the ramp writes the cache', () => {
        const { queue, setVolume, state } = fakeQueue()
        startTransitionFade(partial<GuildQueue>(queue))
        expect(queue.filters._lastFiltersCache.volume).toBe(0)

        state.current = 60_000
        jest.advanceTimersByTime(FADE_TICK_MS)

        expect(setVolume).toHaveBeenLastCalledWith(80)
    })

    it('waits for the timestamp instead of staying silent', () => {
        const { queue, setVolume, state } = fakeQueue({ current: null })
        startTransitionFade(partial<GuildQueue>(queue))

        jest.advanceTimersByTime(FADE_TICK_MS * 2)
        expect(setVolume).toHaveBeenLastCalledWith(0)
        expect(jest.getTimerCount()).toBe(1)

        state.current = 60_000
        jest.advanceTimersByTime(FADE_TICK_MS)
        expect(setVolume).toHaveBeenLastCalledWith(80)
    })

    it('puts the chosen volume back when a step throws', () => {
        const { queue, setVolume } = fakeQueue()
        startTransitionFade(partial<GuildQueue>(queue))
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
        startTransitionFade(partial<GuildQueue>(queue))
        queue.currentTrack = null

        jest.advanceTimersByTime(FADE_TICK_MS * 3)

        expect(setVolume).toHaveBeenCalledTimes(2)
        expect(setVolume).toHaveBeenLastCalledWith(80)
        expect(jest.getTimerCount()).toBe(0)
    })

    it('stops once the queue is deleted', () => {
        const { queue, setVolume } = fakeQueue()
        startTransitionFade(partial<GuildQueue>(queue))
        queue.deleted = true

        jest.advanceTimersByTime(FADE_TICK_MS * 3)

        expect(setVolume).toHaveBeenCalledTimes(1)
        expect(jest.getTimerCount()).toBe(0)
    })

    it('replaces the previous ramp when the next track starts', () => {
        const first = fakeQueue()
        const second = fakeQueue()
        startTransitionFade(partial(first.queue))
        startTransitionFade(partial(second.queue))

        jest.advanceTimersByTime(FADE_TICK_MS)

        expect(jest.getTimerCount()).toBe(1)
        expect(first.setVolume).toHaveBeenCalledTimes(1)
        expect(second.setVolume).toHaveBeenCalledTimes(2)
    })

    it('applies a /volume change mid-fade at once', () => {
        const { queue, setVolume, state } = fakeQueue()
        startTransitionFade(partial<GuildQueue>(queue))
        state.current = FADE_IN_MS / 2
        queue.node.setVolume(100)

        reapplyTransitionFade(partial<GuildQueue>(queue))

        expect(setVolume).toHaveBeenLastCalledWith(50)
    })

    it('leaves the volume alone without a running fade', () => {
        const { queue, setVolume } = fakeQueue()

        reapplyTransitionFade(partial<GuildQueue>(queue))

        expect(setVolume).not.toHaveBeenCalled()
    })

    it('does nothing for a guild that turned it off', () => {
        setTransitionFadePreference(GUILD, false)
        const { queue, setVolume } = fakeQueue()

        startTransitionFade(partial<GuildQueue>(queue))
        jest.advanceTimersByTime(FADE_TICK_MS * 3)

        expect(setVolume).not.toHaveBeenCalled()
    })
})
