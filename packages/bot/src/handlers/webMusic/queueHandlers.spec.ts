import {
    handleImportPlaylist,
    handleQueueClear,
    handleQueueMove,
    handleQueueRemove,
} from './queueHandlers'

const publishStateMock = jest.fn()
const buildQueueStateMock = jest.fn()
const resolveGuildQueueMock = jest.fn()
type QueueHandlerClient = Parameters<typeof handleQueueMove>[0]
type QueueHandlerCommand = Parameters<typeof handleQueueMove>[1]

jest.mock('@lucky/shared/services', () => ({
    musicControlService: {
        publishState: (...args: unknown[]) => publishStateMock(...args),
    },
}))

jest.mock('./mappers', () => ({
    buildQueueState: (...args: unknown[]) => buildQueueStateMock(...args),
}))

jest.mock('../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...args: unknown[]) => resolveGuildQueueMock(...args),
}))

const dashboardVoiceChannelMock = jest.fn()
const startInVoiceChannelMock = jest.fn()
jest.mock('./voiceJoin', () => ({
    dashboardVoiceChannel: (...args: unknown[]) =>
        dashboardVoiceChannelMock(...args),
    startInVoiceChannel: (...args: unknown[]) =>
        startInVoiceChannelMock(...args),
}))

type QueueHandlerCase = {
    name: string
    run: (
        _client: QueueHandlerClient,
        _cmd: QueueHandlerCommand,
    ) => Promise<{
        success: boolean
        error?: string
    }>
    data: Record<string, unknown>
    expectedError: string
}

const missCases: QueueHandlerCase[] = [
    {
        name: 'handleQueueMove',
        run: handleQueueMove,
        data: { from: 0, to: 1 },
        expectedError: 'No active queue',
    },
    {
        name: 'handleQueueRemove',
        run: handleQueueRemove,
        data: { index: 0 },
        expectedError: 'No active queue',
    },
    {
        name: 'handleQueueClear',
        run: handleQueueClear,
        data: {},
        expectedError: 'No active queue',
    },
]

function createCommand(data: Record<string, unknown>): QueueHandlerCommand {
    return {
        id: 'cmd-1',
        guildId: 'guild-1',
        userId: 'user-1',
        type: 'queue_clear',
        timestamp: Date.now(),
        data,
    }
}

function createClient(): QueueHandlerClient {
    return {
        player: {
            search: jest.fn(),
        },
        guilds: { cache: new Map([['guild-1', { id: 'guild-1' }]]) },
    } as unknown as QueueHandlerClient
}

describe('web music queueHandlers queue resolution', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        buildQueueStateMock.mockResolvedValue({ guildId: 'guild-1' })
        resolveGuildQueueMock.mockReturnValue({
            queue: null,
            source: 'miss',
            diagnostics: {
                guildId: 'guild-1',
                cacheSize: 0,
                cacheSampleKeys: [],
            },
        })
    })

    for (const testCase of missCases) {
        it(`returns queue miss error in ${testCase.name}`, async () => {
            const client = createClient()
            const result = await testCase.run(
                client,
                createCommand(testCase.data),
            )

            expect(resolveGuildQueueMock).toHaveBeenCalledWith(
                client,
                'guild-1',
            )
            expect(result.success).toBe(false)
            expect(result.error).toBe(testCase.expectedError)
            expect(publishStateMock).not.toHaveBeenCalled()
        })
    }

    it('publishes state when queue clear resolves queue', async () => {
        const clear = jest.fn()
        const queue = {
            tracks: {
                clear,
            },
        }
        resolveGuildQueueMock.mockReturnValue({
            queue,
            source: 'cache.guild',
            diagnostics: {
                guildId: 'guild-1',
                cacheSize: 1,
                cacheSampleKeys: ['guild-1'],
            },
        })

        const result = await handleQueueClear(createClient(), createCommand({}))

        expect(clear).toHaveBeenCalled()
        expect(buildQueueStateMock).toHaveBeenCalled()
        expect(publishStateMock).toHaveBeenCalledWith({ guildId: 'guild-1' })
        expect(result.success).toBe(true)
    })

    it('counts only the imported tracks left after the ASMR filter (#3001)', async () => {
        const song = { title: 'Song' }
        const addTrack = jest.fn()
        resolveGuildQueueMock.mockReturnValue({
            queue: {
                addTrack,
                channel: { id: 'voice-1' },
                node: { isPlaying: () => true, isPaused: () => false },
            },
        })
        const client = createClient()
        ;(client.player.search as jest.Mock).mockResolvedValue({
            tracks: [song, { title: 'Rain ASMR' }],
            playlist: { title: 'Mix' },
        } as never)

        const result = await handleImportPlaylist(
            client,
            createCommand({ url: 'https://youtube.com/playlist?list=1' }),
        )

        expect(addTrack).toHaveBeenCalledTimes(1)
        expect(addTrack).toHaveBeenCalledWith(song)
        expect(
            (result as { data?: { tracksAdded?: number } }).data?.tracksAdded,
        ).toBe(1)
    })

    it('joins the requester voice channel to import with nothing playing', async () => {
        const song = { title: 'Song' }
        const channel = { id: 'voice-1' }
        dashboardVoiceChannelMock.mockReturnValue(channel)
        startInVoiceChannelMock.mockResolvedValue(undefined)
        const client = createClient()
        ;(client.player.search as jest.Mock).mockResolvedValue({
            tracks: [song],
            playlist: { title: 'Mix' },
        } as never)
        const cmd = createCommand({
            url: 'https://open.spotify.com/playlist/1',
        })

        const result = await handleImportPlaylist(client, cmd)

        expect(dashboardVoiceChannelMock).toHaveBeenCalledWith(
            { id: 'guild-1' },
            undefined,
            'user-1',
        )
        expect(startInVoiceChannelMock).toHaveBeenCalledWith(
            client,
            { id: 'guild-1' },
            channel,
            cmd,
            [song],
        )
        expect(result.success).toBe(true)
        expect(publishStateMock).toHaveBeenCalled()
    })

    it('asks to join a voice channel when importing with nothing playing', async () => {
        dashboardVoiceChannelMock.mockReturnValue(null)
        const client = createClient()
        ;(client.player.search as jest.Mock).mockResolvedValue({
            tracks: [{ title: 'Song' }],
        } as never)

        const result = await handleImportPlaylist(
            client,
            createCommand({ url: 'https://open.spotify.com/playlist/1' }),
        )

        expect(result.success).toBe(false)
        expect(result.error).toBe(
            'Join a voice channel first, then import the playlist.',
        )
        expect(startInVoiceChannelMock).not.toHaveBeenCalled()
    })
})
