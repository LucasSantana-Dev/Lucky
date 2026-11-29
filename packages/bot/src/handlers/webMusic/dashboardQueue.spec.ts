import {
    ensureDashboardQueue,
    JOIN_FAILED_ERROR,
    NOT_IN_VOICE_ERROR,
} from './dashboardQueue'

const resolveGuildQueueMock = jest.fn()

jest.mock('@lucky/shared/config', () => ({
    ENVIRONMENT_CONFIG: { PLAYER: { CONNECTION_TIMEOUT: 1234 } },
}))
jest.mock('@lucky/shared/utils', () => ({ warnLog: jest.fn() }))
jest.mock('../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...args: unknown[]) => resolveGuildQueueMock(...args),
}))
jest.mock('../../services/musicManagement/queueLeaveOptions', () => ({
    queueLeaveOptionsFor: jest.fn(async () => ({ leaveOnEnd: true })),
}))

function setup(options: { inVoice?: boolean; connectFails?: boolean } = {}) {
    const voiceChannel = {
        id: 'vc-1',
        isVoiceBased: () => true,
        members: new Map([
            ['bot', { id: 'bot' }],
            ['user-1', { id: 'user-1' }],
        ]),
    }
    const connect = options.connectFails
        ? jest.fn().mockRejectedValue(new Error('no perms'))
        : jest.fn().mockResolvedValue(undefined)
    const queue = { connection: null, connect, delete: jest.fn() }
    const create = jest.fn(() => queue)
    const guild = {
        id: 'guild-1',
        voiceStates: {
            cache: {
                get: () =>
                    options.inVoice ? { channelId: 'vc-1' } : undefined,
            },
        },
        channels: {
            cache: {
                get: (id: string) => (id === 'vc-1' ? voiceChannel : undefined),
            },
        },
        members: { cache: { get: () => ({ user: { id: 'user-1' } }) } },
    }
    const client = { user: { id: 'bot' }, player: { nodes: { create } } }
    return { client, guild, queue, create, connect, voiceChannel }
}

const cmd = (data: Record<string, unknown> = {}) =>
    ({ id: 'c', guildId: 'guild-1', userId: 'user-1', data }) as any

describe('ensureDashboardQueue', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        resolveGuildQueueMock.mockReturnValue({ queue: null })
    })

    it('reuses the existing queue', async () => {
        const existing = { id: 'q' }
        resolveGuildQueueMock.mockReturnValue({ queue: existing })
        const { client, guild, create } = setup()
        const result = await ensureDashboardQueue(
            client as any,
            guild as any,
            cmd(),
        )
        expect(result).toEqual({ queue: existing })
        expect(create).not.toHaveBeenCalled()
    })

    it('asks the user to join voice when they are not in a channel', async () => {
        const { client, guild, create } = setup()
        const result = await ensureDashboardQueue(
            client as any,
            guild as any,
            cmd(),
        )
        expect(result).toEqual({ error: NOT_IN_VOICE_ERROR })
        expect(create).not.toHaveBeenCalled()
    })

    it("joins the requester's voice channel", async () => {
        const { client, guild, queue, create, connect, voiceChannel } = setup({
            inVoice: true,
        })
        const result = await ensureDashboardQueue(
            client as any,
            guild as any,
            cmd(),
        )
        expect(result).toEqual({ queue })
        expect(create).toHaveBeenCalledWith(
            guild,
            expect.objectContaining({
                metadata: expect.objectContaining({
                    channel: voiceChannel,
                    vcMemberIds: ['user-1'],
                }),
                connectionTimeout: 1234,
                leaveOnEnd: true,
            }),
        )
        expect(connect).toHaveBeenCalledWith(voiceChannel)
    })

    it('uses the channel the dashboard picked', async () => {
        const { client, guild, connect, voiceChannel } = setup()
        await ensureDashboardQueue(
            client as any,
            guild as any,
            cmd({ voiceChannelId: 'vc-1' }),
        )
        expect(connect).toHaveBeenCalledWith(voiceChannel)
    })

    it('drops the queue and reports when joining fails', async () => {
        const { client, guild, queue } = setup({
            inVoice: true,
            connectFails: true,
        })
        const result = await ensureDashboardQueue(
            client as any,
            guild as any,
            cmd(),
        )
        expect(result).toEqual({ error: JOIN_FAILED_ERROR })
        expect(queue.delete).toHaveBeenCalled()
    })
})
