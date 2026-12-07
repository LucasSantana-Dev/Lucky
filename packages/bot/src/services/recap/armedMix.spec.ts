const store = new Map<string, string>()
const redis = {
    healthy: true,
    isHealthy: jest.fn((): boolean => redis.healthy),
    setex: jest.fn(async (key: string, _s: number, value: string) => {
        store.set(key, value)
        return true
    }),
    get: jest.fn(async (key: string) => store.get(key) ?? null),
    del: jest.fn(async (key: string) => store.delete(key)),
    exists: jest.fn(async (key: string) => store.has(key)),
    delIfValueMatches: jest.fn(async (key: string, value: string) => {
        if (store.get(key) !== value) return false
        store.delete(key)
        return true
    }),
}

jest.mock('@lucky/shared/services', () => ({ redisClient: redis }))

import {
    ARMED_MIX_TTL_MS,
    armMix,
    cancelArmedMix,
    hasArmedMix,
    resetArmedMixState,
    takeArmedMix,
} from './armedMix'

const NOW = Date.UTC(2026, 11, 20, 18)
const KEY = 'recap_mix_armed:g1:u1'

describe('armed recap mix', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        store.clear()
        redis.healthy = true
        resetArmedMixState()
    })

    it('keeps the arm in Redis for 48 h and returns when it ends', async () => {
        const until = await armMix(
            'g1',
            'u1',
            { scope: 'week', channelId: 'c1' },
            NOW,
        )
        expect(until).toBe(NOW + ARMED_MIX_TTL_MS)
        expect(redis.setex).toHaveBeenCalledWith(
            KEY,
            48 * 60 * 60,
            JSON.stringify({ scope: 'week', channelId: 'c1', armedAt: NOW }),
        )
        await expect(hasArmedMix('g1', 'u1', NOW)).resolves.toBe(true)
    })

    it('hands the mix out once', async () => {
        await armMix('g1', 'u1', { scope: 'year', channelId: null }, NOW)
        await expect(takeArmedMix('g1', 'u1', NOW)).resolves.toEqual({
            scope: 'year',
            channelId: null,
            armedAt: NOW,
        })
        await expect(takeArmedMix('g1', 'u1', NOW)).resolves.toBeNull()
    })

    it('survives a restart through Redis', async () => {
        await armMix('g1', 'u1', { scope: 'week', channelId: 'c1' }, NOW)
        resetArmedMixState()
        await expect(hasArmedMix('g1', 'u1', NOW)).resolves.toBe(true)
        await expect(takeArmedMix('g1', 'u1', NOW)).resolves.toMatchObject({
            scope: 'week',
        })
    })

    it('does not start it again from memory after another process took it', async () => {
        await armMix('g1', 'u1', { scope: 'week', channelId: 'c1' }, NOW)
        store.delete(KEY)
        await expect(takeArmedMix('g1', 'u1', NOW)).resolves.toBeNull()
    })

    it('loses the claim when the value changed between read and delete', async () => {
        await armMix('g1', 'u1', { scope: 'week', channelId: 'c1' }, NOW)
        redis.delIfValueMatches.mockResolvedValueOnce(false)
        await expect(takeArmedMix('g1', 'u1', NOW)).resolves.toBeNull()
    })

    it('puts a mix back without extending its 48 h', async () => {
        const later = NOW + 10 * 60 * 60 * 1000
        const until = await armMix(
            'g1',
            'u1',
            { scope: 'week', channelId: 'c1', armedAt: NOW },
            later,
        )
        expect(until).toBe(NOW + ARMED_MIX_TTL_MS)
        expect(redis.setex).toHaveBeenCalledWith(
            KEY,
            38 * 60 * 60,
            JSON.stringify({ scope: 'week', channelId: 'c1', armedAt: NOW }),
        )
    })

    it('does not put back a mix whose 48 h are over', async () => {
        await armMix(
            'g1',
            'u1',
            { scope: 'week', channelId: 'c1', armedAt: NOW },
            NOW + ARMED_MIX_TTL_MS,
        )
        expect(redis.setex).not.toHaveBeenCalled()
        await expect(
            hasArmedMix('g1', 'u1', NOW + ARMED_MIX_TTL_MS),
        ).resolves.toBe(false)
    })

    it('drops expired arms from memory on the next arm', async () => {
        redis.healthy = false
        await armMix('g1', 'u1', { scope: 'week', channelId: 'c1' }, NOW)
        await armMix(
            'g1',
            'u2',
            { scope: 'week', channelId: 'c1' },
            NOW + ARMED_MIX_TTL_MS,
        )
        redis.healthy = true
        // u1 expired and was pruned, so nothing is left to fall back on.
        await expect(takeArmedMix('g1', 'u1', NOW + 1)).resolves.toBeNull()
    })

    it('cancels the arm', async () => {
        await armMix('g1', 'u1', { scope: 'week', channelId: 'c1' }, NOW)
        await expect(cancelArmedMix('g1', 'u1', NOW)).resolves.toBe(true)
        await expect(hasArmedMix('g1', 'u1', NOW)).resolves.toBe(false)
        await expect(takeArmedMix('g1', 'u1', NOW)).resolves.toBeNull()
        await expect(cancelArmedMix('g1', 'u1', NOW)).resolves.toBe(false)
    })

    it('keeps each member and server apart', async () => {
        await armMix('g1', 'u1', { scope: 'week', channelId: 'c1' }, NOW)
        await expect(hasArmedMix('g1', 'u2', NOW)).resolves.toBe(false)
        await expect(hasArmedMix('g2', 'u1', NOW)).resolves.toBe(false)
    })

    describe('without Redis', () => {
        beforeEach(() => {
            redis.healthy = false
        })

        it('arms and hands out from memory', async () => {
            await armMix('g1', 'u1', { scope: 'week', channelId: 'c1' }, NOW)
            expect(redis.setex).not.toHaveBeenCalled()
            await expect(hasArmedMix('g1', 'u1', NOW)).resolves.toBe(true)
            await expect(takeArmedMix('g1', 'u1', NOW)).resolves.toMatchObject({
                scope: 'week',
                channelId: 'c1',
            })
            await expect(takeArmedMix('g1', 'u1', NOW)).resolves.toBeNull()
        })

        it('expires after 48 h', async () => {
            await armMix('g1', 'u1', { scope: 'week', channelId: 'c1' }, NOW)
            const later = NOW + ARMED_MIX_TTL_MS
            await expect(hasArmedMix('g1', 'u1', later)).resolves.toBe(false)
            await expect(takeArmedMix('g1', 'u1', later)).resolves.toBeNull()
        })

        it('uses a memory arm once Redis is back but never got it', async () => {
            await armMix('g1', 'u1', { scope: 'week', channelId: 'c1' }, NOW)
            redis.healthy = true
            await expect(takeArmedMix('g1', 'u1', NOW)).resolves.toMatchObject({
                scope: 'week',
            })
        })
    })
})
