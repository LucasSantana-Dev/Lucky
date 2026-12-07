const prisma = {
    trackHistory: { groupBy: jest.fn() },
    recapWeek: {
        findMany: jest.fn(),
        createMany: jest.fn(),
        updateMany: jest.fn(),
    },
}
const getWeeklyRecapMock = jest.fn()
const errorLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => prisma,
    errorLog: (...a: unknown[]) => errorLogMock(...a),
}))
jest.mock('@lucky/shared/services', () => ({
    getWeeklyRecap: (...a: unknown[]) => getWeeklyRecapMock(...a),
    TRACK_HISTORY_RETENTION_DAYS: 30,
}))

import {
    ARCHIVE_TOP_N,
    archivableBoundaries,
    archiveRecapWeeks,
} from './recapArchive'
import { recapIdentity } from '@lucky/shared/services/render/recapIdentity'

const at = (iso: string) => new Date(iso)
// 2026-11-22 is a Sunday.
const LATEST = at('2026-11-22T18:00:00.000Z')
const NOW = at('2026-11-23T10:00:00.000Z')

function payload(guildId: string, plays: number) {
    return { schemaVersion: 1, guildId, plays, topTracks: [], topArtists: [] }
}

describe('archivableBoundaries', () => {
    it('lists the weeks still whole in the 30-day track history, newest first', () => {
        expect(archivableBoundaries(LATEST, NOW)).toEqual([
            at('2026-11-22T18:00:00.000Z'),
            at('2026-11-15T18:00:00.000Z'),
            at('2026-11-08T18:00:00.000Z'),
            at('2026-11-01T18:00:00.000Z'),
        ])
    })

    it('keeps a day of margin, so a sweep running meanwhile cannot cut a week short', () => {
        // The week ending 2026-11-01 starts 2026-10-25T18:00. At this time it
        // is 12 h inside the 30 days, but less than a day.
        const boundaries = archivableBoundaries(
            at('2026-11-22T18:00:00.000Z'),
            at('2026-11-24T06:00:00.000Z'),
        )
        expect(boundaries.at(-1)).toEqual(at('2026-11-08T18:00:00.000Z'))
    })

    it('drops a week whose start the sweep may already have deleted', () => {
        // 30 days before this is 2026-10-27T00:00, after the 2026-10-25
        // start of the week ending 2026-11-01.
        const boundaries = archivableBoundaries(
            at('2026-11-22T18:00:00.000Z'),
            at('2026-11-26T00:00:00.000Z'),
        )
        expect(boundaries).toHaveLength(3)
        expect(boundaries.at(-1)).toEqual(at('2026-11-08T18:00:00.000Z'))
    })
})

describe('archiveRecapWeeks', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        prisma.trackHistory.groupBy.mockResolvedValue([])
        prisma.recapWeek.findMany.mockResolvedValue([])
        prisma.recapWeek.createMany.mockResolvedValue({ count: 1 })
    })

    it('stores one week per guild that played, with the long top lists', async () => {
        prisma.trackHistory.groupBy.mockResolvedValueOnce([
            { guildId: 'g-1' },
            { guildId: 'g-2' },
        ])
        getWeeklyRecapMock.mockImplementation(async (guildId: string) =>
            payload(guildId, 7),
        )

        const { written } = await archiveRecapWeeks(LATEST, NOW)

        expect(written).toBe(2)
        expect(prisma.trackHistory.groupBy).toHaveBeenCalledWith({
            by: ['guildId'],
            where: {
                playedAt: {
                    gte: at('2026-11-15T18:00:00.000Z'),
                    lt: LATEST,
                },
            },
        })
        expect(getWeeklyRecapMock).toHaveBeenCalledWith(
            'g-1',
            at('2026-11-15T18:00:00.000Z'),
            LATEST,
            recapIdentity,
            ARCHIVE_TOP_N,
        )
        expect(getWeeklyRecapMock).toHaveBeenCalledWith(
            'g-1',
            at('2026-11-15T18:00:00.000Z'),
            LATEST,
            recapIdentity,
            ARCHIVE_TOP_N,
            { requestedOnly: true },
        )
        expect(prisma.recapWeek.createMany).toHaveBeenCalledWith({
            data: [
                {
                    guildId: 'g-1',
                    weekEnd: LATEST,
                    plays: 7,
                    payload: {
                        ...payload('g-1', 7),
                        requested: { topTracks: [], topArtists: [] },
                    },
                },
            ],
            skipDuplicates: true,
        })
    })

    it('back-fills the older weeks still in the history', async () => {
        await archiveRecapWeeks(LATEST, NOW)

        expect(prisma.trackHistory.groupBy).toHaveBeenCalledTimes(4)
        expect(prisma.recapWeek.findMany).toHaveBeenCalledWith({
            where: { weekEnd: at('2026-11-01T18:00:00.000Z') },
            select: { guildId: true, payload: true },
        })
    })

    it('skips a guild whose week is already stored', async () => {
        prisma.trackHistory.groupBy.mockResolvedValueOnce([
            { guildId: 'g-1' },
            { guildId: 'g-2' },
        ])
        prisma.recapWeek.findMany.mockResolvedValueOnce([
            { guildId: 'g-1', payload: { requested: {} } },
        ])
        getWeeklyRecapMock.mockResolvedValue(payload('g-2', 3))

        const { written } = await archiveRecapWeeks(LATEST, NOW)

        expect(written).toBe(1)
        expect(getWeeklyRecapMock).toHaveBeenCalledTimes(2)
        expect(getWeeklyRecapMock.mock.calls.map((c) => c[0])).toEqual([
            'g-2',
            'g-2',
        ])
    })

    it('rewrites a stored week that has no requested lists yet', async () => {
        prisma.trackHistory.groupBy.mockResolvedValueOnce([{ guildId: 'g-1' }])
        prisma.recapWeek.findMany.mockResolvedValueOnce([
            { guildId: 'g-1', payload: payload('g-1', 5) },
        ])
        prisma.recapWeek.updateMany.mockResolvedValue({ count: 1 })
        getWeeklyRecapMock.mockResolvedValue(payload('g-1', 5))

        const { written } = await archiveRecapWeeks(LATEST, NOW)

        expect(written).toBe(1)
        expect(prisma.recapWeek.createMany).not.toHaveBeenCalled()
        expect(prisma.recapWeek.updateMany).toHaveBeenCalledWith({
            where: { guildId: 'g-1', weekEnd: LATEST },
            data: {
                plays: 5,
                payload: {
                    ...payload('g-1', 5),
                    requested: { topTracks: [], topArtists: [] },
                },
            },
        })
    })

    it('counts only rows actually written when another process got there first', async () => {
        prisma.trackHistory.groupBy.mockResolvedValueOnce([{ guildId: 'g-1' }])
        getWeeklyRecapMock.mockResolvedValue(payload('g-1', 3))
        prisma.recapWeek.createMany.mockResolvedValue({ count: 0 })

        expect(await archiveRecapWeeks(LATEST, NOW)).toEqual({
            written: 0,
            failed: 0,
        })
    })

    it('keeps storing the other guilds and weeks when one guild fails', async () => {
        prisma.trackHistory.groupBy
            .mockResolvedValueOnce([{ guildId: 'g-1' }, { guildId: 'g-2' }])
            .mockResolvedValueOnce([{ guildId: 'g-1' }])
        getWeeklyRecapMock
            .mockRejectedValueOnce(new Error('db'))
            .mockResolvedValue(payload('g-2', 3))
        prisma.recapWeek.createMany
            .mockResolvedValueOnce({ count: 1 })
            .mockRejectedValueOnce(new Error('db'))

        const result = await archiveRecapWeeks(LATEST, NOW)

        expect(result).toEqual({ written: 1, failed: 2 })
        expect(prisma.trackHistory.groupBy).toHaveBeenCalledTimes(4)
        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'recap: week archive failed',
                data: { guildId: 'g-1', weekEnd: LATEST.toISOString() },
            }),
        )
    })
})
