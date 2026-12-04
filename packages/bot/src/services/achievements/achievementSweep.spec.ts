import { beforeEach, describe, expect, it, jest } from '@jest/globals'

const awardMock = jest.fn<(...a: unknown[]) => Promise<unknown>>()
const getAchievementsMock = jest.fn<(...a: unknown[]) => Promise<unknown>>()
const boundariesMock = jest.fn<(...a: unknown[]) => Date[]>()

jest.mock('@lucky/shared/services', () => ({ DJ_MIN_REQUESTS: 3 }))
jest.mock('@lucky/shared/services/achievements/index', () => ({
    awardDjsOfWeek: (...a: unknown[]) => awardMock(...a),
    getAchievements: (...a: unknown[]) => getAchievementsMock(...a),
}))
jest.mock('@lucky/shared/utils', () => ({ warnLog: jest.fn() }))
jest.mock('../recap/recapArchive', () => ({
    archivableBoundaries: (...a: unknown[]) => boundariesMock(...a),
}))

import { sweepAchievements } from './achievementSweep'

const LATEST = new Date('2026-11-29T18:00:00Z')
const OLDER = new Date('2026-11-22T18:00:00Z')
const NOW = new Date('2026-11-30T10:00:00Z')

describe('sweepAchievements', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        boundariesMock.mockReturnValue([LATEST, OLDER])
        awardMock
            .mockResolvedValueOnce({ awarded: 2, requesters: ['a', 'b'] })
            .mockResolvedValueOnce({ awarded: 1, requesters: ['c'] })
        getAchievementsMock.mockResolvedValue([])
    })

    it('awards every week in the history and checks the latest requesters', async () => {
        const result = await sweepAchievements(LATEST, NOW)

        expect(awardMock).toHaveBeenCalledTimes(2)
        expect(awardMock.mock.calls[0][1]).toEqual(LATEST)
        expect(awardMock.mock.calls[0][2]).toBe(3)
        expect(getAchievementsMock.mock.calls.map((c) => c[0])).toEqual([
            'a',
            'b',
        ])
        expect(result).toEqual({ awarded: 3, checked: 2, failed: 0 })
    })

    it('skips a member whose check fails', async () => {
        getAchievementsMock.mockRejectedValueOnce(new Error('db'))

        const result = await sweepAchievements(LATEST, NOW)

        expect(result.failed).toBe(1)
        expect(getAchievementsMock).toHaveBeenCalledTimes(2)
    })
})
