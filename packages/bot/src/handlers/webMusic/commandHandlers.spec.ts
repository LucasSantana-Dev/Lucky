import { pendingRequest } from '../../services/musicManagement/playRequestEvidence'
import {
    handlePause,
    handleStop,
    handleSkip,
    handlePrevious,
    handlePlay,
    handleRepeat,
    handleVolume,
    handleSeek,
} from './commandHandlers'
import { repeatModeToEnum } from './mappers'
import { QueueRepeatMode } from 'discord-player'

const publishStateMock = jest.fn()
const buildQueueStateMock = jest.fn()
const resolveGuildQueueMock = jest.fn()
const setReplenishSuppressedMock = jest.fn()
const isHostedYoutubeEnabledMock = jest.fn(() => true)
const FAKE_BLOCKED_EXTRACTORS = ['blocked-spotify', 'blocked-attachment']

jest.mock('discord-player', () => ({
    QueryType: {
        YOUTUBE_SEARCH: 'youtubeSearch',
        SOUNDCLOUD_SEARCH: 'soundcloudSearch',
    },
    QueueRepeatMode: { OFF: 0, TRACK: 1, QUEUE: 2, AUTOPLAY: 3 },
}))

const resumeAutoplayMock = jest.fn()
jest.mock('../player/autoplayFailureStreak', () => ({
    resumeAutoplay: (...args: unknown[]) => resumeAutoplayMock(...args),
}))

jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
}))

jest.mock('@lucky/shared/config', () => ({
    ENVIRONMENT_CONFIG: { PLAYER: { CONNECTION_TIMEOUT: 30_000 } },
}))

jest.mock('../../services/musicManagement/queueLeaveOptions', () => ({
    queueLeaveOptionsFor: jest.fn(async () => ({ leaveOnEnd: true })),
}))

jest.mock(
    '../../functions/music/commands/play/handlers/resolveProvider',
    () => ({
        TEXT_SEARCH_BLOCKED_EXTRACTORS: [
            'blocked-spotify',
            'blocked-attachment',
        ],
        SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS: [
            'blocked-spotify',
            'blocked-attachment',
            'blocked-youtubei',
        ],
    }),
)

jest.mock('../../functions/music/commands/play/queryUtils', () => ({
    isUrl: (query: string) => /^https?:\/\//i.test(query),
}))

jest.mock('../../config/featureFlags', () => ({
    isHostedYoutubeEnabled: () => isHostedYoutubeEnabledMock(),
}))

jest.mock('@lucky/shared/services', () => ({
    musicControlService: {
        publishState: (...args: unknown[]) => publishStateMock(...args),
    },
}))

jest.mock('./mappers', () => ({
    buildQueueState: (...args: unknown[]) => buildQueueStateMock(...args),
    repeatModeToEnum: jest.fn(() => 0),
}))

jest.mock('../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...args: unknown[]) => resolveGuildQueueMock(...args),
}))

jest.mock('../../services/musicManagement/replenishSuppressionStore', () => ({
    setReplenishSuppressed: (...args: unknown[]) =>
        setReplenishSuppressedMock(...args),
}))

const disarmEndLeaveNoticeMock = jest.fn()
jest.mock('../../services/musicManagement/leaveNotice', () => ({
    disarmEndLeaveNotice: (...args: unknown[]) =>
        disarmEndLeaveNoticeMock(...args),
}))

const markIntentionalStopMock = jest.fn()
jest.mock('../../services/musicManagement/watchdog', () => ({
    musicWatchdogService: {
        markIntentionalStop: (...args: unknown[]) =>
            markIntentionalStopMock(...args),
    },
}))

const clearStatusBeforeLeavingMock = jest.fn(async (_queue: unknown) => {})
jest.mock('../player/voiceChannelStatusService', () => ({
    clearStatusBeforeLeaving: (queue: unknown) =>
        clearStatusBeforeLeavingMock(queue),
}))
const deleteSnapshotMock = jest.fn(async (_guildId: string) => undefined)
jest.mock('../../services/musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        deleteSnapshot: (guildId: string) => deleteSnapshotMock(guildId),
    },
}))

jest.mock('../../services/musicRecommendation/autoplay/replenisher', () => ({
    clearSessionMoodCache: jest.fn(),
}))

const setChosenVolumeMock = jest.fn()
jest.mock('../player/transitionFade', () => ({
    setChosenVolume: (...args: unknown[]) => setChosenVolumeMock(...args),
}))

describe('handleVolume', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        buildQueueStateMock.mockResolvedValue({ guildId: 'guild-1' })
    })

    it('sets the volume through the fade, so its next tick keeps it', async () => {
        const queue = { node: { setVolume: jest.fn() } }
        resolveGuildQueueMock.mockReturnValue({ queue })

        const result = await handleVolume(
            {} as any,
            { id: 'cmd-v', guildId: 'guild-1', data: { volume: 30 } } as any,
        )

        expect(setChosenVolumeMock).toHaveBeenCalledWith(queue, 30)
        expect(result.success).toBe(true)
    })

    it('returns failure when no queue', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: null })

        const result = await handleVolume(
            {} as any,
            { id: 'cmd-v2', guildId: 'guild-1', data: { volume: 30 } } as any,
        )

        expect(setChosenVolumeMock).not.toHaveBeenCalled()
        expect(result.success).toBe(false)
    })

    it('refuses a command without a volume instead of setting undefined', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: { node: {} } })

        const result = await handleVolume(
            {} as any,
            { id: 'cmd-v3', guildId: 'guild-1' } as any,
        )

        expect(setChosenVolumeMock).not.toHaveBeenCalled()
        expect(result.error).toBe('Invalid volume')
    })
})

describe('handleSeek', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        buildQueueStateMock.mockResolvedValue({ guildId: 'guild-1' })
    })

    it('seeks to the position in ms', async () => {
        const seek = jest.fn()
        resolveGuildQueueMock.mockReturnValue({ queue: { node: { seek } } })

        const result = await handleSeek(
            {} as any,
            {
                id: 'cmd-s',
                guildId: 'guild-1',
                data: { position: 4200 },
            } as any,
        )

        expect(seek).toHaveBeenCalledWith(4200)
        expect(result.success).toBe(true)
    })

    it('refuses a command without a position', async () => {
        const seek = jest.fn()
        resolveGuildQueueMock.mockReturnValue({ queue: { node: { seek } } })

        const result = await handleSeek(
            {} as any,
            { id: 'cmd-s2', guildId: 'guild-1' } as any,
        )

        expect(seek).not.toHaveBeenCalled()
        expect(result.error).toBe('Invalid position')
    })
})

describe('handleStop', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        buildQueueStateMock.mockResolvedValue({ guildId: 'guild-1' })
    })

    it('stops node, clears, and deletes the queue', async () => {
        const stop = jest.fn()
        const clear = jest.fn()
        const del = jest.fn()
        resolveGuildQueueMock.mockReturnValue({
            queue: { node: { stop }, clear, delete: del },
        })

        const result = await handleStop(
            {} as any,
            { id: 'cmd-1', guildId: 'guild-1', data: {} } as any,
        )

        expect(stop).toHaveBeenCalled()
        expect(clear).toHaveBeenCalled()
        expect(del).toHaveBeenCalled()
        expect(result.success).toBe(true)
    })

    it('disarms the queue-end notice before deleting the queue', async () => {
        const callOrder: string[] = []
        disarmEndLeaveNoticeMock.mockImplementation(() =>
            callOrder.push('disarm'),
        )
        const del = jest.fn(() => callOrder.push('delete'))
        resolveGuildQueueMock.mockReturnValue({
            queue: { node: { stop: jest.fn() }, clear: jest.fn(), delete: del },
        })

        await handleStop(
            {} as any,
            { id: 'cmd-1', guildId: 'guild-1', data: {} } as any,
        )

        expect(disarmEndLeaveNoticeMock).toHaveBeenCalledWith('guild-1')
        expect(callOrder).toEqual(['disarm', 'delete'])
    })

    it('clears the channel status while still in the call', async () => {
        const callOrder: string[] = []
        clearStatusBeforeLeavingMock.mockImplementationOnce(async () => {
            await Promise.resolve()
            callOrder.push('status cleared')
        })
        const queue = {
            node: { stop: jest.fn() },
            clear: jest.fn(),
            delete: jest.fn(() => callOrder.push('delete')),
        }
        resolveGuildQueueMock.mockReturnValue({ queue })

        await handleStop(
            {} as any,
            { id: 'cmd-1', guildId: 'guild-1', data: {} } as any,
        )

        expect(clearStatusBeforeLeavingMock).toHaveBeenCalledWith(queue)
        expect(callOrder).toEqual(['status cleared', 'delete'])
    })

    it('marks the stop intentional and drops the snapshot before deleting the queue, so the watchdog does not play again', async () => {
        const callOrder: string[] = []
        markIntentionalStopMock.mockImplementation(() =>
            callOrder.push('intentional'),
        )
        deleteSnapshotMock.mockImplementation(async () => {
            callOrder.push('deleteSnapshot')
        })
        const del = jest.fn(() => callOrder.push('delete'))
        resolveGuildQueueMock.mockReturnValue({
            queue: { node: { stop: jest.fn() }, clear: jest.fn(), delete: del },
        })

        await handleStop(
            {} as any,
            { id: 'cmd-1', guildId: 'guild-1', data: {} } as any,
        )

        expect(markIntentionalStopMock).toHaveBeenCalledWith('guild-1')
        expect(deleteSnapshotMock).toHaveBeenCalledWith('guild-1')
        expect(callOrder).toEqual(['intentional', 'deleteSnapshot', 'delete'])
    })

    it('suppresses autoplay replenish for 30 seconds', async () => {
        const stop = jest.fn()
        const clear = jest.fn()
        const del = jest.fn()
        resolveGuildQueueMock.mockReturnValue({
            queue: { node: { stop }, clear, delete: del },
        })

        await handleStop(
            {} as any,
            { id: 'cmd-1', guildId: 'guild-1', data: {} } as any,
        )

        expect(setReplenishSuppressedMock).toHaveBeenCalledWith(
            'guild-1',
            30_000,
        )
    })

    it('returns failure when no queue', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: null })

        const result = await handleStop(
            {} as any,
            { id: 'cmd-2', guildId: 'guild-1', data: {} } as any,
        )

        expect(result.success).toBe(false)
        expect(result.error).toBe('No active queue')
    })
})

describe('handleSkip', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        buildQueueStateMock.mockResolvedValue({ guildId: 'guild-1' })
    })

    it('awaits queue.node.skip() before publishing state', async () => {
        const skipAsync = jest.fn().mockResolvedValue(undefined)
        resolveGuildQueueMock.mockReturnValue({
            queue: { node: { skip: skipAsync } },
        })

        const publishPromise = Promise.resolve()
        publishStateMock.mockReturnValue(publishPromise)

        const result = await handleSkip(
            {} as any,
            { id: 'cmd-1', guildId: 'guild-1', data: {} } as any,
        )

        expect(skipAsync).toHaveBeenCalled()
        expect(publishStateMock).toHaveBeenCalled()
        expect(result.success).toBe(true)
    })

    it('returns failure when no queue', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: null })

        const result = await handleSkip(
            {} as any,
            { id: 'cmd-2', guildId: 'guild-1', data: {} } as any,
        )

        expect(result.success).toBe(false)
        expect(result.error).toBe('No active queue')
    })
})

describe('webMusic commandHandlers queue resolution', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        buildQueueStateMock.mockResolvedValue({ guildId: 'guild-1' })
    })

    it('uses resolver-backed queue for pause command', async () => {
        const pause = jest.fn()
        resolveGuildQueueMock.mockReturnValue({
            queue: {
                node: { pause },
            },
            source: 'cache.guild',
            diagnostics: {
                guildId: 'guild-1',
                cacheSize: 1,
                cacheSampleKeys: [],
            },
        })

        const result = await handlePause(
            {} as any,
            { id: 'cmd-1', guildId: 'guild-1', data: {} } as any,
        )

        expect(resolveGuildQueueMock).toHaveBeenCalledWith(
            expect.anything(),
            'guild-1',
        )
        expect(pause).toHaveBeenCalled()
        expect(publishStateMock).toHaveBeenCalledWith({ guildId: 'guild-1' })
        expect(result.success).toBe(true)
    })

    it('returns failure when resolver misses queue', async () => {
        resolveGuildQueueMock.mockReturnValue({
            queue: null,
            source: 'miss',
            diagnostics: {
                guildId: 'guild-1',
                cacheSize: 0,
                cacheSampleKeys: [],
            },
        })

        const result = await handlePause(
            {} as any,
            { id: 'cmd-2', guildId: 'guild-1', data: {} } as any,
        )

        expect(result.success).toBe(false)
        expect(result.error).toBe('No active queue')
        expect(publishStateMock).not.toHaveBeenCalled()
    })
})

describe('handlePrevious', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        buildQueueStateMock.mockResolvedValue({ guildId: 'guild-1' })
    })

    it('calls queue.history.previous() when history is not empty', async () => {
        const previousAsync = jest.fn().mockResolvedValue(undefined)
        resolveGuildQueueMock.mockReturnValue({
            queue: {
                currentTrack: { title: 'Track' },
                history: {
                    isEmpty: jest.fn().mockReturnValue(false),
                    previous: previousAsync,
                },
            },
        })

        const publishPromise = Promise.resolve()
        publishStateMock.mockReturnValue(publishPromise)

        const result = await handlePrevious(
            {} as any,
            { id: 'cmd-1', guildId: 'guild-1', data: {} } as any,
        )

        expect(previousAsync).toHaveBeenCalledWith(true)
        expect(publishStateMock).toHaveBeenCalled()
        expect(result.success).toBe(true)
    })

    it('calls queue.node.seek(0) when history is empty', async () => {
        const seekAsync = jest.fn().mockResolvedValue(undefined)
        resolveGuildQueueMock.mockReturnValue({
            queue: {
                currentTrack: { title: 'Track' },
                history: {
                    isEmpty: jest.fn().mockReturnValue(true),
                    previous: jest.fn(),
                },
                node: { seek: seekAsync },
            },
        })

        const publishPromise = Promise.resolve()
        publishStateMock.mockReturnValue(publishPromise)

        const result = await handlePrevious(
            {} as any,
            { id: 'cmd-3', guildId: 'guild-1', data: {} } as any,
        )

        expect(seekAsync).toHaveBeenCalledWith(0)
        expect(publishStateMock).toHaveBeenCalled()
        expect(result.success).toBe(true)
    })

    it('does not seek when history is empty and no current track', async () => {
        const seekAsync = jest.fn().mockResolvedValue(undefined)
        resolveGuildQueueMock.mockReturnValue({
            queue: {
                currentTrack: null,
                history: {
                    isEmpty: jest.fn().mockReturnValue(true),
                    previous: jest.fn(),
                },
                node: { seek: seekAsync },
            },
        })

        const publishPromise = Promise.resolve()
        publishStateMock.mockReturnValue(publishPromise)

        const result = await handlePrevious(
            {} as any,
            { id: 'cmd-4', guildId: 'guild-1', data: {} } as any,
        )

        expect(seekAsync).not.toHaveBeenCalled()
        expect(publishStateMock).toHaveBeenCalled()
        expect(result.success).toBe(true)
    })

    it('returns failure when no queue', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: null })

        const result = await handlePrevious(
            {} as any,
            { id: 'cmd-2', guildId: 'guild-1', data: {} } as any,
        )

        expect(result.success).toBe(false)
        expect(result.error).toBe('No active queue')
    })
})

describe('handlePlay', () => {
    const track = { title: 'Song' }
    const empty = { tracks: [], playlist: null }
    const found = { tracks: [track], playlist: null }

    function setup(searchResults: unknown[]) {
        const search = jest.fn<Promise<unknown>, unknown[]>()
        for (const r of searchResults) search.mockResolvedValueOnce(r)
        const addTrack = jest.fn()
        resolveGuildQueueMock.mockReturnValue({
            queue: {
                addTrack,
                channel: { id: 'vc-1' },
                node: {
                    isPlaying: () => true,
                    isPaused: () => false,
                    play: jest.fn(),
                },
            },
        })
        const client = {
            guilds: {
                cache: {
                    get: () => ({ channels: { cache: { get: () => ({}) } } }),
                },
            },
            player: { search },
        }
        return { client, search, addTrack }
    }

    const cmd = (query: string) =>
        ({ id: 'cmd-p', guildId: 'guild-1', data: { query } }) as any

    beforeEach(() => {
        jest.clearAllMocks()
        buildQueueStateMock.mockResolvedValue({ guildId: 'guild-1' })
        isHostedYoutubeEnabledMock.mockReturnValue(true)
    })

    function setupNoQueue(
        voiceChannel: unknown,
        opts: { picked?: unknown; result?: unknown; queueAfter?: unknown } = {},
    ) {
        const search = jest.fn(async () => opts.result ?? found)
        const play = jest.fn(async () => {
            if (opts.queueAfter)
                resolveGuildQueueMock.mockReturnValue({
                    queue: opts.queueAfter,
                })
        })
        resolveGuildQueueMock.mockReturnValue({ queue: null })
        const member = { user: { id: 'u1', bot: false } }
        const client = {
            guilds: {
                cache: {
                    get: () => ({
                        id: 'guild-1',
                        channels: { cache: { get: () => opts.picked } },
                        voiceStates: {
                            cache: {
                                get: () =>
                                    voiceChannel
                                        ? { channel: voiceChannel }
                                        : undefined,
                            },
                        },
                        members: { cache: { get: () => member } },
                    }),
                },
            },
            player: { search, play },
        }
        return { client, play }
    }

    it('joins the requester voice channel when nothing is playing', async () => {
        const channel = {
            members: new Map([['u1', { user: { bot: false }, id: 'u1' }]]),
        }
        const { client, play } = setupNoQueue(channel)

        const result = await handlePlay(
            client as any,
            {
                id: 'cmd-p',
                guildId: 'guild-1',
                userId: 'u1',
                data: { query: 'daft punk' },
            } as any,
        )

        expect(result.success).toBe(true)
        expect(pendingRequest(track as any)?.source).toBe('web_play')
        expect(play).toHaveBeenCalledWith(
            channel,
            track,
            expect.objectContaining({
                nodeOptions: expect.objectContaining({
                    selfDeaf: true,
                    leaveOnEnd: true,
                }),
            }),
        )
    })

    it('starts an idle queue that still has its voice channel', async () => {
        const { client, addTrack } = setup([found])
        const nodePlay = jest.fn()
        resolveGuildQueueMock.mockReturnValue({
            queue: {
                addTrack,
                channel: { id: 'vc-1' },
                node: {
                    isPlaying: () => false,
                    isPaused: () => false,
                    play: nodePlay,
                },
            },
        })

        const result = await handlePlay(client as any, cmd('daft punk'))

        expect(result.success).toBe(true)
        expect(addTrack).toHaveBeenCalledWith(track)
        expect(nodePlay).toHaveBeenCalled()
    })

    it('plays in the voice channel picked in the dashboard', async () => {
        const picked = { isVoiceBased: () => true, members: new Map() }
        const { client, play } = setupNoQueue(null, { picked })

        const result = await handlePlay(
            client as any,
            {
                id: 'cmd-p',
                guildId: 'guild-1',
                userId: 'u1',
                data: { query: 'daft punk', voiceChannelId: 'vc-9' },
            } as any,
        )

        expect(result.success).toBe(true)
        expect(play).toHaveBeenCalledWith(picked, track, expect.anything())
    })

    it('refuses a picked channel that is not a voice channel', async () => {
        const picked = { isVoiceBased: () => false }
        const { client, play } = setupNoQueue(null, { picked })

        const result = await handlePlay(
            client as any,
            {
                id: 'cmd-p',
                guildId: 'guild-1',
                userId: 'u1',
                data: { query: 'daft punk', voiceChannelId: 'txt-1' },
            } as any,
        )

        expect(result.success).toBe(false)
        expect(play).not.toHaveBeenCalled()
    })

    it('starts a playlist with its first track and queues the rest', async () => {
        const second = { title: 'Second' }
        const queued = jest.fn()
        const { client, play } = setupNoQueue(
            { members: new Map() },
            {
                result: { tracks: [track, second], playlist: { title: 'P' } },
                queueAfter: {
                    addTrack: queued,
                    channel: { id: 'vc-1' },
                    node: { isPlaying: () => true, isPaused: () => false },
                },
            },
        )

        const result = await handlePlay(
            client as any,
            {
                id: 'cmd-p',
                guildId: 'guild-1',
                userId: 'u1',
                data: { query: 'daft punk' },
            } as any,
        )

        expect(result.success).toBe(true)
        expect(play).toHaveBeenCalledWith(
            expect.anything(),
            track,
            expect.anything(),
        )
        expect(queued).toHaveBeenCalledWith(second)
    })

    it('asks to join voice first when the requester is not in one', async () => {
        const { client, play } = setupNoQueue(null)

        const result = await handlePlay(
            client as any,
            {
                id: 'cmd-p',
                guildId: 'guild-1',
                userId: 'u1',
                data: { query: 'daft punk' },
            } as any,
        )

        expect(result.success).toBe(false)
        expect(result.error).toBe(
            'Join a voice channel first, then press play.',
        )
        expect(play).not.toHaveBeenCalled()
    })

    it('keeps the AUTO search result when Spotify answers', async () => {
        const { client, search, addTrack } = setup([found])

        const result = await handlePlay(client as any, cmd('daft punk'))

        expect(result.success).toBe(true)
        expect(search).toHaveBeenCalledTimes(1)
        expect(search).toHaveBeenCalledWith('daft punk', {
            requestedBy: undefined,
        })
        expect(addTrack).toHaveBeenCalledWith(track)
    })

    it('falls back to SoundCloud with the block list when text search is empty', async () => {
        isHostedYoutubeEnabledMock.mockReturnValue(false)
        const { client, search, addTrack } = setup([empty, found])

        const result = await handlePlay(client as any, cmd('daft punk'))

        expect(result.success).toBe(true)
        expect(search).toHaveBeenCalledTimes(2)
        expect(search).toHaveBeenLastCalledWith('daft punk', {
            requestedBy: undefined,
            searchEngine: 'soundcloudSearch',
            blockExtractors: [...FAKE_BLOCKED_EXTRACTORS, 'blocked-youtubei'],
        })
        expect(addTrack).toHaveBeenCalledWith(track)
    })

    it('tries YouTube before SoundCloud when hosted YouTube is enabled', async () => {
        const { client, search } = setup([empty, empty, found])

        const result = await handlePlay(client as any, cmd('daft punk'))

        expect(result.success).toBe(true)
        expect(
            search.mock.calls.map((c) => (c[1] as any).searchEngine),
        ).toEqual([undefined, 'youtubeSearch', 'soundcloudSearch'])
    })

    it('still tries SoundCloud when the YouTube fallback throws', async () => {
        const { client, search } = setup([empty])
        search.mockRejectedValueOnce(new Error('yt down'))
        search.mockResolvedValueOnce(found)

        const result = await handlePlay(client as any, cmd('daft punk'))

        expect(result.success).toBe(true)
        expect(search).toHaveBeenCalledTimes(3)
    })

    it('does not retry or block extractors for a URL query', async () => {
        const url = 'https://open.spotify.com/track/abc'
        const { client, search } = setup([empty])

        const result = await handlePlay(client as any, cmd(url))

        expect(result.success).toBe(false)
        expect(result.error).toBe('No results found')
        expect(search).toHaveBeenCalledTimes(1)
        expect(search).toHaveBeenCalledWith(url, { requestedBy: undefined })
    })

    it('counts only the playlist tracks left after the ASMR filter (#3001)', async () => {
        const asmr = { title: 'Rain ASMR' }
        const { client, addTrack } = setup([
            { tracks: [track, asmr], playlist: { title: 'Mix' } },
        ])

        const result = await handlePlay(client as any, cmd('https://x.test/p'))

        expect(addTrack).toHaveBeenCalledTimes(1)
        expect(addTrack).toHaveBeenCalledWith(track)
        expect((result as any).data.tracksAdded).toBe(1)
    })

    it('refuses a single ASMR result (#3001)', async () => {
        const { client, addTrack } = setup([
            { tracks: [{ title: 'Rain ASMR' }], playlist: null },
        ])

        const result = await handlePlay(client as any, cmd('rain'))

        expect(result.success).toBe(false)
        expect(result.error).toContain('ASMR')
        expect(addTrack).not.toHaveBeenCalled()
    })

    it('reports no results when every fallback is empty', async () => {
        const { client } = setup([empty, empty, empty])

        const result = await handlePlay(client as any, cmd('nothing here'))

        expect(result.success).toBe(false)
        expect(result.error).toBe('No results found')
    })

    function setupPlaying(paused = false) {
        const search = jest.fn(async () => found)
        const queue = {
            addTrack: jest.fn(),
            insertTrack: jest.fn(),
            channel: { id: 'vc-1' },
            currentTrack: { title: 'Current' },
            node: {
                isPlaying: () => !paused,
                isPaused: () => paused,
                play: jest.fn(),
                resume: jest.fn(),
                skip: jest.fn(),
            },
        }
        resolveGuildQueueMock.mockReturnValue({ queue })
        const client = {
            guilds: {
                cache: {
                    get: () => ({ channels: { cache: { get: () => ({}) } } }),
                },
            },
            player: { search },
        }
        return { client, queue }
    }

    it('now:true puts the song on top and skips the current one', async () => {
        const { client, queue } = setupPlaying()

        const result = await handlePlay(
            client as any,
            {
                id: 'cmd-p',
                guildId: 'guild-1',
                data: { query: 'spotify link', now: true },
            } as any,
        )

        expect(result.success).toBe(true)
        expect(queue.insertTrack).toHaveBeenCalledWith(track, 0)
        expect(queue.addTrack).not.toHaveBeenCalled()
        expect(queue.node.skip).toHaveBeenCalledTimes(1)
        expect(queue.node.resume).not.toHaveBeenCalled()
    })

    it('now:true resumes a paused player', async () => {
        const { client, queue } = setupPlaying(true)

        await handlePlay(
            client as any,
            {
                id: 'cmd-p',
                guildId: 'guild-1',
                data: { query: 'spotify link', now: true },
            } as any,
        )

        expect(queue.node.resume).toHaveBeenCalled()
        expect(queue.node.skip).toHaveBeenCalled()
    })

    it('without now, a playing queue only gets the song at the end', async () => {
        const { client, queue } = setupPlaying()

        await handlePlay(client as any, cmd('spotify link'))

        expect(queue.addTrack).toHaveBeenCalledWith(track)
        expect(queue.insertTrack).not.toHaveBeenCalled()
        expect(queue.node.skip).not.toHaveBeenCalled()
    })
})

describe('handleRepeat', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        buildQueueStateMock.mockResolvedValue({ guildId: 'guild-1' })
    })

    it('clears the autoplay failure stop when autoplay is turned on (#2932)', async () => {
        jest.mocked(repeatModeToEnum).mockReturnValueOnce(
            QueueRepeatMode.AUTOPLAY,
        )
        const setRepeatMode = jest.fn()
        resolveGuildQueueMock.mockReturnValue({ queue: { setRepeatMode } })

        await handleRepeat(
            {} as any,
            {
                id: 'cmd-r',
                guildId: 'guild-1',
                data: { mode: 'autoplay' },
            } as any,
        )

        expect(setRepeatMode).toHaveBeenCalledWith(3)
        expect(resumeAutoplayMock).toHaveBeenCalledWith('guild-1')
    })

    it('leaves the failure stop alone for other modes', async () => {
        const setRepeatMode = jest.fn()
        resolveGuildQueueMock.mockReturnValue({ queue: { setRepeatMode } })

        await handleRepeat(
            {} as any,
            { id: 'cmd-r', guildId: 'guild-1', data: { mode: 'off' } } as any,
        )

        expect(resumeAutoplayMock).not.toHaveBeenCalled()
    })
})
