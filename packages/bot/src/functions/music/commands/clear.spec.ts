import { GuildQueue, type Track } from 'discord-player'
import {
    expectReplacement,
    observeReplacementStart,
} from '../../../handlers/player/replacementHealth'
import { providerHealthService } from '../../../services/musicManagement/search/providerHealth'
import { partial } from '../../../../tests/utils/partial.js'
import clearCommand from './clear'

const requireGuildMock = jest.fn()
const requireQueueMock = jest.fn()
const interactionReplyMock = jest.fn()
const createSuccessEmbedMock = jest.fn((title: string, desc?: string) => ({
    title,
    description: desc,
}))
const createErrorEmbedMock = jest.fn((title: string, desc?: string) => ({
    title,
    description: desc,
}))
const resolveGuildQueueMock = jest.fn()
const debugLogMock = jest.fn()
const errorLogMock = jest.fn()
const setReplenishSuppressedMock = jest.fn()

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
    createSuccessEmbed: (...args: Parameters<typeof createSuccessEmbedMock>) =>
        createSuccessEmbedMock(...args),
    createErrorEmbed: (...args: Parameters<typeof createErrorEmbedMock>) =>
        createErrorEmbedMock(...args),
}))

jest.mock('../../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...args: unknown[]) => resolveGuildQueueMock(...args),
}))

jest.mock(
    '../../../services/musicManagement/replenishSuppressionStore',
    () => ({
        setReplenishSuppressed: (...args: unknown[]) =>
            setReplenishSuppressedMock(...args),
    }),
)

jest.mock('@lucky/shared/utils', () => ({
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
}))

function createQueue(trackCount: number = 5) {
    return {
        tracks: {
            size: trackCount,
        },
        clear: jest.fn(),
    } as any
}

function makeInteraction() {
    return {
        guildId: 'guild-1',
    } as any
}

describe('clear command', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        requireGuildMock.mockResolvedValue(true)
        requireQueueMock.mockResolvedValue(true)
    })

    it('does not credit a cached Track reused after clear without removal events', async () => {
        const queue = createQueue(1)
        const cached = partial<Track>({ url: 'https://example.test/track' })
        const store = [cached]
        queue.tracks.toArray = () => store.slice()
        queue.tracks.clear = () => store.splice(0)
        queue.history = { clear: jest.fn() }
        queue.clear = GuildQueue.prototype.clear
        resolveGuildQueueMock.mockReturnValue({ queue })
        const success = jest
            .spyOn(providerHealthService, 'recordSuccess')
            .mockImplementation(() => {})
        try {
            expectReplacement(queue, cached)
            await clearCommand.execute(
                partial({ client: {}, interaction: makeInteraction() }),
            )
            expect(store).toEqual([])
            store.push(cached)
            observeReplacementStart(queue, cached, false)
            expect(success).not.toHaveBeenCalled()
        } finally {
            success.mockRestore()
        }
    })

    it('refuses a member outside the bot voice channel (#3266)', async () => {
        requireSameVoiceChannelMock.mockResolvedValueOnce(false)
        const queue = createQueue(5)
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = makeInteraction()

        await clearCommand.execute({ client: {} as any, interaction } as any)

        expect(requireSameVoiceChannelMock).toHaveBeenCalledWith(
            queue,
            interaction,
        )
        expect(requireQueueMock).not.toHaveBeenCalled()
        expect(queue.clear).not.toHaveBeenCalled()
    })

    it('refuses a member without the DJ role', async () => {
        requireDJRoleMock.mockResolvedValueOnce(false)
        const queue = createQueue(5)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(requireDJRoleMock).toHaveBeenCalledWith(
            expect.objectContaining({ guildId: 'guild-1' }),
        )
        expect(queue.clear).not.toHaveBeenCalled()
        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('has correct command name', () => {
        expect(clearCommand.data.name).toBe('clear')
    })

    it('returns early when guild validation fails', async () => {
        requireGuildMock.mockResolvedValue(false)
        resolveGuildQueueMock.mockReturnValue({ queue: createQueue() })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('returns early when queue validation fails', async () => {
        requireQueueMock.mockResolvedValue(false)
        resolveGuildQueueMock.mockReturnValue({ queue: createQueue() })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('shows error when queue is empty', async () => {
        const queue = createQueue(0)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(createErrorEmbedMock).toHaveBeenCalledWith(
            'Empty queue',
            expect.stringContaining('already empty'),
        )
        expect(queue.clear).not.toHaveBeenCalled()
    })

    it('clears queue when tracks exist', async () => {
        const queue = createQueue(5)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(queue.clear).toHaveBeenCalled()
    })

    it('suppresses autoplay replenish after clearing (#1957)', async () => {
        const queue = createQueue(5)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(setReplenishSuppressedMock).toHaveBeenCalledWith(
            'guild-1',
            60 * 60 * 1_000,
        )
    })

    it('responds with success message and count', async () => {
        const queue = createQueue(5)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(createSuccessEmbedMock).toHaveBeenCalledWith(
            'Queue cleared',
            expect.stringContaining('5'),
        )
    })

    it('logs cleared track count', async () => {
        const queue = createQueue(5)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(debugLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('5'),
            }),
        )
    })

    it('includes guild ID in debug log', async () => {
        const queue = createQueue(3)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(debugLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('guild-1'),
            }),
        )
    })

    it('handles clear error gracefully', async () => {
        const queue = createQueue(5)
        queue.clear.mockImplementation(() => {
            throw new Error('Clear failed')
        })
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('Error in clear command'),
            }),
        )
        expect(createErrorEmbedMock).toHaveBeenCalledWith(
            'Error',
            expect.stringContaining('error occurred'),
        )
    })

    it('replies ephemeral on error', async () => {
        const queue = createQueue(5)
        queue.clear.mockImplementation(() => {
            throw new Error('Clear failed')
        })
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(interactionReplyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.objectContaining({
                    ephemeral: true,
                }),
            }),
        )
    })

    it('replies ephemeral when queue is empty', async () => {
        const queue = createQueue(0)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(interactionReplyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.objectContaining({
                    ephemeral: true,
                }),
            }),
        )
    })

    it('clears queue with 1 track', async () => {
        const queue = createQueue(1)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await clearCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(queue.clear).toHaveBeenCalled()
        expect(createSuccessEmbedMock).toHaveBeenCalledWith(
            'Queue cleared',
            expect.stringContaining('1'),
        )
    })
})
