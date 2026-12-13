import {
    REFILL_RETRY_GRACE_MS,
    isRefillPending,
    markRefillSettled,
    markRefillStarted,
    resetRefillInFlight,
} from './refillInFlight'

describe('refillInFlight', () => {
    afterEach(() => resetRefillInFlight())

    it('is pending only while a refill runs for that guild', () => {
        expect(isRefillPending('g1')).toBe(false)
        markRefillStarted('g1')
        expect(isRefillPending('g1')).toBe(true)
        expect(isRefillPending('g2')).toBe(false)
        markRefillSettled('g1', true)
        expect(isRefillPending('g1')).toBe(false)
    })

    it('stays pending until every queued refill settles', () => {
        markRefillStarted('g1')
        markRefillStarted('g1')
        markRefillSettled('g1', true)
        expect(isRefillPending('g1')).toBe(true)
        markRefillSettled('g1', true)
        expect(isRefillPending('g1')).toBe(false)
    })

    it('covers the retry after a failed refill, then lets go', () => {
        markRefillStarted('g1')
        markRefillSettled('g1', false, 1_000)
        expect(isRefillPending('g1', 1_000 + REFILL_RETRY_GRACE_MS)).toBe(true)
        expect(isRefillPending('g1', 1_000 + REFILL_RETRY_GRACE_MS + 1)).toBe(
            false,
        )
    })

    it('a success clears an earlier failure', () => {
        markRefillStarted('g1')
        markRefillSettled('g1', false, 1_000)
        markRefillStarted('g1')
        markRefillSettled('g1', true, 2_000)
        expect(isRefillPending('g1', 2_001)).toBe(false)
    })
})
