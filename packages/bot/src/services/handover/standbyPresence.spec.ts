jest.mock('@lucky/shared/services', () => ({
    redisClient: { isHealthy: () => false, getClient: () => null },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))

import {
    STANDBY_PRESENCE_KEY,
    STANDBY_PRESENCE_TTL_MS,
    isStandbyPresent,
    resetStandbyPresenceForTests,
    startStandbyPresence,
    stopStandbyPresence,
} from './standbyPresence'

function fakeRedis() {
    const store = new Map<string, string>()
    return {
        store,
        set: jest.fn(async (key: string, value: string) => {
            store.set(key, value)
            return 'OK'
        }),
        get: jest.fn(async (key: string) => store.get(key) ?? null),
        eval: jest.fn(
            async (_s: string, _n: number, ...args: (string | number)[]) => {
                const [key, value] = args as [string, string]
                if (store.get(key) !== value) return 0
                store.delete(key)
                return 1
            },
        ),
    }
}

describe('standbyPresence', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => {
        resetStandbyPresenceForTests()
        jest.useRealTimers()
    })

    it('writes the key with a TTL and renews it while waiting', async () => {
        const redis = fakeRedis()
        resetStandbyPresenceForTests(redis)
        await startStandbyPresence('holder-a')
        expect(redis.set).toHaveBeenCalledWith(
            STANDBY_PRESENCE_KEY,
            'holder-a',
            'PX',
            STANDBY_PRESENCE_TTL_MS,
        )
        await expect(isStandbyPresent()).resolves.toBe(true)
        jest.advanceTimersByTime(5_000)
        expect(redis.set).toHaveBeenCalledTimes(2)
    })

    it('removes its own key when it stops, and stops renewing', async () => {
        const redis = fakeRedis()
        resetStandbyPresenceForTests(redis)
        await startStandbyPresence('holder-a')
        await stopStandbyPresence()
        expect(redis.store.has(STANDBY_PRESENCE_KEY)).toBe(false)
        jest.advanceTimersByTime(10_000)
        expect(redis.set).toHaveBeenCalledTimes(1)
        await expect(isStandbyPresent()).resolves.toBe(false)
    })

    it('leaves a key another standby wrote', async () => {
        const redis = fakeRedis()
        resetStandbyPresenceForTests(redis)
        await startStandbyPresence('holder-a')
        redis.store.set(STANDBY_PRESENCE_KEY, 'holder-b')
        await stopStandbyPresence()
        expect(redis.store.get(STANDBY_PRESENCE_KEY)).toBe('holder-b')
    })

    it('reads no standby without Redis or when the read fails', async () => {
        resetStandbyPresenceForTests(null)
        await expect(isStandbyPresent()).resolves.toBe(false)
        const redis = fakeRedis()
        redis.get.mockRejectedValueOnce(new Error('down'))
        resetStandbyPresenceForTests(redis)
        await expect(isStandbyPresent()).resolves.toBe(false)
    })
})
