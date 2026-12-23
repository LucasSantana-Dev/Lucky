import leaveCommand from './leave'

const requireGuildMock = jest.fn()
const requireQueueMock = jest.fn()
const interactionReplyMock = jest.fn()
const createSuccessEmbedMock = jest.fn()
const createErrorEmbedMock = jest.fn()
const resolveGuildQueueMock = jest.fn()
const markIntentionalStopMock = jest.fn()
const disarmEndLeaveNoticeMock = jest.fn()
const clearStatusBeforeLeavingMock = jest.fn(async (_queue: unknown) => {})
jest.mock('../../../handlers/player/voiceChannelStatusService', () => ({
    clearStatusBeforeLeaving: (queue: unknown) =>
        clearStatusBeforeLeavingMock(queue),
}))
jest.mock('../../../services/musicManagement/leaveNotice', () => ({
    disarmEndLeaveNotice: (...args: unknown[]) =>
        disarmEndLeaveNoticeMock(...args),
}))
const infoLogMock = jest.fn()
const debugLogMock = jest.fn()
const errorLogMock = jest.fn()

const requireSameVoiceChannelMock = jest.fn(async (..._args: unknown[]) => true)

jest.mock('../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(async () =>
        jest
            .requireActual<typeof import('../../../i18n')>('../../../i18n')
            .translatorFor('en'),
    ),
}))
const requireDJRoleMock = jest.fn(async (..._args: unknown[]) => true)

jest.mock('../../../utils/command/commandValidations', () => ({
    requireDJRoleHere: (...args: unknown[]) => requireDJRoleMock(...args),
    requireSameVoiceChannel: (...args: unknown[]) =>
        requireSameVoiceChannelMock(...args),
    requireGuild: (...args: unknown[]) => requireGuildMock(...args),
    requireQueue: (...args: unknown[]) => requireQueueMock(...args),
}))

jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: (...args: unknown[]) => interactionReplyMock(...args),
}))

jest.mock('../../../utils/general/embeds', () => ({
    createSuccessEmbed: (...args: unknown[]) => createSuccessEmbedMock(...args),
    createErrorEmbed: (...args: unknown[]) => createErrorEmbedMock(...args),
}))

jest.mock('../../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...args: unknown[]) => resolveGuildQueueMock(...args),
}))

jest.mock('../../../services/musicManagement/watchdog', () => ({
    musicWatchdogService: {
        markIntentionalStop: (...args: unknown[]) =>
            markIntentionalStopMock(...args),
    },
}))

jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => infoLogMock(...args),
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
}))

function createInteraction(guildId = 'guild-1') {
    return { guildId, user: { tag: 'User#0001' } } as any
}

function createQueue(guildId = 'guild-1') {
    return {
        guild: { id: guildId },
        delete: jest.fn(),
    }
}

describe('leave command', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        requireGuildMock.mockResolvedValue(true)
        interactionReplyMock.mockResolvedValue(undefined)
        createSuccessEmbedMock.mockReturnValue({ title: 'Goodbye!' })
    })

    it('refuses a member outside the bot voice channel (#3266)', async () => {
        requireSameVoiceChannelMock.mockResolvedValueOnce(false)
        const queue = createQueue()
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = createInteraction()

        await leaveCommand.execute({ interaction, client: {} as any })

        expect(requireSameVoiceChannelMock).toHaveBeenCalledWith(
            queue,
            interaction,
        )
        expect(requireQueueMock).not.toHaveBeenCalled()
        expect(markIntentionalStopMock).not.toHaveBeenCalled()
        expect(queue.delete).not.toHaveBeenCalled()
    })

    it('refuses a member without the DJ role', async () => {
        requireDJRoleMock.mockResolvedValueOnce(false)
        const queue = createQueue()
        resolveGuildQueueMock.mockReturnValue({ queue })

        await leaveCommand.execute({
            interaction: createInteraction(),
            client: {} as any,
        })

        expect(markIntentionalStopMock).not.toHaveBeenCalled()
        expect(queue.delete).not.toHaveBeenCalled()
    })

    it('marks intentional stop and deletes queue', async () => {
        const queue = createQueue()
        resolveGuildQueueMock.mockReturnValue({ queue })
        requireQueueMock.mockResolvedValue(true)

        await leaveCommand.execute({
            interaction: createInteraction(),
            client: {} as any,
        })

        expect(markIntentionalStopMock).toHaveBeenCalledWith('guild-1')
        expect(queue.delete).toHaveBeenCalled()
    })

    it('clears the channel status while still in the call', async () => {
        const queue = createQueue('guild-1')
        const callOrder: string[] = []
        clearStatusBeforeLeavingMock.mockImplementationOnce(async () => {
            await Promise.resolve()
            callOrder.push('status cleared')
        })
        queue.delete.mockImplementation(() => callOrder.push('delete'))
        resolveGuildQueueMock.mockReturnValue({ queue })
        requireQueueMock.mockResolvedValue(true)

        await leaveCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(clearStatusBeforeLeavingMock).toHaveBeenCalledWith(queue)
        expect(callOrder).toEqual(['status cleared', 'delete'])
    })

    it('disarms the queue-end notice before queue.delete', async () => {
        const queue = createQueue()
        const callOrder: string[] = []
        disarmEndLeaveNoticeMock.mockImplementation(() =>
            callOrder.push('disarm'),
        )
        queue.delete.mockImplementation(() => callOrder.push('delete'))
        resolveGuildQueueMock.mockReturnValue({ queue })
        requireQueueMock.mockResolvedValue(true)

        await leaveCommand.execute({
            interaction: createInteraction(),
            client: {} as any,
        })

        expect(disarmEndLeaveNoticeMock).toHaveBeenCalledWith('guild-1')
        expect(callOrder).toEqual(['disarm', 'delete'])
    })

    it('calls markIntentionalStop before queue.delete', async () => {
        const queue = createQueue()
        const callOrder: string[] = []
        markIntentionalStopMock.mockImplementation(() => callOrder.push('mark'))
        queue.delete.mockImplementation(() => callOrder.push('delete'))
        resolveGuildQueueMock.mockReturnValue({ queue })
        requireQueueMock.mockResolvedValue(true)

        await leaveCommand.execute({
            interaction: createInteraction(),
            client: {} as any,
        })

        expect(callOrder).toEqual(['mark', 'delete'])
    })

    it('replies with success embed after leaving', async () => {
        const queue = createQueue()
        resolveGuildQueueMock.mockReturnValue({ queue })
        requireQueueMock.mockResolvedValue(true)

        await leaveCommand.execute({
            interaction: createInteraction(),
            client: {} as any,
        })

        expect(interactionReplyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.objectContaining({ embeds: expect.any(Array) }),
            }),
        )
    })

    it('returns early when guild check fails', async () => {
        requireGuildMock.mockResolvedValue(false)

        await leaveCommand.execute({
            interaction: createInteraction(),
            client: {} as any,
        })

        expect(markIntentionalStopMock).not.toHaveBeenCalled()
    })

    it('returns early when queue check fails', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: null })
        requireQueueMock.mockResolvedValue(false)

        await leaveCommand.execute({
            interaction: createInteraction(),
            client: {} as any,
        })

        expect(markIntentionalStopMock).not.toHaveBeenCalled()
    })

    it('replies error embed when queue.delete throws', async () => {
        const queue = createQueue()
        queue.delete.mockImplementation(() => {
            throw new Error('delete failed')
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        requireQueueMock.mockResolvedValue(true)
        createErrorEmbedMock.mockReturnValue({ title: 'Error' })

        await leaveCommand.execute({
            interaction: createInteraction(),
            client: {} as any,
        })

        expect(errorLogMock).toHaveBeenCalled()
        expect(interactionReplyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.objectContaining({ ephemeral: true }),
            }),
        )
    })
})
