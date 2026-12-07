jest.mock('@lucky/shared/services', () => ({
    redisClient: { isHealthy: () => false, getClient: () => null },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))

import { holdsActiveLease } from './handoverState'
import {
    ACTIVE_LEASE_KEY,
    ACTIVE_LEASE_TTL_MS,
    activeLeaseHolderId,
    ACTIVATION_MAX_WAIT_MS,
    VACANT_TAKEOVER_MS,
    claimActiveLease,
    isStandby,
    onActivation,
    onActivationRequested,
    releaseActiveLease,
    requestActivation,
    resetActiveLeaseForTests,
    whenActive,
} from './activeLease'

/** A one-key Redis with the two Lua scripts the lease runs. */
function fakeRedis() {
    const store = new Map<string, string>()
    return {
        store,
        set: jest.fn(
            async (key: string, value: string, _px: 'PX', _ttl: number) => {
                if (store.has(key)) return null
                store.set(key, value)
                return 'OK'
            },
        ),
        get: jest.fn(async (key: string) => store.get(key) ?? null),
        eval: jest.fn(
            async (
                script: string,
                _n: number,
                ...args: (string | number)[]
            ) => {
                const [key, value] = args as [string, string]
                if (store.get(key) !== value) return 0
                if (script.includes('DEL')) store.delete(key)
                return 1
            },
        ),
    }
}

const host = activeLeaseHolderId().split(':')[0]

describe('activeLease', () => {
    beforeEach(() => {
        jest.useFakeTimers()
    })
    afterEach(() => {
        resetActiveLeaseForTests()
        jest.useRealTimers()
    })

    it('is active at once when Redis is unavailable', async () => {
        resetActiveLeaseForTests(null)
        await expect(claimActiveLease()).resolves.toBe('active')
        await expect(whenActive()).resolves.toBeUndefined()
        expect(isStandby()).toBe(false)
    })

    it('takes a free lease with a TTL', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await expect(claimActiveLease()).resolves.toBe('active')
        expect(redis.store.get(ACTIVE_LEASE_KEY)).toBe(activeLeaseHolderId())
        expect(redis.set).toHaveBeenCalledWith(
            ACTIVE_LEASE_KEY,
            activeLeaseHolderId(),
            'PX',
            ACTIVE_LEASE_TTL_MS,
            'NX',
        )
    })

    it('waits as standby while a live bot holds it, even through a short gap in the lease', async () => {
        const redis = fakeRedis()
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        resetActiveLeaseForTests(redis)

        await expect(claimActiveLease()).resolves.toBe('standby')
        expect(isStandby()).toBe(true)
        let active = false
        void whenActive().then(() => {
            active = true
        })

        // Evicted, then taken back by the live bot at its next renewal.
        redis.store.delete(ACTIVE_LEASE_KEY)
        await jest.advanceTimersByTimeAsync(5_000)
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        await jest.advanceTimersByTimeAsync(60_000)
        expect(active).toBe(false)
        expect(isStandby()).toBe(true)
    })

    it('takes over on its own once the lease stayed free past the takeover wait', async () => {
        const redis = fakeRedis()
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        let active = false
        void whenActive().then(() => {
            active = true
        })

        redis.store.delete(ACTIVE_LEASE_KEY)
        await jest.advanceTimersByTimeAsync(VACANT_TAKEOVER_MS - 2_000)
        expect(active).toBe(false)
        await jest.advanceTimersByTimeAsync(4_000)
        expect(active).toBe(true)
        expect(redis.store.get(ACTIVE_LEASE_KEY)).toBe(activeLeaseHolderId())
    })

    it('takes over when asked, once the old bot released the lease', async () => {
        const redis = fakeRedis()
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        let active = false
        void whenActive().then(() => {
            active = true
        })

        expect(requestActivation()).toBe(true)
        expect(requestActivation()).toBe(false)
        await jest.advanceTimersByTimeAsync(1_000)
        expect(active).toBe(false)

        redis.store.delete(ACTIVE_LEASE_KEY)
        await jest.advanceTimersByTimeAsync(300)
        expect(active).toBe(true)
        expect(redis.store.get(ACTIVE_LEASE_KEY)).toBe(activeLeaseHolderId())
    })

    it('stays standby after the wait while another bot still holds the lease', async () => {
        const redis = fakeRedis()
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        let active = false
        void whenActive().then(() => {
            active = true
        })

        requestActivation()
        await jest.advanceTimersByTimeAsync(ACTIVATION_MAX_WAIT_MS + 500)
        expect(active).toBe(false)
        expect(isStandby()).toBe(true)

        // Once the old bot finally lets go, the standby takes it.
        redis.store.delete(ACTIVE_LEASE_KEY)
        await jest.advanceTimersByTimeAsync(300)
        expect(active).toBe(true)
    })

    it('takes over a lease a crashed bot left once it expires', async () => {
        const redis = fakeRedis()
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        resetActiveLeaseForTests(redis)
        await claimActiveLease()

        requestActivation()
        await jest.advanceTimersByTimeAsync(ACTIVE_LEASE_TTL_MS)
        redis.store.delete(ACTIVE_LEASE_KEY) // the TTL ran out
        await jest.advanceTimersByTimeAsync(300)
        expect(isStandby()).toBe(false)
        expect(holdsActiveLease()).toBe(true)
    })

    it('ignores an activation request on the active bot', async () => {
        resetActiveLeaseForTests(fakeRedis())
        await claimActiveLease()
        expect(requestActivation()).toBe(false)
    })

    it('treats a lease of its own container (a docker restart) as its own', async () => {
        const redis = fakeRedis()
        redis.store.set(ACTIVE_LEASE_KEY, `${host}:999:dead`)
        resetActiveLeaseForTests(redis)

        await expect(claimActiveLease()).resolves.toBe('active')
        expect(redis.store.get(ACTIVE_LEASE_KEY)).toBe(activeLeaseHolderId())
    })

    it('stays standby when another process wins its own container lease back', async () => {
        const redis = fakeRedis()
        redis.store.set(ACTIVE_LEASE_KEY, `${host}:999:dead`)
        redis.set
            .mockResolvedValueOnce(null)
            .mockImplementationOnce(async (key: string) => {
                redis.store.set(key, 'other-container:1:abcd')
                return null
            })
        resetActiveLeaseForTests(redis)

        await expect(claimActiveLease()).resolves.toBe('standby')
    })

    it('is active when the lease write fails, without claiming the lease', async () => {
        const redis = fakeRedis()
        redis.set.mockRejectedValueOnce(new Error('down'))
        resetActiveLeaseForTests(redis)
        await expect(claimActiveLease()).resolves.toBe('active')
        expect(holdsActiveLease()).toBe(false)
    })

    it('reports the lease as held only while it renews it', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        expect(holdsActiveLease()).toBe(true)

        redis.eval.mockRejectedValueOnce(new Error('down'))
        await jest.advanceTimersByTimeAsync(5_000)
        expect(holdsActiveLease()).toBe(false)

        await jest.advanceTimersByTimeAsync(5_000)
        expect(holdsActiveLease()).toBe(true)
    })

    it('a renewal that lost the race to an older one of its own still holds the lease', async () => {
        const { warnLog } = jest.requireMock('@lucky/shared/utils') as {
            warnLog: jest.Mock
        }
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        warnLog.mockClear()

        // The key expired during a Redis stall; the queued renewal reads it
        // gone, then an older queued one takes it back before this one's SET.
        redis.store.delete(ACTIVE_LEASE_KEY)
        redis.set.mockImplementationOnce(async (key: string, value: string) => {
            redis.store.set(key, value)
            return null
        })
        await jest.advanceTimersByTimeAsync(5_000)

        expect(holdsActiveLease()).toBe(true)
        expect(warnLog).not.toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('another bot holds'),
            }),
        )
    })

    it('still warns when another bot really holds the lease', async () => {
        const { warnLog } = jest.requireMock('@lucky/shared/utils') as {
            warnLog: jest.Mock
        }
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        warnLog.mockClear()

        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        await jest.advanceTimersByTimeAsync(5_000)

        expect(holdsActiveLease()).toBe(false)
        expect(warnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('another bot holds'),
            }),
        )
    })

    it('does not take the lease back when a renewal finishes after the release', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        redis.store.delete(ACTIVE_LEASE_KEY)
        let finishRenewal: (value: 0 | 1) => void = () => {}
        redis.eval.mockImplementationOnce(
            () =>
                new Promise<0 | 1>((resolve) => {
                    finishRenewal = resolve
                }),
        )

        await jest.advanceTimersByTimeAsync(5_000)
        await releaseActiveLease()
        finishRenewal(0)
        await jest.advanceTimersByTimeAsync(0)
        expect(redis.store.has(ACTIVE_LEASE_KEY)).toBe(false)
        expect(holdsActiveLease()).toBe(false)
    })

    it('claims the lease again on a later boot after a release', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        await releaseActiveLease()
        expect(redis.store.has(ACTIVE_LEASE_KEY)).toBe(false)

        await expect(claimActiveLease()).resolves.toBe('active')
        expect(redis.store.get(ACTIVE_LEASE_KEY)).toBe(activeLeaseHolderId())
    })

    it('renews its own lease and releases only its own', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()

        await jest.advanceTimersByTimeAsync(5_000)
        expect(redis.eval).toHaveBeenCalledWith(
            expect.stringContaining('PEXPIRE'),
            1,
            ACTIVE_LEASE_KEY,
            activeLeaseHolderId(),
            ACTIVE_LEASE_TTL_MS,
        )

        await releaseActiveLease()
        expect(redis.store.has(ACTIVE_LEASE_KEY)).toBe(false)
    })

    it('does not delete a lease another bot took over', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')

        await releaseActiveLease()
        expect(redis.store.get(ACTIVE_LEASE_KEY)).toBe('other-container:1:abcd')
    })

    it('takes back a lease that expired during a Redis blip', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        redis.store.delete(ACTIVE_LEASE_KEY)

        await jest.advanceTimersByTimeAsync(5_000)
        expect(redis.store.get(ACTIVE_LEASE_KEY)).toBe(activeLeaseHolderId())
    })

    it('is active without the lease when Redis is not healthy', async () => {
        resetActiveLeaseForTests()
        await expect(claimActiveLease()).resolves.toBe('active')
        expect(holdsActiveLease()).toBe(false)
    })

    it('takes a lease freed between its write and its read', async () => {
        const redis = fakeRedis()
        redis.set.mockResolvedValueOnce(null)
        resetActiveLeaseForTests(redis)
        await expect(claimActiveLease()).resolves.toBe('active')
        expect(redis.store.get(ACTIVE_LEASE_KEY)).toBe(activeLeaseHolderId())
    })

    it('runs activation hooks at once on an active bot, and every hook on a takeover', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        const now = jest.fn()
        onActivation(now)
        expect(now).toHaveBeenCalledTimes(1)

        const other = fakeRedis()
        other.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        resetActiveLeaseForTests(other)
        await claimActiveLease()
        const later = jest.fn()
        onActivation(() => {
            throw new Error('hook')
        })
        onActivation(later)
        requestActivation()
        other.store.delete(ACTIVE_LEASE_KEY)
        await jest.advanceTimersByTimeAsync(300)
        expect(later).toHaveBeenCalledTimes(1)
    })

    it('runs activation request hooks when the deploy asks, before the lease is free', async () => {
        const redis = fakeRedis()
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        const requested = jest.fn()
        const taken = jest.fn()
        onActivationRequested(() => {
            throw new Error('hook')
        })
        onActivationRequested(requested)
        onActivation(taken)

        requestActivation()
        expect(requested).toHaveBeenCalledTimes(1)
        expect(taken).not.toHaveBeenCalled()

        redis.store.delete(ACTIVE_LEASE_KEY)
        await jest.advanceTimersByTimeAsync(300)
        expect(taken).toHaveBeenCalledTimes(1)
        expect(requested).toHaveBeenCalledTimes(1)
    })

    it('takes over once the wait is over when Redis keeps failing', async () => {
        const redis = fakeRedis()
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        redis.set.mockRejectedValue(new Error('down'))
        redis.get.mockRejectedValue(new Error('down'))

        requestActivation()
        await jest.advanceTimersByTimeAsync(1_000)
        expect(isStandby()).toBe(true)
        await jest.advanceTimersByTimeAsync(ACTIVATION_MAX_WAIT_MS)
        expect(isStandby()).toBe(false)
        expect(holdsActiveLease()).toBe(false)
    })

    it('stops reporting the lease as held when another bot holds it', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')

        await jest.advanceTimersByTimeAsync(5_000)
        expect(holdsActiveLease()).toBe(false)
        expect(isStandby()).toBe(false)
    })

    it('gives back a lease a renewal took after the release', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        redis.store.delete(ACTIVE_LEASE_KEY)
        let finishSet: (value: 'OK' | null) => void = () => {}
        redis.set.mockImplementationOnce(
            (key: string, value: string) =>
                new Promise<'OK' | null>((resolve) => {
                    finishSet = (result) => {
                        redis.store.set(key, value)
                        resolve(result)
                    }
                }),
        )

        await jest.advanceTimersByTimeAsync(5_000)
        await releaseActiveLease()
        finishSet('OK')
        await jest.advanceTimersByTimeAsync(0)
        expect(redis.store.has(ACTIVE_LEASE_KEY)).toBe(false)
    })

    it('keeps watching when the vacancy read fails', async () => {
        const redis = fakeRedis()
        redis.store.set(ACTIVE_LEASE_KEY, 'other-container:1:abcd')
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        redis.store.delete(ACTIVE_LEASE_KEY)
        redis.get.mockRejectedValueOnce(new Error('down'))

        await jest.advanceTimersByTimeAsync(1_000)
        expect(isStandby()).toBe(true)
        await jest.advanceTimersByTimeAsync(VACANT_TAKEOVER_MS + 2_000)
        expect(isStandby()).toBe(false)
    })

    it('logs and moves on when the release fails', async () => {
        const redis = fakeRedis()
        resetActiveLeaseForTests(redis)
        await claimActiveLease()
        redis.eval.mockRejectedValueOnce(new Error('down'))

        await expect(releaseActiveLease()).resolves.toBeUndefined()
        expect(holdsActiveLease()).toBe(false)
        const { warnLog } = jest.requireMock('@lucky/shared/utils') as {
            warnLog: jest.Mock
        }
        expect(warnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Handover: could not release the lease',
            }),
        )
    })
})
