import { partial } from '../../../tests/utils/partial.js'
import {
    closePlayStartWatch,
    openPlayStartWatch,
    settlePlayStartWatch,
    waitForPlayStartOutcome,
} from './playStartWatch'

const mockObserve = jest.fn()
jest.mock('../../utils/monitoring/prometheus', () => ({
    playStageSeconds: { observe: (...args: unknown[]) => mockObserve(...args) },
}))

const track = (id: string) => partial({ id })

describe('playStartWatch', () => {
    afterEach(() => {
        jest.useRealTimers()
        mockObserve.mockReset()
    })

    it('settles the watch for the same guild and track', async () => {
        const watch = openPlayStartWatch('g1', track('t1'))

        expect(settlePlayStartWatch('g1', track('t1'), 'recovered')).toBe(true)
        await expect(watch.settled).resolves.toBe('recovered')
        closePlayStartWatch(watch)
    })

    it('does not match another guild, another track or no track', () => {
        const watch = openPlayStartWatch('g1', track('t1'))

        expect(settlePlayStartWatch('g2', track('t1'), 'gave_up')).toBe(false)
        expect(settlePlayStartWatch('g1', track('t2'), 'gave_up')).toBe(false)
        expect(settlePlayStartWatch('g1', null, 'gave_up')).toBe(false)
        closePlayStartWatch(watch)
    })

    it('follows a track update from a later search arm', () => {
        const watch = openPlayStartWatch('g1', track('t1'))
        watch.track = track('t2')

        expect(settlePlayStartWatch('g1', track('t2'), 'gave_up')).toBe(true)
        closePlayStartWatch(watch)
    })

    it('is gone after close, and closing an old watch keeps a newer one', () => {
        const first = openPlayStartWatch('g1', track('t1'))
        const second = openPlayStartWatch('g1', track('t1'))

        closePlayStartWatch(first)
        expect(settlePlayStartWatch('g1', track('t1'), 'gave_up')).toBe(true)

        closePlayStartWatch(second)
        expect(settlePlayStartWatch('g1', track('t1'), 'gave_up')).toBe(false)
    })

    it.each(['recovered', 'gave_up', 'timeout'] as const)(
        'measures only the remaining wait until %s and ignores late signals',
        async (outcome) => {
            jest.useFakeTimers()
            const watch = openPlayStartWatch('g1', track('t1'))
            jest.advanceTimersByTime(500)
            const pending = waitForPlayStartOutcome(watch, 15000)
            const elapsed = outcome === 'timeout' ? 15000 : 200
            jest.advanceTimersByTime(elapsed)
            if (outcome !== 'timeout')
                settlePlayStartWatch('g1', watch.track, outcome)
            await expect(pending).resolves.toBe(outcome)
            settlePlayStartWatch('g1', watch.track, 'gave_up')
            closePlayStartWatch(watch)
            expect(jest.getTimerCount()).toBe(0)
            expect(mockObserve.mock.calls).toEqual([
                [{ stage: 'recovery_wait', outcome }, elapsed / 1000],
            ])
        },
    )

    it('times out when recovery never reports', async () => {
        jest.useFakeTimers()
        const watch = openPlayStartWatch('g1', track('t1'))

        const pending = waitForPlayStartOutcome(watch, 15_000)
        jest.advanceTimersByTime(15_000)

        await expect(pending).resolves.toBe('timeout')
        closePlayStartWatch(watch)
    })
})
