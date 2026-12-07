import { describe, expect, it } from '@jest/globals'

import { TimeoutError, mapWithConcurrency, withTimeout } from './async'

describe('withTimeout', () => {
    it('resolves with the value when the promise settles before the deadline', async () => {
        await expect(
            withTimeout(Promise.resolve('ok'), 1000, 'fast'),
        ).resolves.toBe('ok')
    })

    it('rejects with a TimeoutError when the deadline fires first', async () => {
        const slow = new Promise<string>((resolve) => {
            setTimeout(() => resolve('late'), 200)
        })

        await expect(withTimeout(slow, 10, 'slow-op')).rejects.toBeInstanceOf(
            TimeoutError,
        )
    })

    it('carries the label and timeoutMs on the TimeoutError', async () => {
        const never = new Promise<void>(() => {})

        const error = await withTimeout(never, 15, 'tier-2').catch(
            (e: unknown) => e,
        )

        expect(error).toBeInstanceOf(TimeoutError)
        expect((error as TimeoutError).label).toBe('tier-2')
        expect((error as TimeoutError).timeoutMs).toBe(15)
        expect((error as TimeoutError).message).toContain('tier-2')
        expect((error as TimeoutError).message).toContain('15ms')
    })

    it('propagates the original rejection rather than masking it as a timeout', async () => {
        const boom = Promise.reject(new Error('boom'))

        await expect(withTimeout(boom, 1000, 'fails-fast')).rejects.toThrow(
            'boom',
        )
    })
})

describe('mapWithConcurrency', () => {
    it('keeps input order regardless of completion order', async () => {
        const out = await mapWithConcurrency([30, 1, 10], 3, async (ms) => {
            await new Promise((r) => setTimeout(r, ms))
            return ms
        })
        expect(out).toEqual([30, 1, 10])
    })

    it('never runs more than `limit` calls at once', async () => {
        let active = 0
        let peak = 0
        await mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async () => {
            active++
            peak = Math.max(peak, active)
            await new Promise((r) => setTimeout(r, 5))
            active--
        })
        expect(peak).toBe(2)
    })

    it('returns an empty array for no items', async () => {
        await expect(mapWithConcurrency([], 3, async () => 1)).resolves.toEqual(
            [],
        )
    })

    it('rejects when fn rejects', async () => {
        await expect(
            mapWithConcurrency([1], 1, async () => {
                throw new Error('boom')
            }),
        ).rejects.toThrow('boom')
    })

    it('leaves `skipped` in slots not started once the signal aborts', async () => {
        const controller = new AbortController()
        const out = await mapWithConcurrency(
            [1, 2, 3],
            1,
            async (n) => {
                controller.abort()
                return n
            },
            { signal: controller.signal, skipped: null },
        )
        expect(out).toEqual([1, null, null])
    })
})
