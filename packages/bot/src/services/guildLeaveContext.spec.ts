const countMock = jest.fn()
const recordActivationEventMock = jest.fn((..._args: unknown[]) =>
    Promise.resolve(true),
)
const infoLogMock = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => ({ trackHistory: { count: countMock } }),
    infoLog: (...args: unknown[]) => infoLogMock(...args),
    warnLog: jest.fn(),
}))
jest.mock('@lucky/shared/services', () => ({
    recordActivationEvent: (...args: unknown[]) =>
        recordActivationEventMock(...args),
}))

import { formatLeaveReason, recordGuildLeaveContext } from './guildLeaveContext'
import {
    recordSessionEnd,
    resetSessionEndReasonsForTests,
} from './musicManagement/sessionEndReason'

const EXTERNAL = '1288739680602427445'
const HOUR = 3_600_000

describe('recordGuildLeaveContext', () => {
    const savedInternalIds = process.env.INTERNAL_GUILD_IDS
    beforeAll(() => {
        // The assertions below rely on the default internal-guild list.
        delete process.env.INTERNAL_GUILD_IDS
    })
    afterAll(() => {
        if (savedInternalIds === undefined)
            delete process.env.INTERNAL_GUILD_IDS
        else process.env.INTERNAL_GUILD_IDS = savedInternalIds
    })

    it('counts only the plays inside the 30-day history window', async () => {
        countMock.mockResolvedValue(3)
        const now = 100 * 24 * HOUR

        await recordGuildLeaveContext(
            { id: EXTERNAL, name: 'Game Room', joinedTimestamp: 0 },
            now,
        )

        expect(countMock).toHaveBeenCalledWith({
            where: {
                guildId: EXTERNAL,
                playedAt: { gte: new Date(now - 30 * 24 * HOUR) },
            },
        })
    })

    it('still records the leave when the logger throws', async () => {
        countMock.mockResolvedValue(1)
        infoLogMock.mockImplementationOnce(() => {
            throw new Error('sink down')
        })

        await recordGuildLeaveContext(
            { id: EXTERNAL, name: 'Game Room', joinedTimestamp: 0 },
            HOUR,
        )

        expect(recordActivationEventMock).toHaveBeenCalled()
    })

    beforeEach(() => {
        jest.clearAllMocks()
        resetSessionEndReasonsForTests()
    })

    it('records how long an external guild stayed, how much it played and how its last session ended', async () => {
        countMock.mockResolvedValue(217)
        recordSessionEnd(EXTERNAL, 'empty_channel')

        const context = await recordGuildLeaveContext(
            { id: EXTERNAL, name: 'Game Room', joinedTimestamp: 0 },
            50 * HOUR,
        )

        expect(context).toEqual({
            hoursInGuild: 50,
            plays: 217,
            lastSessionEnd: 'empty_channel',
        })
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            EXTERNAL,
            'guild_left',
            'h=50;plays=217;last=empty_channel',
        )
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'Guild left context' }),
        )
    })

    it('still records the leave when the play count fails', async () => {
        countMock.mockRejectedValue(new Error('db down'))

        const context = await recordGuildLeaveContext(
            { id: EXTERNAL, name: 'x', joinedTimestamp: null },
            HOUR,
        )

        expect(context).toEqual({
            hoursInGuild: null,
            plays: null,
            lastSessionEnd: 'none',
        })
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            EXTERNAL,
            'guild_left',
            'h=?;plays=?;last=none',
        )
    })

    it('does not write an internal guild to activation_events', async () => {
        countMock.mockResolvedValue(5000)

        await recordGuildLeaveContext(
            { id: '436677047159619594', name: 'Palácio', joinedTimestamp: 0 },
            HOUR,
        )

        expect(recordActivationEventMock).not.toHaveBeenCalled()
    })

    it('fits the longest reason in the 64-char column', () => {
        expect(
            formatLeaveReason({
                hoursInGuild: 99_999,
                plays: 9_999_999,
                lastSessionEnd: 'voice_connect_failed',
            }).length,
        ).toBeLessThanOrEqual(64)
    })
})
