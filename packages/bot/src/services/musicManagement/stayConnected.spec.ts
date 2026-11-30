const updateGuildSettingsMock = jest.fn()
const resolveGuildQueueMock = jest.fn()
const applyLeaveOptionsToQueueMock = jest.fn()
const clearIdleTimerMock = jest.fn()
const leaveIfIdleMock = jest.fn()

jest.mock('@lucky/shared/services', () => ({
    guildSettingsService: {
        updateGuildSettings: (...a: unknown[]) => updateGuildSettingsMock(...a),
    },
}))
jest.mock('./queueResolver', () => ({
    resolveGuildQueue: (...a: unknown[]) => resolveGuildQueueMock(...a),
}))
jest.mock('./queueLeaveOptions', () => ({
    applyLeaveOptionsToQueue: (...a: unknown[]) =>
        applyLeaveOptionsToQueueMock(...a),
}))
jest.mock('./idleDisconnect', () => ({
    clearIdleTimer: (...a: unknown[]) => clearIdleTimerMock(...a),
    leaveIfIdle: (...a: unknown[]) => leaveIfIdleMock(...a),
}))

import { setStayConnected } from './stayConnected'

const client = {} as any

describe('setStayConnected', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        updateGuildSettingsMock.mockResolvedValue(true)
        resolveGuildQueueMock.mockReturnValue({ queue: null })
    })

    it('stops when the setting does not save', async () => {
        updateGuildSettingsMock.mockResolvedValue(false)
        expect(await setStayConnected(client, 'g-1', true)).toEqual({
            saved: false,
        })
        expect(resolveGuildQueueMock).not.toHaveBeenCalled()
    })

    it('applies 24/7 to the queue playing now', async () => {
        const queue = { deleted: false, currentTrack: {}, tracks: { size: 0 } }
        resolveGuildQueueMock.mockReturnValue({ queue })
        expect(await setStayConnected(client, 'g-1', true)).toEqual({
            saved: true,
            liveQueue: true,
            playing: true,
        })
        expect(applyLeaveOptionsToQueueMock).toHaveBeenCalledWith(queue, true)
        expect(leaveIfIdleMock).not.toHaveBeenCalled()
        expect(clearIdleTimerMock).toHaveBeenCalledWith('g-1')
    })

    it('leaves an idle queue at once when turned off', async () => {
        const queue = {
            deleted: false,
            currentTrack: null,
            tracks: { size: 0 },
        }
        resolveGuildQueueMock.mockReturnValue({ queue })
        expect(await setStayConnected(client, 'g-1', false)).toEqual({
            saved: true,
            liveQueue: true,
            playing: false,
        })
        expect(applyLeaveOptionsToQueueMock).toHaveBeenCalledWith(queue, false)
        expect(leaveIfIdleMock).toHaveBeenCalledWith(queue)
        expect(clearIdleTimerMock).not.toHaveBeenCalled()
    })

    it('saves without a queue', async () => {
        expect(await setStayConnected(client, 'g-1', true)).toEqual({
            saved: true,
            liveQueue: false,
            playing: false,
        })
        expect(applyLeaveOptionsToQueueMock).not.toHaveBeenCalled()
    })
})
