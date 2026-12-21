import { partial } from '../../../tests/utils/partial.js'
import type { GuildQueue, Track } from 'discord-player'
import { registry } from '../../utils/monitoring/botRegistry'
import { beginPlayRequest } from '../../utils/monitoring/playRequest'
import type {
    MusicCommand,
    MusicCommandData,
    MusicCommandType,
} from '@lucky/shared/services'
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
    run: (_client: QueueHandlerClient) => Promise<{
        success: boolean
        error?: string
    }>
    expectedError: string
}

const missCases: QueueHandlerCase[] = [
    {
        name: 'handleQueueMove',
        run: (client) =>
            handleQueueMove(
                client,
                createCommand('queue_move', { from: 0, to: 1 }),
            ),
        expectedError: 'No active queue',
    },
    {
        name: 'handleQueueRemove',
        run: (client) =>
            handleQueueRemove(
                client,
                createCommand('queue_remove', { index: 0 }),
            ),
        expectedError: 'No active queue',
    },
    {
        name: 'handleQueueClear',
        run: (client) => handleQueueClear(client, createCommand('queue_clear')),
        expectedError: 'No active queue',
    },
]

function createCommand<T extends MusicCommandType>(
    type: T,
    data?: MusicCommandData<T>,
): MusicCommand<T> {
    return {
        id: 'cmd-1',
        guildId: 'guild-1',
        userId: 'user-1',
        type,
        timestamp: Date.now(),
        data,
    } as MusicCommand<T>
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
            const result = await testCase.run(client)

            expect(resolveGuildQueueMock).toHaveBeenCalledWith(
                client,
                'guild-1',
            )
            expect(result.success).toBe(false)
            expect(result.error).toBe(testCase.expectedError)
            expect(publishStateMock).not.toHaveBeenCalled()
        })
    }

    it('refuses a move or remove without positions, touching nothing', async () => {
        const clear = jest.fn()
        const removeTrack = jest.fn()
        resolveGuildQueueMock.mockReturnValue({
            queue: {
                tracks: { toArray: () => [{}, {}], clear },
                removeTrack,
            },
        })
        const client = createClient()

        const moved = await handleQueueMove(client, createCommand('queue_move'))
        const removed = await handleQueueRemove(
            client,
            createCommand('queue_remove'),
        )

        expect(moved.error).toBe('Invalid track positions')
        expect(removed.error).toBe('Invalid track index')
        expect(clear).not.toHaveBeenCalled()
        expect(removeTrack).not.toHaveBeenCalled()
    })

    it('cancels pending /play requests once on clear but preserves them on move', async () => {
        registry.resetMetrics()
        const first = partial<Track>({ title: 'First' })
        const second = partial<Track>({ title: 'Second' })
        const upcoming = [first, second]
        const queue = partial<GuildQueue>({
            tracks: {
                toArray: () => [...upcoming],
                clear: () => upcoming.splice(0),
            },
            addTrack: (track: Track) => upcoming.push(track),
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        for (const track of upcoming)
            beginPlayRequest(Date.now(), 'guild-1').resolved(track, true, queue)
        const client = createClient()

        await handleQueueMove(
            client,
            createCommand('queue_move', { from: 0, to: 1 }),
        )
        expect(upcoming).toEqual([second, first])
        const events = () =>
            registry.getSingleMetricAsString(
                'lucky_bot_play_request_events_total',
            )
        expect(await events()).not.toContain('stage="cancelled"')

        await handleQueueClear(client, createCommand('queue_clear'))
        expect(upcoming).toHaveLength(0)
        expect(await events()).toMatch(/stage="cancelled"[^}]*} 2\b/)
    })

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

        const result = await handleQueueClear(
            createClient(),
            createCommand('queue_clear'),
        )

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
        ;(client.player.search as jest.Mock).mockResolvedValue(
            partial({
                tracks: [song, { title: 'Rain ASMR' }],
                playlist: { title: 'Mix' },
            }),
        )

        const result = await handleImportPlaylist(
            client,
            createCommand('import_playlist', {
                url: 'https://youtube.com/playlist?list=1',
            }),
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
        ;(client.player.search as jest.Mock).mockResolvedValue(
            partial({
                tracks: [song],
                playlist: { title: 'Mix' },
            }),
        )
        const cmd = createCommand('import_playlist', {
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
        ;(client.player.search as jest.Mock).mockResolvedValue(
            partial({
                tracks: [{ title: 'Song' }],
            }),
        )

        const result = await handleImportPlaylist(
            client,
            createCommand('import_playlist', {
                url: 'https://open.spotify.com/playlist/1',
            }),
        )

        expect(result.success).toBe(false)
        expect(result.error).toBe(
            'Join a voice channel first, then import the playlist.',
        )
        expect(startInVoiceChannelMock).not.toHaveBeenCalled()
    })
})
