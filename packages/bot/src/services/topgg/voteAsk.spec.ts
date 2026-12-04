const prisma = {
    topggVote: { findUnique: jest.fn() },
}
const telemetryLogMock = jest.fn()
const warnLogMock = jest.fn()
const redis = {
    isHealthy: jest.fn(),
    setNxPx: jest.fn(),
}

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => prisma,
    telemetryLog: (...a: unknown[]) => telemetryLogMock(...a),
    warnLog: (...a: unknown[]) => warnLogMock(...a),
}))
jest.mock('@lucky/shared/services', () => ({ redisClient: redis }))
jest.mock('@lucky/shared/constants', () => ({
    TOP_GG_VOTE_URL: 'https://top.gg/bot/1/vote',
}))

import type { TFunction } from 'i18next'
import {
    VOTE_ASK_INTERVAL_MS,
    buildVoteRow,
    claimVoteAsk,
    resetVoteAskState,
    voteAskAfterLike,
} from './voteAsk'

const NOW = new Date('2026-12-04T18:00:00.000Z').getTime()
const HOUR_MS = 60 * 60 * 1000
const t = ((key: string) => key) as unknown as TFunction

beforeEach(() => {
    jest.clearAllMocks()
    resetVoteAskState()
    prisma.topggVote.findUnique.mockResolvedValue(null)
    redis.isHealthy.mockReturnValue(true)
    redis.setNxPx.mockResolvedValue(true)
})

describe('claimVoteAsk', () => {
    it('asks a member who was not asked this week and has not voted', async () => {
        expect(await claimVoteAsk('u1', NOW)).toBe(true)
        expect(redis.setNxPx).toHaveBeenCalledWith(
            'vote_ask:u1',
            String(NOW),
            VOTE_ASK_INTERVAL_MS,
        )
    })

    it('does not ask a member who voted in the last 12 hours', async () => {
        prisma.topggVote.findUnique.mockResolvedValue({
            lastVoteAt: new Date(NOW - 3 * HOUR_MS),
        })

        expect(await claimVoteAsk('u1', NOW)).toBe(false)
        expect(redis.setNxPx).not.toHaveBeenCalled()
    })

    it('asks again once the last vote is older than 12 hours', async () => {
        prisma.topggVote.findUnique.mockResolvedValue({
            lastVoteAt: new Date(NOW - 13 * HOUR_MS),
        })

        expect(await claimVoteAsk('u1', NOW)).toBe(true)
    })

    it('does not ask twice in a week from memory', async () => {
        expect(await claimVoteAsk('u1', NOW)).toBe(true)
        expect(await claimVoteAsk('u1', NOW + 24 * HOUR_MS)).toBe(false)
        expect(await claimVoteAsk('u1', NOW + VOTE_ASK_INTERVAL_MS + 1)).toBe(
            true,
        )
    })

    it('respects a week already claimed in Redis by another process', async () => {
        redis.setNxPx.mockResolvedValue(false)

        expect(await claimVoteAsk('u1', NOW)).toBe(false)
    })

    it('asks only one of two 👍 that arrive together', async () => {
        redis.isHealthy.mockReturnValue(false)

        const results = await Promise.all([
            claimVoteAsk('u1', NOW),
            claimVoteAsk('u1', NOW),
        ])

        expect(results.filter(Boolean)).toHaveLength(1)
    })

    it('lets a member who just voted be asked once the vote expires', async () => {
        prisma.topggVote.findUnique.mockResolvedValueOnce({
            lastVoteAt: new Date(NOW - HOUR_MS),
        })

        expect(await claimVoteAsk('u1', NOW)).toBe(false)
        expect(await claimVoteAsk('u1', NOW + 12 * HOUR_MS)).toBe(true)
    })

    it('forgets members whose week is over once the map grows', async () => {
        redis.isHealthy.mockReturnValue(false)
        for (let i = 0; i < 600; i++) await claimVoteAsk(`old-${i}`, NOW)

        const later = NOW + VOTE_ASK_INTERVAL_MS + 1
        expect(await claimVoteAsk('fresh', later)).toBe(true)
        // A pruned member is asked again like anyone whose week is over.
        expect(await claimVoteAsk('old-0', later)).toBe(true)
    })

    it('still asks when Redis is down, capped by memory', async () => {
        redis.isHealthy.mockReturnValue(false)

        expect(await claimVoteAsk('u1', NOW)).toBe(true)
        expect(await claimVoteAsk('u1', NOW + HOUR_MS)).toBe(false)
        expect(redis.setNxPx).not.toHaveBeenCalled()
    })

    it('does not ask when the vote read fails', async () => {
        prisma.topggVote.findUnique.mockRejectedValue(new Error('db down'))

        expect(await claimVoteAsk('u1', NOW)).toBe(false)
        expect(warnLogMock).toHaveBeenCalled()
        // The failure did not use up the week.
        prisma.topggVote.findUnique.mockResolvedValue(null)
        expect(await claimVoteAsk('u1', NOW + 1)).toBe(true)
    })
})

describe('voteAskAfterLike', () => {
    it('returns the line and the top.gg link, and logs the ask', async () => {
        const ask = await voteAskAfterLike(t, 'u1', 'g1')

        expect(ask?.line).toBe('music.voteAsk.afterLike')
        const button = ask?.row.toJSON().components[0] as {
            url?: string
            label?: string
        }
        expect(button.url).toBe('https://top.gg/bot/1/vote')
        expect(button.label).toBe('general.links.vote')
        expect(telemetryLogMock).toHaveBeenCalledWith('vote_ask', {
            guildId: 'g1',
            kind: 'like',
        })
    })

    it('returns null and logs nothing when the member is not due', async () => {
        await voteAskAfterLike(t, 'u1', 'g1')
        telemetryLogMock.mockClear()

        expect(await voteAskAfterLike(t, 'u1', 'g1')).toBeNull()
        expect(telemetryLogMock).not.toHaveBeenCalled()
    })
})

describe('buildVoteRow', () => {
    it('is a single link button', () => {
        expect(buildVoteRow(t).toJSON().components).toHaveLength(1)
    })
})
