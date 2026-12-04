import { beforeEach, describe, expect, it, jest } from '@jest/globals'

const getAchievementsMock = jest.fn<(...a: unknown[]) => Promise<unknown>>()

jest.mock('@lucky/shared/services', () => ({
    DJ_MIN_REQUESTS: 3,
    getAchievements: (...a: unknown[]) => getAchievementsMock(...a),
    achievementText: () => ({
        heading: 'Conquistas',
        items: {
            streak_7: { emoji: '🔥', name: 'Sete', description: 'D7.' },
            discoverer: { emoji: '🧭', name: 'Desc', description: 'DD.' },
            dj_week_3: { emoji: '🎧', name: 'DJ', description: 'DJ3.' },
            collector: { emoji: '💛', name: 'Col', description: 'C25.' },
        },
    }),
}))
jest.mock('@lucky/shared/utils', () => ({ warnLog: jest.fn() }))

import { achievementsBlock } from './achievementsBlock'

const status = (key: string, earned: boolean) => ({
    key,
    earned,
    earnedAt: earned ? new Date() : null,
    progress: earned ? 1 : 0,
    goal: 1,
})

describe('achievementsBlock', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('lists only earned badges', async () => {
        getAchievementsMock.mockResolvedValue([
            status('streak_7', true),
            status('discoverer', false),
            status('dj_week_3', true),
        ])

        const block = await achievementsBlock('u1', 'pt-BR')

        expect(block).toBe(
            '\n\n**🏅 Conquistas**\n🔥 **Sete**: D7.\n🎧 **DJ**: DJ3.',
        )
    })

    it('is empty with no badge or when the read fails', async () => {
        getAchievementsMock.mockResolvedValueOnce([status('streak_7', false)])
        expect(await achievementsBlock('u1', 'en')).toBe('')

        getAchievementsMock.mockRejectedValueOnce(new Error('db'))
        expect(await achievementsBlock('u1', 'en')).toBe('')
    })
})
