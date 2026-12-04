const requireGuildMock = jest.fn()
const requireQueueMock = jest.fn()
const requireCurrentTrackMock = jest.fn()
const requireDJRoleInGuildMock = jest.fn()
const requireSameVoiceChannelMock = jest.fn()
const interactionReplyMock = jest.fn()
const resolveGuildQueueMock = jest.fn()
const moveTrackInQueueMock = jest.fn()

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
    requireDJRoleInGuild: (...args: unknown[]) =>
        requireDJRoleInGuildMock(...args),
    requireGuild: (...args: unknown[]) => requireGuildMock(...args),
    requireQueue: (...args: unknown[]) => requireQueueMock(...args),
    requireCurrentTrack: (...args: unknown[]) =>
        requireCurrentTrackMock(...args),
}))

jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: (...args: unknown[]) => interactionReplyMock(...args),
}))

jest.mock('../../../utils/general/embeds', () => ({
    createSuccessEmbed: (title: string, description?: string) => ({
        kind: 'success',
        title,
        description,
    }),
    createErrorEmbed: (title: string, description?: string) => ({
        kind: 'error',
        title,
        description,
    }),
}))

jest.mock('../../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...args: unknown[]) => resolveGuildQueueMock(...args),
}))

jest.mock('../../../services/musicManagement/queueEditOps', () => ({
    moveTrackInQueue: (...args: unknown[]) => moveTrackInQueueMock(...args),
}))

import moveCommand from './move'

function createInteraction(from: number, to: number) {
    return {
        guildId: 'guild-1',
        user: { id: 'user-1' },
        options: {
            getInteger: jest.fn((name: string) =>
                name === 'from' ? from : to,
            ),
        },
    } as any
}

function createQueue(size = 5) {
    return { guild: { id: 'guild-1' }, tracks: { size } } as any
}

async function run(from: number, to: number, queue = createQueue()) {
    resolveGuildQueueMock.mockReturnValue({ queue })
    await moveCommand.execute({
        client: {},
        interaction: createInteraction(from, to),
    } as any)
    return queue
}

function lastEmbed() {
    const call = interactionReplyMock.mock.calls.at(-1)?.[0]
    return call?.content.embeds[0]
}

describe('move command', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        requireGuildMock.mockResolvedValue(true)
        requireSameVoiceChannelMock.mockResolvedValue(true)
        requireDJRoleInGuildMock.mockResolvedValue(true)
        requireQueueMock.mockResolvedValue(true)
        requireCurrentTrackMock.mockResolvedValue(true)
        moveTrackInQueueMock.mockResolvedValue({ title: 'Song 3' })
    })

    it('keeps 1-based positions in the picker', () => {
        const json = moveCommand.data.toJSON() as {
            options: { name: string; min_value?: number }[]
        }
        expect(json.options.map((o) => [o.name, o.min_value])).toEqual([
            ['from', 1],
            ['to', 1],
        ])
    })

    it('moves with the shared queue op, 1 = next', async () => {
        const queue = await run(3, 1)

        expect(moveTrackInQueueMock).toHaveBeenCalledWith(queue, 2, 0)
        expect(lastEmbed()).toEqual({
            kind: 'success',
            title: 'Song moved',
            description: '**Song 3** is now at position 1.',
        })
    })

    it('refuses a member outside the bot voice channel (#3266)', async () => {
        requireSameVoiceChannelMock.mockResolvedValueOnce(false)
        await run(3, 1)
        expect(requireDJRoleInGuildMock).not.toHaveBeenCalled()
        expect(moveTrackInQueueMock).not.toHaveBeenCalled()
    })

    it('refuses a member without the DJ role', async () => {
        requireDJRoleInGuildMock.mockResolvedValueOnce(false)
        await run(3, 1)
        expect(moveTrackInQueueMock).not.toHaveBeenCalled()
        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it.each([
        [0, 1],
        [6, 1],
        [1, 6],
    ])('names the valid range for %i -> %i', async (from, to) => {
        await run(from, to)
        expect(moveTrackInQueueMock).not.toHaveBeenCalled()
        expect(lastEmbed().description).toBe(
            'Pick positions from 1 to 5. `/queue` shows the numbers.',
        )
    })

    it('says so when the song is already there', async () => {
        await run(2, 2)
        expect(moveTrackInQueueMock).not.toHaveBeenCalled()
        expect(lastEmbed().description).toBe(
            'That song is already at position 2.',
        )
    })

    it('says so when nothing is waiting', async () => {
        await run(1, 1, createQueue(0))
        expect(lastEmbed().description).toBe(
            'There are no songs waiting in the queue to move.',
        )
    })

    it('reports a failed move instead of a success', async () => {
        moveTrackInQueueMock.mockResolvedValueOnce(null)
        await run(3, 1)
        expect(lastEmbed()).toMatchObject({ kind: 'error' })
        expect(lastEmbed().description).toBe(
            "Couldn't move that song. Try again.",
        )
    })

    it.each([
        ['guild', requireGuildMock],
        ['queue', requireQueueMock],
        ['current track', requireCurrentTrackMock],
    ])('stops when the %s check fails', async (_name, mock) => {
        mock.mockResolvedValueOnce(false)
        await run(3, 1)
        expect(moveTrackInQueueMock).not.toHaveBeenCalled()
    })
})
