jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))
jest.mock('../../bot/clientStore', () => ({ getStoredClient: jest.fn() }))

import { getPrismaClient } from '@lucky/shared/utils'
import {
    factsForQueue,
    resetSwapPlanCacheForTests,
    stageFromPlays,
    startOfUtcDay,
} from './swapPlanFacts'

const DAY = 24 * 60 * 60_000
const NOW = Date.UTC(2026, 11, 6, 3, 0, 0)

describe('stageFromPlays', () => {
    it('counts distinct earlier UTC days and ignores today', () => {
        const plays = [
            new Date(NOW - 60_000),
            new Date(startOfUtcDay(NOW) - 1_000),
            new Date(startOfUtcDay(NOW) - 2_000),
            new Date(startOfUtcDay(NOW) - 3 * DAY),
        ]
        expect(stageFromPlays(plays, NOW)).toEqual({
            priorPlayDays: 2,
            lastPriorPlayAt: startOfUtcDay(NOW) - 1_000,
        })
    })

    it('is a first session with no earlier plays', () => {
        expect(stageFromPlays([new Date(NOW)], NOW)).toEqual({
            priorPlayDays: 0,
            lastPriorPlayAt: null,
        })
    })
})

describe('factsForQueue', () => {
    const findMany = jest.fn()
    beforeEach(() => {
        jest.clearAllMocks()
        resetSwapPlanCacheForTests()
        ;(getPrismaClient as jest.Mock).mockReturnValue({
            trackHistory: { findMany },
        })
        findMany.mockResolvedValue([])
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
        findMany.mockResolvedValue([
            { playedAt: new Date(startOfUtcDay(NOW) - DAY) },
        ])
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
        expect(findMany).not.toHaveBeenCalled()
        expect(facts?.internal).toBe(true)
    })

    it('caches the stage per guild', async () => {
        await factsForQueue(queue(), new Set(), NOW)
        await factsForQueue(queue(), new Set(), NOW + 60_000)
        expect(findMany).toHaveBeenCalledTimes(1)
    })

    it('has no facts without a current track', async () => {
        await expect(
            factsForQueue(queue({ currentTrack: null }), new Set(), NOW),
        ).resolves.toBeNull()
    })
})
