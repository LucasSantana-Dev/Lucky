import nowplayingCommand from './nowplaying'

const requireQueueMock = jest.fn()
const requireCurrentTrackMock = jest.fn()
const interactionReplyMock = jest.fn()
const resolveGuildQueueMock = jest.fn()
const playerTrackToDataMock = jest.fn((track: unknown) => ({
    title: (track as { title: string }).title,
}))
const buildTrackEmbedMock = jest.fn(() => ({ embed: 'nowplaying' }))

jest.mock('../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(async () =>
        jest
            .requireActual<typeof import('../../../i18n')>('../../../i18n')
            .translatorFor('en'),
    ),
}))
jest.mock('../../../utils/command/commandValidations', () => ({
    requireQueue: (...args: unknown[]) => requireQueueMock(...args),
    requireCurrentTrack: (...args: unknown[]) =>
        requireCurrentTrackMock(...args),
}))

jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: (...args: unknown[]) => interactionReplyMock(...args),
}))

jest.mock('../../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...args: unknown[]) => resolveGuildQueueMock(...args),
}))

jest.mock('../../../utils/general/responseEmbeds', () => ({
    playerTrackToData: (...args: Parameters<typeof playerTrackToDataMock>) =>
        playerTrackToDataMock(...args),
    buildTrackEmbed: (...args: Parameters<typeof buildTrackEmbedMock>) =>
        buildTrackEmbedMock(...args),
}))

function makeInteraction() {
    return {
        guildId: 'guild-1',
        user: {
            username: 'TestUser',
            displayAvatarURL: jest.fn(() => 'http://avatar'),
        },
    } as any
}

describe('nowplaying command', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        requireQueueMock.mockResolvedValue(true)
        requireCurrentTrackMock.mockResolvedValue(true)
    })

    it('has correct command name and description', () => {
        expect(nowplayingCommand.data.name).toBe('nowplaying')
        expect(nowplayingCommand.data.description).toContain(
            'currently playing',
        )
    })

    it('returns early when queue validation fails', async () => {
        requireQueueMock.mockResolvedValue(false)
        resolveGuildQueueMock.mockReturnValue({ queue: null })

        await nowplayingCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('returns early when no current track', async () => {
        requireCurrentTrackMock.mockResolvedValue(false)
        const queue = { currentTrack: null }
        resolveGuildQueueMock.mockReturnValue({ queue })

        await nowplayingCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('replies with track embed including a progress bar when track is playing', async () => {
        const track = { title: 'Bohemian Rhapsody', author: 'Queen' }
        const createProgressBar = jest.fn(() => '00:30 ┃🔘▬▬ 05:55')
        const queue = { currentTrack: track, node: { createProgressBar } }
        resolveGuildQueueMock.mockReturnValue({ queue })

        await nowplayingCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        expect(playerTrackToDataMock).toHaveBeenCalledWith(track)
        expect(createProgressBar).toHaveBeenCalledWith({
            length: 18,
            timecodes: true,
        })
        const [, status, user, options] = buildTrackEmbedMock.mock
            .calls[0] as unknown as [
            unknown,
            string,
            unknown,
            { progressBar: string | null },
        ]
        expect(status).toBe('playing')
        expect(user).toMatchObject({ tag: 'TestUser' })
        expect(options).toMatchObject({ progressBar: '00:30 ┃🔘▬▬ 05:55' })
        expect(interactionReplyMock).toHaveBeenCalled()
    })

    it('passes a null progress bar for a livestream (no position)', async () => {
        const track = { title: 'Lofi Radio', author: 'Chillhop' }
        const queue = {
            currentTrack: track,
            node: { createProgressBar: jest.fn(() => null) },
        }
        resolveGuildQueueMock.mockReturnValue({ queue })

        await nowplayingCommand.execute({
            client: {} as any,
            interaction: makeInteraction(),
        } as any)

        const [, , , options] = buildTrackEmbedMock.mock
            .calls[0] as unknown as [
            unknown,
            string,
            unknown,
            { progressBar: string | null },
        ]
        expect(options).toMatchObject({ progressBar: null })
    })
})
