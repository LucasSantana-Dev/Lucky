jest.mock('@lucky/shared/services', () => ({
    redisClient: { isHealthy: () => false, getClient: () => null },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))

import {
    ACTIVE_LEASE_KEY,
    ACTIVE_LEASE_TTL_MS,
    activeLeaseHolderId,
    ACTIVATION_MAX_WAIT_MS,
    VACANT_TAKEOVER_MS,
    claimActiveLease,
    isStandby,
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

const host = process.env.HOSTNAME ?? 'local'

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

    it('takes over when asked even if a crashed bot left its lease', async () => {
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
        expect(active).toBe(true)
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

    it('is active when reading the lease fails', async () => {
        const redis = fakeRedis()
        redis.set.mockRejectedValueOnce(new Error('down'))
        resetActiveLeaseForTests(redis)
        await expect(claimActiveLease()).resolves.toBe('active')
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
})
