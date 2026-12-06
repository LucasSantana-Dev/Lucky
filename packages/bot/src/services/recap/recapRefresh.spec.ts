const claims = new Set<string>()
const redis = {
    healthy: true,
    isHealthy: jest.fn((): boolean => redis.healthy),
    setNxPx: jest.fn(async (key: string): Promise<boolean> => {
        if (claims.has(key)) return false
        claims.add(key)
        return true
    }),
}
const findEvents = jest.fn()
const findSettings = jest.fn()

jest.mock('@lucky/shared/services', () => ({ redisClient: redis }))
jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    getPrismaClient: () => ({
        activationEvent: { findMany: findEvents },
        guildSettings: { findMany: findSettings },
    }),
}))
jest.mock('../../functions/music/recapMixButton', () => ({
    RECAP_MIX_BUTTON_ID: 'recap_mix',
}))

import { refreshOldLayout, REFRESH_BOUNDARY } from './recapRefresh'

const BOUNDARY = new Date(REFRESH_BOUNDARY)
const NOW = new Date(BOUNDARY.getTime() + 5 * 60 * 60 * 1000)

describe('refreshOldLayout', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        claims.clear()
        redis.healthy = true
        findEvents.mockResolvedValue([
            { guildDiscordId: 'g1' },
            { guildDiscordId: 'g1' },
            { guildDiscordId: 'g2' },
        ])
        findSettings.mockResolvedValue([
            { guildId: 'g1', recapChannelId: 'c1' },
            { guildId: 'g2', recapChannelId: 'c2' },
        ])
    })

    it('rebuilds each guild that got the week’s recap once', async () => {
        const rebuild = jest.fn().mockResolvedValue('refreshed')
        await expect(refreshOldLayout(BOUNDARY, NOW, rebuild)).resolves.toBe(
            true,
        )
        expect(findEvents).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    kind: 'recap_posted',
                    reason: 'week',
                    occurredAt: { gte: BOUNDARY },
                },
            }),
        )
        expect(rebuild.mock.calls).toEqual([
            ['g1', 'c1'],
            ['g2', 'c2'],
        ])

        // A restart, or a second process, finds the claims and does nothing.
        await refreshOldLayout(BOUNDARY, NOW, rebuild)
        expect(rebuild).toHaveBeenCalledTimes(2)
    })

    it('keeps going when one guild fails', async () => {
        const rebuild = jest
            .fn()
            .mockRejectedValueOnce(new Error('discord 500'))
            .mockResolvedValueOnce('refreshed')
        await refreshOldLayout(BOUNDARY, NOW, rebuild)
        expect(rebuild).toHaveBeenCalledTimes(2)
    })

    it('waits for Redis, so the second message is never sent twice', async () => {
        redis.healthy = false
        const rebuild = jest.fn()
        await expect(refreshOldLayout(BOUNDARY, NOW, rebuild)).resolves.toBe(
            false,
        )
        expect(rebuild).not.toHaveBeenCalled()
    })

    it('only touches the week posted in the old layout, and only that week', async () => {
        const rebuild = jest.fn()
        const next = new Date(BOUNDARY.getTime() + 7 * 24 * 60 * 60 * 1000)
        await expect(
            refreshOldLayout(next, new Date(next.getTime() + 1000), rebuild),
        ).resolves.toBe(true)
        await expect(
            refreshOldLayout(
                BOUNDARY,
                new Date(BOUNDARY.getTime() + 8 * 24 * 60 * 60 * 1000),
                rebuild,
            ),
        ).resolves.toBe(true)
        expect(rebuild).not.toHaveBeenCalled()
        expect(findEvents).not.toHaveBeenCalled()
    })
})
