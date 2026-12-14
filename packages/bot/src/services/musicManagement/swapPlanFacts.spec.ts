jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))
jest.mock('../../bot/clientStore', () => ({ getStoredClient: jest.fn() }))
jest.mock('./internalGuilds', () => ({ getInternalGuildIds: () => new Set() }))

import { getPrismaClient } from '@lucky/shared/utils'
import { resetOwnerAdminGuildsForTests } from './ownerAdminGuilds'
import { getStoredClient } from '../../bot/clientStore'
import {
    currentSwapPlan,
    factsForQueue,
    resetSwapPlanCacheForTests,
    startOfUtcDay,
    swapPlanForScrape,
} from './swapPlanFacts'

const DAY = 24 * 60 * 60_000
const NOW = Date.UTC(2026, 11, 6, 3, 0, 0)

describe('factsForQueue', () => {
    const findFirst = jest.fn()
    beforeEach(() => {
        jest.clearAllMocks()
        resetSwapPlanCacheForTests()
        ;(getPrismaClient as jest.Mock).mockReturnValue({
            trackHistory: { findFirst },
        })
        findFirst.mockResolvedValue(null)
    })

    const queue = (overrides: Record<string, unknown> = {}) => ({
        guild: { id: 'g1' },
        currentTrack: { durationMS: 200_000, metadata: {} },
        node: { playbackTime: 50_000 },
        channel: {
            members: {
                filter: (fn: (m: { user: { bot: boolean } }) => boolean) => ({
                    size: [
                        { user: { bot: false } },
                        { user: { bot: true } },
                    ].filter(fn).length,
                }),
            },
        },
        ...overrides,
    })

    it('reads humans, time left, who asked and the stage', async () => {
        findFirst
            .mockResolvedValueOnce({
                playedAt: new Date(startOfUtcDay(NOW) - DAY),
            })
            .mockResolvedValueOnce(null)
        await expect(factsForQueue(queue(), new Set(), NOW)).resolves.toEqual({
            guildId: 'g1',
            internal: false,
            humans: 1,
            requestedByHuman: true,
            remainingMs: 150_000,
            priorPlayDays: 1,
            lastPriorPlayAt: startOfUtcDay(NOW) - DAY,
        })
    })

    it('marks an autoplay track and an unknown length', async () => {
        const facts = await factsForQueue(
            queue({
                currentTrack: { durationMS: 0, metadata: { isAutoplay: true } },
            }),
            new Set(),
            NOW,
        )
        expect(facts).toMatchObject({
            requestedByHuman: false,
            remainingMs: null,
        })
    })

    it("skips the history query for the owner's servers", async () => {
        const facts = await factsForQueue(queue(), new Set(['g1']), NOW)
        expect(findFirst).not.toHaveBeenCalled()
        expect(facts?.internal).toBe(true)
    })

    describe("the owner's admin servers", () => {
        const OWNER = '222222222222222222'
        const saved = process.env.DEVELOPER_USER_IDS
        const admin = (isAdmin: boolean) => ({
            members: {
                cache: {
                    get: (id: string) =>
                        id === OWNER
                            ? { permissions: { has: () => isAdmin } }
                            : undefined,
                },
            },
        })
        beforeEach(() => {
            process.env.DEVELOPER_USER_IDS = OWNER
            resetOwnerAdminGuildsForTests()
        })
        afterEach(() => {
            if (saved === undefined) delete process.env.DEVELOPER_USER_IDS
            else process.env.DEVELOPER_USER_IDS = saved
        })

        it('counts a server the owner owns as internal', async () => {
            const facts = await factsForQueue(
                queue({ guild: { id: 'g1', ownerId: OWNER } }),
                new Set(),
                NOW,
            )
            expect(findFirst).not.toHaveBeenCalled()
            expect(facts?.internal).toBe(true)
        })

        it('counts a server where the owner is admin as internal', async () => {
            const facts = await factsForQueue(
                queue({ guild: { id: 'g1', ...admin(true) } }),
                new Set(),
                NOW,
            )
            expect(facts?.internal).toBe(true)
        })

        it('leaves a server where the owner is not admin external', async () => {
            const facts = await factsForQueue(
                queue({ guild: { id: 'g1', ...admin(false) } }),
                new Set(),
                NOW,
            )
            expect(facts?.internal).toBe(false)
            expect(findFirst).toHaveBeenCalled()
        })

        it('leaves every server external without DEVELOPER_USER_IDS', async () => {
            delete process.env.DEVELOPER_USER_IDS
            const facts = await factsForQueue(
                queue({ guild: { id: 'g1', ownerId: OWNER, ...admin(true) } }),
                new Set(),
                NOW,
            )
            expect(facts?.internal).toBe(false)
        })
    })

    it('caches the stage per guild within a UTC day', async () => {
        await factsForQueue(queue(), new Set(), NOW)
        await factsForQueue(queue(), new Set(), NOW + 60_000)
        expect(findFirst).toHaveBeenCalledTimes(1)
    })

    it('keeps the stage for the whole UTC day, past the old 10 min TTL', async () => {
        await factsForQueue(queue(), new Set(), NOW)
        await factsForQueue(queue(), new Set(), NOW + 3 * 60 * 60_000)
        expect(findFirst).toHaveBeenCalledTimes(1)
    })

    it('shares one history walk between readers at the same time', async () => {
        await Promise.all([
            factsForQueue(queue(), new Set(), NOW),
            factsForQueue(queue(), new Set(), NOW),
        ])
        expect(findFirst).toHaveBeenCalledTimes(1)
    })

    it('reads the stage again after UTC midnight', async () => {
        const beforeMidnight = startOfUtcDay(NOW) + DAY - 60_000
        await factsForQueue(queue(), new Set(), beforeMidnight)
        await factsForQueue(queue(), new Set(), beforeMidnight + 120_000)
        expect(findFirst).toHaveBeenCalledTimes(2)
    })

    it('walks back one day at a time and stops past the protected range', async () => {
        const today = startOfUtcDay(NOW)
        findFirst
            .mockResolvedValueOnce({ playedAt: new Date(today - 1_000) })
            .mockResolvedValueOnce({ playedAt: new Date(today - 5 * DAY) })
            .mockResolvedValueOnce({ playedAt: new Date(today - 9 * DAY) })
        const facts = await factsForQueue(queue(), new Set(), NOW)
        expect(facts).toMatchObject({
            priorPlayDays: 3,
            lastPriorPlayAt: today - 1_000,
        })
        expect(findFirst).toHaveBeenCalledTimes(3)
        expect(findFirst.mock.calls[1][0].where.playedAt.lt).toEqual(
            new Date(today - DAY),
        )
        expect(findFirst.mock.calls[2][0].where.playedAt.lt).toEqual(
            new Date(today - 5 * DAY),
        )
    })

    it('has no facts without a current track', async () => {
        await expect(
            factsForQueue(queue({ currentTrack: null }), new Set(), NOW),
        ).resolves.toBeNull()
    })
})

describe('currentSwapPlan', () => {
    it('is unreadable (null) before the client and player exist', async () => {
        ;(getStoredClient as jest.Mock).mockReturnValue(null)
        await expect(currentSwapPlan(NOW)).resolves.toBeNull()
    })

    it('plans with an empty player as no priority sessions', async () => {
        ;(getStoredClient as jest.Mock).mockReturnValue({
            player: { nodes: { cache: new Map() } },
        })
        await expect(currentSwapPlan(NOW)).resolves.toMatchObject({
            ready: true,
            reason: 'no_priority_sessions',
        })
    })
})

describe('swapPlanForScrape', () => {
    beforeEach(() => resetSwapPlanCacheForTests())

    it('gives both gauges of one scrape the same plan read', async () => {
        const values = jest.fn(() => new Map().values())
        ;(getStoredClient as jest.Mock).mockReturnValue({
            player: { nodes: { cache: { values } } },
        })
        const first = swapPlanForScrape(NOW)
        const second = swapPlanForScrape(NOW + 1_000)
        expect(second).toBe(first)
        await first
        expect(values).toHaveBeenCalledTimes(1)
    })

    it('reads again on the next scrape', async () => {
        const values = jest.fn(() => new Map().values())
        ;(getStoredClient as jest.Mock).mockReturnValue({
            player: { nodes: { cache: { values } } },
        })
        await swapPlanForScrape(NOW)
        await swapPlanForScrape(NOW + 15_000)
        expect(values).toHaveBeenCalledTimes(2)
    })
})
