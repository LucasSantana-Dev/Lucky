import { partial } from '../../../tests/utils/partial.js'
import { runAsPlayProbe } from './probeContext'
import {
    noteSearchComplete,
    noteQueueAdd,
    timePlayAttempt,
} from './playStageTiming'

const mockObserve = jest.fn()
jest.mock('../../utils/monitoring/prometheus', () => ({
    playStageSeconds: { observe: (...args: unknown[]) => mockObserve(...args) },
}))

describe('play attempt timing', () => {
    const track = partial({ title: 'Song' })

    beforeEach(() => {
        mockObserve.mockReset()
        jest.useFakeTimers()
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    it('isolates simultaneous attempts sharing a Track and ends failures before insertion', async () => {
        const failure = new Error('connect')
        const first = timePlayAttempt(async () => {
            noteSearchComplete(track)
            await Promise.resolve()
            jest.advanceTimersByTime(200)
            noteQueueAdd(track)
        })
        const second = timePlayAttempt(async () => {
            noteSearchComplete(track)
            await Promise.resolve()
            jest.advanceTimersByTime(100)
            throw failure
        })
        await expect(second).rejects.toBe(failure)
        await first
        expect(mockObserve.mock.calls).toEqual([
            [{ stage: 'search', outcome: 'ok' }, 0],
            [{ stage: 'search', outcome: 'ok' }, 0],
            [{ stage: 'queue_connect', outcome: 'ok' }, 0.2],
            [{ stage: 'queue_connect', outcome: 'fail' }, 0.3],
        ])
    })

    it('does not infer insertion on return or count a delayed add', async () => {
        let release!: () => void
        const gate = new Promise<void>((resolve) => {
            release = resolve
        })
        await timePlayAttempt(async () => {
            noteSearchComplete(track)
            void gate.then(() => noteQueueAdd(track))
        })
        release()
        await gate
        expect(mockObserve.mock.calls).toEqual([
            [{ stage: 'search', outcome: 'ok' }, 0],
        ])
    })

    it('excludes synthetic probes', async () => {
        await runAsPlayProbe(() =>
            timePlayAttempt(async () => {
                noteSearchComplete(track)
                noteQueueAdd(track)
            }),
        )
        expect(mockObserve).not.toHaveBeenCalled()
    })

    it('keeps the player result when the collector throws', async () => {
        mockObserve.mockImplementation(() => {
            throw new Error('collector unavailable')
        })
        const result = timePlayAttempt(async () => {
            noteSearchComplete(track)
            noteQueueAdd(track)
            return track
        })
        await expect(result).resolves.toBe(track)
    })
})
