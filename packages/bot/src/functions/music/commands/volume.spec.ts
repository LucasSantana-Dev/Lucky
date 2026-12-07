import volumeCommand from './volume'
import {
    clearChosenVolumes,
    rememberChosenVolume,
} from '../../../handlers/player/chosenVolume'

const requireGuildMock = jest.fn()
const requireDJRoleMock = jest.fn()
const requireQueueMock = jest.fn()
const requireCurrentTrackMock = jest.fn()
const requireIsPlayingMock = jest.fn()
const interactionReplyMock = jest.fn()
const resolveGuildQueueMock = jest.fn()
const createSuccessEmbedMock = jest.fn((title: string, desc?: string) => ({
    title,
    description: desc,
}))
const createErrorEmbedMock = jest.fn((title: string, desc?: string) => ({
    title,
    description: desc,
}))

const requireSameVoiceChannelMock = jest.fn(async (..._args: unknown[]) => true)

jest.mock('../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(async () =>
        jest
            .requireActual<typeof import('../../../i18n')>('../../../i18n')
            .translatorFor('en'),
    ),
}))
jest.mock('../../../utils/command/commandValidations', () => ({
    requireSameVoiceChannel: (...args: unknown[]) =>
        requireSameVoiceChannelMock(...args),
    requireGuild: (...args: unknown[]) => requireGuildMock(...args),
    requireQueue: (...args: unknown[]) => requireQueueMock(...args),
    requireCurrentTrack: (...args: unknown[]) =>
        requireCurrentTrackMock(...args),
    requireIsPlaying: (...args: unknown[]) => requireIsPlayingMock(...args),
    requireDJRoleInGuild: (...args: unknown[]) => requireDJRoleMock(...args),
}))

jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: (...args: unknown[]) => interactionReplyMock(...args),
}))

jest.mock('../../../utils/general/embeds', () => ({
    createSuccessEmbed: (...args: Parameters<typeof createSuccessEmbedMock>) =>
        createSuccessEmbedMock(...args),
    createErrorEmbed: (...args: Parameters<typeof createErrorEmbedMock>) =>
        createErrorEmbedMock(...args),
}))

const setChosenVolumeMock = jest.fn()
jest.mock('../../../handlers/player/transitionFade', () => ({
    setChosenVolume: (...a: unknown[]) => setChosenVolumeMock(...a),
}))
jest.mock('../../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...args: unknown[]) => resolveGuildQueueMock(...args),
}))

function createQueue(volume = 50) {
    return {
        guild: { id: 'guild-1' },
        node: {
            volume,
            setVolume: jest.fn(),
        },
    } as any
}

function makeInteraction(value: number | null = null) {
    return {
        guildId: 'guild-1',
        options: {
            getInteger: jest.fn().mockReturnValue(value),
        },
    } as any
}

describe('volume command', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        clearChosenVolumes()
        requireGuildMock.mockResolvedValue(true)
        requireDJRoleMock.mockResolvedValue(true)
        requireQueueMock.mockResolvedValue(true)
        requireCurrentTrackMock.mockResolvedValue(true)
        requireIsPlayingMock.mockResolvedValue(true)
    })

    it('refuses a member outside the bot voice channel (#3266)', async () => {
        requireSameVoiceChannelMock.mockResolvedValueOnce(false)
        const queue = createQueue()
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = makeInteraction(80)

        await volumeCommand.execute({ client: {} as any, interaction } as any)

        expect(requireSameVoiceChannelMock).toHaveBeenCalledWith(
            queue,
            interaction,
        )
        expect(requireQueueMock).not.toHaveBeenCalled()
        expect(setChosenVolumeMock).not.toHaveBeenCalled()
        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('has correct command name', () => {
        expect(volumeCommand.data.name).toBe('volume')
    })

    it('returns early when guild validation fails', async () => {
        requireGuildMock.mockResolvedValue(false)
        resolveGuildQueueMock.mockReturnValue({ queue: createQueue() })

        await volumeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('returns early when queue validation fails', async () => {
        requireQueueMock.mockResolvedValue(false)
        resolveGuildQueueMock.mockReturnValue({ queue: createQueue() })

        await volumeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('returns early when no current track', async () => {
        requireCurrentTrackMock.mockResolvedValue(false)
        resolveGuildQueueMock.mockReturnValue({ queue: createQueue() })

        await volumeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('shows the chosen volume, not the faded level, when no value provided', async () => {
        // node.volume is the fade's current step; the chosen level is 75.
        const queue = createQueue(12)
        rememberChosenVolume('guild-1', 75)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await volumeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(null),
        } as any)

        expect(createSuccessEmbedMock).toHaveBeenCalledWith(
            'Current volume',
            expect.stringContaining('75%'),
        )
        expect(setChosenVolumeMock).not.toHaveBeenCalled()
    })

    it('sets volume to valid value', async () => {
        const queue = createQueue(50)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await volumeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(80),
        } as any)

        // Through the fade, so a running ramp picks the new level up.
        expect(setChosenVolumeMock).toHaveBeenCalledWith(queue, 80)
        expect(createSuccessEmbedMock).toHaveBeenCalledWith(
            'Volume changed',
            expect.stringContaining('80%'),
        )
    })

    it('sets volume to maximum (200)', async () => {
        const queue = createQueue(50)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await volumeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(200),
        } as any)

        expect(setChosenVolumeMock).toHaveBeenCalledWith(queue, 200)
    })

    it('rejects volume above 200', async () => {
        const queue = createQueue(50)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await volumeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(201),
        } as any)

        expect(createErrorEmbedMock).toHaveBeenCalledWith(
            'Error',
            expect.stringContaining('between 1 and 200'),
        )
        expect(setChosenVolumeMock).not.toHaveBeenCalled()
    })

    it('rejects volume below 1', async () => {
        const queue = createQueue(50)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await volumeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(0),
        } as any)

        expect(createErrorEmbedMock).toHaveBeenCalledWith(
            'Error',
            expect.stringContaining('between 1 and 200'),
        )
    })
})
