import { partial } from '../../../tests/utils/partial.js'
const infoLog = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => infoLog(...args),
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    runWithLogContext: (_ctx: unknown, fn: () => unknown) => fn(),
}))
jest.mock('@lucky/shared/services', () => ({
    redisClient: { isHealthy: () => false, getClient: () => null },
}))

import {
    collectListenerIds,
    isoWeek,
    logListenerReach,
    reachKeys,
    recordListenerReach,
} from './listenerReach'

const INTERNAL = '1091067952599674980'
const EXTERNAL = '1288739680602427445'

function queue(
    guildId: string,
    people: string[],
    options: {
        playing?: boolean
        paused?: boolean
        bots?: string[]
        deaf?: string[]
    } = {},
) {
    const {
        playing = true,
        paused = false,
        bots = ['bot'],
        deaf = [],
    } = options
    const members = new Map<
        string,
        { user: { bot: boolean }; voice?: { deaf: boolean } }
    >()
    for (const id of people)
        members.set(id, {
            user: { bot: false },
            voice: { deaf: deaf.includes(id) },
        })
    for (const id of bots) members.set(id, { user: { bot: true } })
    return {
        guild: { id: guildId },
        channel: { members },
        node: { isPlaying: () => playing, isPaused: () => paused },
    }
}

function fakeRedis() {
    const sets = new Map<string, Set<string>>()
    return {
        sets,
        pfadd: jest.fn(async (key: string, ...ids: string[]) => {
            const set = sets.get(key) ?? new Set<string>()
            ids.forEach((id) => set.add(id))
            sets.set(key, set)
            return 1
        }),
        pfcount: jest.fn(async (key: string) => sets.get(key)?.size ?? 0),
        expire: jest.fn(async () => 1),
    }
}

describe('listenerReach', () => {
    const env = process.env
    beforeEach(() => {
        jest.clearAllMocks()
        process.env = { ...env }
        delete process.env.INTERNAL_GUILD_IDS
    })
    afterAll(() => {
        process.env = env
    })

    it('names ISO weeks in UTC, across a year change', () => {
        expect(isoWeek(Date.UTC(2026, 11, 13, 9))).toBe('2026-W50')
        expect(isoWeek(Date.UTC(2026, 11, 14, 0))).toBe('2026-W51')
        expect(isoWeek(Date.UTC(2027, 0, 1))).toBe('2026-W53')
        expect(reachKeys(Date.UTC(2026, 11, 13)).monthExternal).toBe(
            'bot:reach:listeners:2026-12:external',
        )
    })

    it('counts only people where a track is playing, owner servers apart', () => {
        const ids = collectListenerIds(
            [
                queue(EXTERNAL, ['a', 'b']),
                queue(INTERNAL, ['b', 'c']),
                queue('1', ['d'], { playing: false }),
                queue('2', ['e'], { paused: true }),
            ],
            new Set([INTERNAL]),
        )
        expect(ids.external.sort()).toEqual(['a', 'b'])
        expect(ids.all.sort()).toEqual(['a', 'b', 'c'])
    })

    it('leaves out people who deafened themselves or were deafened', () => {
        const ids = collectListenerIds(
            [queue(EXTERNAL, ['a', 'b'], { deaf: ['b'] })],
            new Set([INTERNAL]),
        )
        expect(ids.external).toEqual(['a'])
    })

    it('adds the same person once per week and logs the counts', async () => {
        const redis = fakeRedis()
        const now = Date.UTC(2026, 11, 13, 9)
        const src = {
            queues: () => [queue(EXTERNAL, ['a', 'b']), queue(INTERNAL, ['c'])],
        }
        await recordListenerReach(partial(src), now, redis)
        await recordListenerReach(
            partial({ queues: () => [queue(EXTERNAL, ['a'])] }),
            now + 60_000,
            redis,
        )
        expect(redis.expire).toHaveBeenCalled()
        await logListenerReach(now, redis)
        expect(infoLog).toHaveBeenCalledWith({
            message: 'Listener reach',
            data: {
                week: '2026-W50',
                month: '2026-12',
                weekExternal: 2,
                weekAll: 3,
                monthExternal: 2,
                monthAll: 3,
            },
        })
    })

    it('writes nothing when nobody is listening or Redis is down', async () => {
        const redis = fakeRedis()
        await recordListenerReach(
            partial({ queues: () => [queue(EXTERNAL, [])] }),
            Date.now(),
            redis,
        )
        expect(redis.pfadd).not.toHaveBeenCalled()
        await expect(
            recordListenerReach(partial({ queues: () => [] })),
        ).resolves.toBeUndefined()
        await expect(logListenerReach()).resolves.toBeUndefined()
        expect(infoLog).not.toHaveBeenCalled()
    })

    it('swallows a Redis failure', async () => {
        const redis = fakeRedis()
        redis.pfadd.mockRejectedValueOnce(new Error('down'))
        redis.pfcount.mockRejectedValueOnce(new Error('down'))
        await expect(
            recordListenerReach(
                partial({ queues: () => [queue(EXTERNAL, ['a'])] }),
                Date.now(),
                redis,
            ),
        ).resolves.toBeUndefined()
        await expect(
            logListenerReach(Date.now(), redis),
        ).resolves.toBeUndefined()
    })
})
