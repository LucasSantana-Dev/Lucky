const queryRawMock = jest.fn()
const warnLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => ({ $queryRaw: queryRawMock }),
    warnLog: (...a: unknown[]) => warnLogMock(...a),
}))

import {
    LISTENING_HOUR_LOOKBACK_MS,
    listeningHourUtc,
    recapSendAt,
    scheduledRecapSend,
} from './recapSendTime'

const BOUNDARY = new Date('2026-12-06T18:00:00.000Z')

describe('recapSendAt', () => {
    it.each([
        [null, '2026-12-06T18:00:00.000Z'],
        [18, '2026-12-06T18:00:00.000Z'],
        [21, '2026-12-06T21:00:00.000Z'],
        [0, '2026-12-07T00:00:00.000Z'],
        [7, '2026-12-07T07:00:00.000Z'],
        [17, '2026-12-07T17:00:00.000Z'],
    ])('hour %s posts at %s', (hour, expected) => {
        expect(recapSendAt(BOUNDARY, hour)).toEqual(new Date(expected))
    })
})

describe('listeningHourUtc', () => {
    beforeEach(() => jest.clearAllMocks())

    it('returns the busiest hour', async () => {
        queryRawMock.mockResolvedValue([{ hour: 7, plays: BigInt(12) }])
        await expect(
            listeningHourUtc('g-1', new Date(0), BOUNDARY),
        ).resolves.toBe(7)
    })

    it('returns null for a guild with no plays', async () => {
        queryRawMock.mockResolvedValue([])
        await expect(
            listeningHourUtc('g-1', new Date(0), BOUNDARY),
        ).resolves.toBeNull()
    })

    it('ignores an hour outside 0 to 23', async () => {
        queryRawMock.mockResolvedValue([{ hour: 24, plays: BigInt(1) }])
        await expect(
            listeningHourUtc('g-1', new Date(0), BOUNDARY),
        ).resolves.toBeNull()
    })
})

describe('scheduledRecapSend', () => {
    beforeEach(() => jest.clearAllMocks())

    it('reads the four weeks before `until`', async () => {
        queryRawMock.mockResolvedValue([{ hour: 2, plays: BigInt(30) }])
        const until = new Date('2026-12-02T09:00:00.000Z')

        await expect(
            scheduledRecapSend('g-1', BOUNDARY, until),
        ).resolves.toEqual(new Date('2026-12-07T02:00:00.000Z'))

        const values = queryRawMock.mock.calls[0].slice(1)
        expect(values).toEqual([
            'g-1',
            new Date(until.getTime() - LISTENING_HOUR_LOOKBACK_MS),
            until,
        ])
    })

    it('posts at the boundary when the read fails', async () => {
        queryRawMock.mockRejectedValue(new Error('db down'))

        await expect(scheduledRecapSend('g-1', BOUNDARY)).resolves.toEqual(
            BOUNDARY,
        )
        expect(warnLogMock).toHaveBeenCalledTimes(1)
    })
})
