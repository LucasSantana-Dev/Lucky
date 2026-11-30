const setStayConnectedMock = jest.fn()
const enableRecapMock = jest.fn()
const disableRecapMock = jest.fn()
const resolveRecapChannelMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({ infoLog: jest.fn() }))
const recordActivationEventMock = jest.fn()
jest.mock('@lucky/shared/services', () => ({
    recordActivationEvent: (...a: unknown[]) => recordActivationEventMock(...a),
}))
jest.mock('../../services/musicManagement/stayConnected', () => ({
    setStayConnected: (...a: unknown[]) => setStayConnectedMock(...a),
}))
jest.mock('../../services/recap/recapStore', () => ({
    enableRecap: (...a: unknown[]) => enableRecapMock(...a),
    disableRecap: (...a: unknown[]) => disableRecapMock(...a),
}))
jest.mock('../../services/recap/recapScheduler', () => ({
    resolveRecapChannel: (...a: unknown[]) => resolveRecapChannelMock(...a),
}))

import {
    handleRecapChannel,
    handleRecapOff,
    handleStayConnected,
} from './settingsHandlers'

const guild = { id: 'g-1' }
const client = {
    guilds: { cache: new Map([['g-1', guild]]) },
} as any

function cmd(type: string, data?: Record<string, unknown>, guildId = 'g-1') {
    return {
        id: 'c-1',
        guildId,
        userId: 'u-1',
        type,
        data,
        timestamp: 1,
    } as any
}

describe('dashboard settings handlers', () => {
    beforeEach(() => jest.clearAllMocks())

    it('applies 24/7 through the same path as /247', async () => {
        setStayConnectedMock.mockResolvedValue({
            saved: true,
            liveQueue: true,
            playing: false,
        })
        const result = await handleStayConnected(
            client,
            cmd('stay_connected', { enabled: true }),
        )
        expect(setStayConnectedMock).toHaveBeenCalledWith(client, 'g-1', true)
        expect(result).toMatchObject({
            success: true,
            data: { stayConnected: true, liveQueue: true, playing: false },
        })
    })

    it('refuses 24/7 without a boolean', async () => {
        const result = await handleStayConnected(
            client,
            cmd('stay_connected', { enabled: 'on' }),
        )
        expect(result).toMatchObject({
            success: false,
            error: 'invalid_request',
        })
        expect(setStayConnectedMock).not.toHaveBeenCalled()
    })

    it('reports a failed 24/7 save', async () => {
        setStayConnectedMock.mockResolvedValue({ saved: false })
        const result = await handleStayConnected(
            client,
            cmd('stay_connected', { enabled: false }),
        )
        expect(result).toMatchObject({ success: false, error: 'save_failed' })
    })

    it('turns the recap on after the same channel checks as /recap', async () => {
        resolveRecapChannelMock.mockResolvedValue({
            channel: { id: 'ch-1' },
            canAttach: false,
        })
        const result = await handleRecapChannel(
            client,
            cmd('recap_channel', { channelId: 'ch-1' }),
        )
        expect(resolveRecapChannelMock).toHaveBeenCalledWith(guild, 'ch-1')
        expect(enableRecapMock).toHaveBeenCalledWith(
            'g-1',
            'ch-1',
            expect.any(Date),
        )
        expect(result).toMatchObject({
            success: true,
            data: { channelId: 'ch-1', canAttach: false },
        })
    })

    it('does not save a channel Lucky cannot post in', async () => {
        resolveRecapChannelMock.mockResolvedValue({
            reason: 'missing_permissions',
        })
        const result = await handleRecapChannel(
            client,
            cmd('recap_channel', { channelId: 'ch-1' }),
        )
        expect(result).toMatchObject({
            success: false,
            error: 'missing_permissions',
        })
        expect(enableRecapMock).not.toHaveBeenCalled()
    })

    it('refuses a guild this bot is not in', async () => {
        const result = await handleRecapChannel(
            client,
            cmd('recap_channel', { channelId: 'ch-1' }, 'other'),
        )
        expect(result).toMatchObject({
            success: false,
            error: 'guild_not_found',
        })
    })

    it('turns the recap off like /recap off', async () => {
        disableRecapMock.mockResolvedValue(true)
        const result = await handleRecapOff(client, cmd('recap_off'))
        expect(disableRecapMock).toHaveBeenCalledWith('g-1')
        expect(result).toMatchObject({ success: true, data: { wasOn: true } })
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'g-1',
            'recap_disabled',
            'dashboard',
        )
    })
})
