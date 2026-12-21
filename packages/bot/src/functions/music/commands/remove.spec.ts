import { partial } from '../../../../tests/utils/partial.js'
import { registry } from '../../../utils/monitoring/botRegistry'
import {
    beginPlayRequest,
    notePlayOutcome,
} from '../../../utils/monitoring/playRequest'
import removeCommand from './remove'

const requireGuildMock = jest.fn()
const requireSameVoiceChannelMock = jest.fn()
const requireQueueMock = jest.fn()
const requireCurrentTrackMock = jest.fn()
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
const recheckPrewarmHeadMock = jest.fn()

jest.mock('../../../handlers/player/prewarmIdentity', () => ({
    recheckPrewarmHead: (queue: unknown) => recheckPrewarmHeadMock(queue),
}))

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
    requireGuild: (...args: unknown[]) => requireGuildMock(...args),
    requireSameVoiceChannel: (...args: unknown[]) =>
        requireSameVoiceChannelMock(...args),
    requireQueue: (...args: unknown[]) => requireQueueMock(...args),
    requireCurrentTrack: (...args: unknown[]) =>
        requireCurrentTrackMock(...args),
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

function createQueue(trackCount: number = 3) {
    const tracks = Array.from({ length: trackCount }, (_, i) => ({
        title: `Track ${i + 1}`,
        author: `Artist ${i + 1}`,
        index: i,
    }))
    return {
        tracks: {
            size: trackCount,
            toArray: jest.fn().mockReturnValue(tracks),
            remove: jest.fn(),
        },
        currentTrack: { title: 'Current', author: 'Current Artist' },
    } as any
}

function makeInteraction(position: number | null = null) {
    return {
        guildId: 'guild-1',
        options: {
            getInteger: jest.fn().mockReturnValue(position),
        },
    } as any
}

describe('remove command', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        requireGuildMock.mockResolvedValue(true)
        requireSameVoiceChannelMock.mockResolvedValue(true)
        requireQueueMock.mockResolvedValue(true)
        requireCurrentTrackMock.mockResolvedValue(true)
    })

    it('has correct command name', () => {
        expect(removeCommand.data.name).toBe('remove')
    })

    it('returns early when guild validation fails', async () => {
        requireGuildMock.mockResolvedValue(false)
        resolveGuildQueueMock.mockReturnValue({ queue: createQueue() })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(1),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('returns early when voice channel validation fails', async () => {
        requireSameVoiceChannelMock.mockResolvedValue(false)
        resolveGuildQueueMock.mockReturnValue({ queue: createQueue() })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(1),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('refuses a member without the DJ role before touching the queue', async () => {
        requireDJRoleMock.mockResolvedValueOnce(false)
        const queue = createQueue()
        resolveGuildQueueMock.mockReturnValue({ queue })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(1),
        } as any)

        expect(requireDJRoleMock).toHaveBeenCalledWith(
            expect.objectContaining({ guildId: 'guild-1' }),
        )
        expect(queue.tracks.remove).not.toHaveBeenCalled()
        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('returns early when queue validation fails', async () => {
        requireQueueMock.mockResolvedValue(false)
        resolveGuildQueueMock.mockReturnValue({ queue: createQueue() })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(1),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('returns early when no current track', async () => {
        requireCurrentTrackMock.mockResolvedValue(false)
        resolveGuildQueueMock.mockReturnValue({ queue: createQueue() })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(1),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('removes track at valid position', async () => {
        const queue = createQueue(3)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(1),
        } as any)

        expect(queue.tracks.remove).toHaveBeenCalled()
        expect(createSuccessEmbedMock).toHaveBeenCalledWith(
            'Song removed',
            expect.stringContaining('Track 1'),
        )
    })

    it('cancels only the removed /play request while the Queue stays active', async () => {
        registry.resetMetrics()
        const queue = createQueue(2)
        const tracks = queue.tracks.toArray()
        const [kept, removed] = tracks
        queue.tracks.remove.mockImplementationOnce(() => tracks.pop())
        resolveGuildQueueMock.mockReturnValue({ queue })
        for (const track of tracks)
            beginPlayRequest(Date.now(), 'guild-1').resolved(track, true, queue)

        await removeCommand.execute(
            partial({ client: {}, interaction: makeInteraction(2) }),
        )

        expect(tracks).toEqual([kept])
        notePlayOutcome(removed, 'failed', queue)
        notePlayOutcome(kept, 'started', queue)
        const events = await registry.getSingleMetricAsString(
            'lucky_bot_play_request_events_total',
        )
        expect(events).toMatch(/stage="cancelled"[^}]*} 1\b/)
        expect(events).toMatch(/stage="started_queued"[^}]*} 1\b/)
    })

    it.each([
        [1, 'Track 2'],
        [2, 'Track 1'],
    ])(
        'rechecks the new queue head after removing position %d',
        async (position, expectedHead) => {
            const queue = createQueue(3)
            const tracks = queue.tracks.toArray()
            queue.tracks.remove.mockImplementation(
                (matches: (track: unknown, index: number) => boolean) => {
                    tracks.splice(tracks.findIndex(matches), 1)
                },
            )
            recheckPrewarmHeadMock.mockImplementationOnce(() => {
                expect(tracks[0].title).toBe(expectedHead)
            })
            resolveGuildQueueMock.mockReturnValue({ queue })

            await removeCommand.execute({
                client: {} as any,
                interaction: makeInteraction(position),
            } as any)

            expect(recheckPrewarmHeadMock).toHaveBeenCalledWith(queue)
        },
    )

    it('converts 1-based position to 0-based index', async () => {
        const queue = createQueue(3)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(2),
        } as any)

        expect(queue.tracks.remove).toHaveBeenCalledWith(expect.any(Function))
        const removeCallback = queue.tracks.remove.mock.calls[0][0]
        expect(removeCallback(null, 1)).toBe(true)
        expect(removeCallback(null, 0)).toBe(false)
    })

    it('rejects position 0', async () => {
        const queue = createQueue(3)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(0),
        } as any)

        expect(createErrorEmbedMock).toHaveBeenCalledWith(
            'Error',
            'Invalid position!',
        )
        expect(queue.tracks.remove).not.toHaveBeenCalled()
    })

    it('rejects position beyond queue size', async () => {
        const queue = createQueue(3)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(5),
        } as any)

        expect(createErrorEmbedMock).toHaveBeenCalledWith(
            'Error',
            'Invalid position!',
        )
        expect(queue.tracks.remove).not.toHaveBeenCalled()
    })

    it('rejects negative position', async () => {
        const queue = createQueue(3)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(-1),
        } as any)

        expect(createErrorEmbedMock).toHaveBeenCalledWith(
            'Error',
            'Invalid position!',
        )
    })

    it('handles empty queue', async () => {
        const queue = createQueue(0)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(1),
        } as any)

        expect(createErrorEmbedMock).toHaveBeenCalledWith(
            'Error',
            'The queue is empty!',
        )
        expect(queue.tracks.remove).not.toHaveBeenCalled()
    })

    it('responds with removed track details', async () => {
        const queue = createQueue(3)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(1),
        } as any)

        expect(interactionReplyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.objectContaining({
                    embeds: expect.any(Array),
                }),
            }),
        )
    })

    it('shows track title and author in response', async () => {
        const queue = createQueue(3)
        resolveGuildQueueMock.mockReturnValue({ queue })

        await removeCommand.execute({
            client: {} as any,
            interaction: makeInteraction(2),
        } as any)

        expect(createSuccessEmbedMock).toHaveBeenCalledWith(
            'Song removed',
            expect.stringContaining('Track 2'),
        )
    })
})
