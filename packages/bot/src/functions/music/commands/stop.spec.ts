import stopCommand from './stop'

const requireGuildMock = jest.fn()
const requireQueueMock = jest.fn()
const requireDJRoleMock = jest.fn()
const requireSameVoiceChannelMock = jest.fn()
const interactionReplyMock = jest.fn()
const createSuccessEmbedMock = jest.fn()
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
const deleteSnapshotMock = jest.fn()
const clearSessionMoodCacheMock = jest.fn()

jest.mock('../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(async () =>
        jest
            .requireActual<typeof import('../../../i18n')>('../../../i18n')
            .translatorFor('en'),
    ),
}))
jest.mock('../../../utils/command/commandValidations', () => ({
    requireGuild: (...args: unknown[]) => requireGuildMock(...args),
    requireQueue: (...args: unknown[]) => requireQueueMock(...args),
    requireSameVoiceChannel: (...args: unknown[]) =>
        requireSameVoiceChannelMock(...args),
    requireDJRole: (...args: unknown[]) => requireDJRoleMock(...args),
    requireDJRoleInGuild: (...args: unknown[]) => requireDJRoleMock(...args),
}))

jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: (...args: unknown[]) => interactionReplyMock(...args),
}))

jest.mock('../../../utils/general/embeds', () => ({
    createSuccessEmbed: (...args: unknown[]) => createSuccessEmbedMock(...args),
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

jest.mock('../../../services/musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        deleteSnapshot: (...args: unknown[]) => deleteSnapshotMock(...args),
    },
}))

jest.mock('../../../services/musicRecommendation/autoplay/replenisher', () => ({
    clearSessionMoodCache: (...args: unknown[]) =>
        clearSessionMoodCacheMock(...args),
}))

const captureAutoplayTrackMock = jest.fn((track: any) =>
    track ? { trackKey: `key:${track.title}`, title: track.title } : null,
)
const maybePromptAutoplayFeedbackMock = jest.fn()

jest.mock(
    '../../../services/musicRecommendation/autoplayFeedbackPrompt',
    () => ({
        captureAutoplayTrack: (...args: unknown[]) =>
            captureAutoplayTrackMock(...(args as [any])),
        maybePromptAutoplayFeedback: (...args: unknown[]) =>
            maybePromptAutoplayFeedbackMock(...args),
    }),
)

function createInteraction(guildId = 'guild-1') {
    return { guildId, user: { tag: 'User#0001' } } as any
}

function createQueue(guildId = 'guild-1') {
    return {
        guild: { id: guildId },
        node: {
            stop: jest.fn(),
        },
        clear: jest.fn(),
        delete: jest.fn(),
    } as any
}

describe('stop command', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        requireGuildMock.mockResolvedValue(true)
        requireQueueMock.mockResolvedValue(true)
        requireSameVoiceChannelMock.mockResolvedValue(true)
        requireDJRoleMock.mockResolvedValue(true)
        interactionReplyMock.mockResolvedValue(undefined)
        createSuccessEmbedMock.mockReturnValue({ title: 'Playback stopped' })
        deleteSnapshotMock.mockResolvedValue(undefined)
        const queue = createQueue('guild-1')
        resolveGuildQueueMock.mockReturnValue({ queue })
    })

    it('refuses a member outside the bot voice channel without stopping (#3266)', async () => {
        const queue = createQueue('guild-1')
        resolveGuildQueueMock.mockReturnValue({ queue })
        requireSameVoiceChannelMock.mockResolvedValue(false)
        const interaction = createInteraction('guild-1')

        await stopCommand.execute({ interaction, client: {} as any })

        expect(requireSameVoiceChannelMock).toHaveBeenCalledWith(
            queue,
            interaction,
        )
        expect(queue.node.stop).not.toHaveBeenCalled()
        expect(queue.delete).not.toHaveBeenCalled()
        expect(markIntentionalStopMock).not.toHaveBeenCalled()
        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('clears session mood cache on successful stop', async () => {
        const queue = createQueue('guild-1')
        resolveGuildQueueMock.mockReturnValue({ queue })

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(clearSessionMoodCacheMock).toHaveBeenCalledWith('guild-1')
    })

    it('disarms the queue-end notice before deleting the queue', async () => {
        const queue = createQueue('guild-1')
        const callOrder: string[] = []
        disarmEndLeaveNoticeMock.mockImplementation(() =>
            callOrder.push('disarm'),
        )
        queue.delete.mockImplementation(() => callOrder.push('delete'))
        resolveGuildQueueMock.mockReturnValue({ queue })

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(disarmEndLeaveNoticeMock).toHaveBeenCalledWith('guild-1')
        expect(callOrder).toEqual(['disarm', 'delete'])
    })

    it('marks intentional stop', async () => {
        const queue = createQueue('guild-1')
        resolveGuildQueueMock.mockReturnValue({ queue })

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(markIntentionalStopMock).toHaveBeenCalledWith('guild-1')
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

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(clearStatusBeforeLeavingMock).toHaveBeenCalledWith(queue)
        expect(callOrder).toEqual(['status cleared', 'delete'])
    })

    it('deletes session snapshot', async () => {
        const queue = createQueue('guild-1')
        resolveGuildQueueMock.mockReturnValue({ queue })

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(deleteSnapshotMock).toHaveBeenCalledWith('guild-1')
    })

    it('stops the queue', async () => {
        const queue = createQueue('guild-1')
        resolveGuildQueueMock.mockReturnValue({ queue })

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(queue.node.stop).toHaveBeenCalled()
    })

    it('clears the queue', async () => {
        const queue = createQueue('guild-1')
        resolveGuildQueueMock.mockReturnValue({ queue })

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(queue.clear).toHaveBeenCalled()
    })

    it('deletes the queue', async () => {
        const queue = createQueue('guild-1')
        resolveGuildQueueMock.mockReturnValue({ queue })

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(queue.delete).toHaveBeenCalled()
    })

    it('returns early if guild check fails', async () => {
        requireGuildMock.mockResolvedValue(false)

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(requireQueueMock).not.toHaveBeenCalled()
        expect(clearSessionMoodCacheMock).not.toHaveBeenCalled()
    })

    it('returns early if queue check fails', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: null })
        requireQueueMock.mockResolvedValue(false)

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(clearSessionMoodCacheMock).not.toHaveBeenCalled()
    })

    it('returns early if DJ role check fails', async () => {
        requireDJRoleMock.mockResolvedValue(false)

        await stopCommand.execute({
            interaction: createInteraction('guild-1'),
            client: {} as any,
        })

        expect(clearSessionMoodCacheMock).not.toHaveBeenCalled()
    })

    it('captures the playing track before the queue is deleted and then asks', async () => {
        const queue = createQueue('guild-1')
        queue.currentTrack = { title: 'Autoplay Pick' }
        queue.delete.mockImplementation(() => {
            queue.currentTrack = null
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = createInteraction('guild-1')

        await stopCommand.execute({ interaction, client: {} as any })

        expect(maybePromptAutoplayFeedbackMock).toHaveBeenCalledWith(
            interaction,
            { trackKey: 'key:Autoplay Pick', title: 'Autoplay Pick' },
        )
    })
})
