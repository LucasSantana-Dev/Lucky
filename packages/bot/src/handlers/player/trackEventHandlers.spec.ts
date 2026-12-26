import { pauseInEmptyChannel } from '../../services/musicManagement/queueLeaveOptions'
import { nextTrackTimers } from '../../services/musicManagement/nextTrackTimers'
import { expectReplacement } from './replacementHealth'
import { providerHealthService } from '../../services/musicManagement/search/providerHealth'
import { noteSearchComplete, timePlayAttempt } from './playStageTiming'
import { playStageSeconds } from '../../utils/monitoring/prometheus'
import {
    beginRequest,
    bindTracks,
    pendingRequest,
} from '../../services/musicManagement/playRequestEvidence'
import { partial } from '../../../tests/utils/partial.js'
import { Collection } from 'discord.js'
import { type GuildQueue, type Track } from 'discord-player'
import { setupTrackHandlers } from './trackEventHandlers'
import {
    markSessionEnd,
    resetSessionEndReasonsForTests,
} from '../../services/musicManagement/sessionEndReason'
import {
    requestRestartAtBoundary,
    resetRestartDrainForTests,
} from '../../services/musicManagement/restartDrain'
import {
    markGuildHandedOut,
    resetGuildHandoverStateForTests,
} from '../../services/handover/guildHandoverState'
import {
    asGuildQueue,
    asParam,
    asTrack,
} from '../../../tests/utils/handlers/handlerFixtures'
import {
    guildRecentSkipCounts,
    getRecentSkipCount,
    __resetTrackHandlerCachesForTests,
} from './autoplayOutcomeTracking'
import { isReplenishSuppressed } from '../../services/musicManagement/replenishSuppressionStore'
import {
    isPausedOnEmpty,
    markPausedOnEmpty,
} from '../../services/musicManagement/pausedOnEmpty'
import { clearChosenVolumes, rememberChosenVolume } from './chosenVolume'

const QueueRepeatMode = {
    OFF: 0,
    TRACK: 1,
    QUEUE: 2,
    AUTOPLAY: 3,
} as const

const replenishQueueMock = jest.fn()
const addTrackToHistoryMock = jest.fn()
const sendNowPlayingEmbedMock = jest.fn()
const setTrackStatusMock = jest.fn(() => Promise.resolve())
const updateLastFmNowPlayingMock = jest.fn()
const scrobbleCurrentTrackIfLastFmMock = jest.fn()
const resetAutoplayCountMock = jest.fn()
const watchdogArmMock = jest.fn()
const watchdogClearMock = jest.fn()
const saveSnapshotMock = jest.fn()
const isLeftForNextBotMock = jest.fn((_guildId: string) => false)
const clearStatusMock = jest.fn()
const infoLogMock = jest.fn()
const debugLogMock = jest.fn()
const errorLogMock = jest.fn()
const warnLogMock = jest.fn()
const setReplenishSuppressedMock = jest.fn()
const recordImplicitFeedbackMock = jest.fn()
const scheduleNextSpotifyPrefetchMock = jest.fn()

const clearIdleTimerMock = jest.fn()
const armEndLeaveNoticeMock = jest.fn()
const clearLeaveNoticeMock = jest.fn()
const isEndLeaveMock = jest.fn((..._args: unknown[]) => false)
jest.mock('../../services/musicManagement/leaveNotice', () => ({
    armEndLeaveNotice: (...args: unknown[]) => armEndLeaveNoticeMock(...args),
    clearLeaveNotice: (...args: unknown[]) => clearLeaveNoticeMock(...args),
    isEndLeave: (...args: unknown[]) => isEndLeaveMock(...args),
}))
jest.mock('../../services/musicManagement/idleDisconnect', () => ({
    scheduleIdleDisconnect: jest.fn(),
    clearIdleTimer: (...args: unknown[]) => clearIdleTimerMock(...args),
}))

jest.mock('./spotifyPrefetch', () => ({
    scheduleNextSpotifyPrefetch: (...args: unknown[]) =>
        scheduleNextSpotifyPrefetchMock(...args),
}))

jest.mock('discord-player', () => ({
    QueueRepeatMode: {
        OFF: 0,
        TRACK: 1,
        QUEUE: 2,
        AUTOPLAY: 3,
    },
}))

const postRestartNoticeMock = jest.fn(async (..._a: unknown[]) => undefined)
const handOverAtTrackStartMock = jest.fn((_queue: unknown) => false)
jest.mock('../../services/handover/guildHandover', () => ({
    handOverAtTrackStart: (queue: unknown) => handOverAtTrackStartMock(queue),
}))

jest.mock('../../services/musicManagement/restartNotice', () => ({
    postRestartNotice: (...a: unknown[]) => postRestartNoticeMock(...a),
}))

jest.mock('@lucky/shared/services', () => ({}))

jest.mock('../../services/musicManagement/queueOperations', () => ({
    replenishQueue: (...args: unknown[]) => replenishQueueMock(...args),
}))

jest.mock('../../utils/music/duplicateDetection', () => ({
    addTrackToHistory: (...args: unknown[]) => addTrackToHistoryMock(...args),
}))

jest.mock('./nowPlayingDisplay', () => ({
    sendNowPlayingEmbed: (...args: unknown[]) =>
        sendNowPlayingEmbedMock(...args),
    scheduleNowPlayingRefresh: jest.fn(),
}))

jest.mock('./lastfmScrobbler', () => ({
    updateLastFmNowPlaying: (...args: unknown[]) =>
        updateLastFmNowPlayingMock(...args),
    scrobbleCurrentTrackIfLastFm: (...args: unknown[]) =>
        scrobbleCurrentTrackIfLastFmMock(...args),
}))

jest.mock('../../utils/music/autoplayManager', () => ({
    resetAutoplayCount: (...args: unknown[]) => resetAutoplayCountMock(...args),
}))

jest.mock('../../services/musicManagement/watchdog', () => ({
    musicWatchdogService: {
        arm: (...args: unknown[]) => watchdogArmMock(...args),
        clear: (...args: unknown[]) => watchdogClearMock(...args),
        isIntentionalStop: () => false,
    },
}))

jest.mock('../../services/musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        saveSnapshot: (...args: unknown[]) => saveSnapshotMock(...args),
        clearSnapshotIfStale: jest.fn().mockResolvedValue(undefined),
        isLeftForNextBot: (guildId: string) => isLeftForNextBotMock(guildId),
    },
}))

jest.mock('../../services/musicManagement/replenishSuppressionStore', () => ({
    isReplenishSuppressed: jest.fn(() => false),
    setReplenishSuppressed: (...args: unknown[]) =>
        setReplenishSuppressedMock(...args),
}))

jest.mock('./voiceChannelStatusService', () => ({
    clearStatus: (...args: unknown[]) => clearStatusMock(...args),
    setTrackStatus: (...args: Parameters<typeof setTrackStatusMock>) =>
        setTrackStatusMock(...args),
}))

jest.mock('@lucky/shared/config', () => ({
    constants: { VOLUME: 50 },
}))

const telemetryLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => infoLogMock(...args),
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
    telemetryLog: (...args: unknown[]) => telemetryLogMock(...args),
}))

const resolveActualStreamSourceMock = jest.fn().mockReturnValue('youtube')

jest.mock('./streamSourceResolver', () => ({
    resolveActualStreamSource: (...args: unknown[]) =>
        resolveActualStreamSourceMock(...args),
}))

const recordGuildImplicitDislikeMock = jest.fn()
const recordAutoplayRejectionMock = jest.fn()

jest.mock('../../services/musicRecommendation/feedbackService', () => ({
    recommendationFeedbackService: {
        recordImplicitFeedback: (...args: unknown[]) =>
            recordImplicitFeedbackMock(...args),
        recordGuildImplicitDislike: (...args: unknown[]) =>
            recordGuildImplicitDislikeMock(...args),
        recordAutoplayRejection: (...args: unknown[]) =>
            recordAutoplayRejectionMock(...args),
    },
}))

const clearSessionMoodCacheMock = jest.fn()
const clearAutoplayGuildStateMock = jest.fn()
jest.mock('../../services/musicRecommendation/autoplay/replenisher', () => ({
    clearSessionMoodCache: (...args: unknown[]) =>
        clearSessionMoodCacheMock(...args),
    clearAutoplayGuildState: (...args: unknown[]) =>
        clearAutoplayGuildStateMock(...args),
}))

const recordRecommendationOutcomeMock = jest.fn()
jest.mock('../../services/musicRecommendation/recommendationTelemetry', () => ({
    recordRecommendationOutcome: (...args: unknown[]) =>
        recordRecommendationOutcomeMock(...args),
}))

jest.mock('../../utils/music/searchQueryCleaner', () => ({
    cleanTitle: (title: string) => title,
    cleanAuthor: (author: string) => author,
}))

const recoverCollapsedRequestMock = jest.fn()
jest.mock('./collapsedStream', () => {
    const actual = jest.requireActual('./collapsedStream')
    return {
        ...actual,
        recoverCollapsedRequest: (...args: unknown[]) =>
            recoverCollapsedRequestMock(...args),
    }
})

type TrackHandlerParams = Parameters<typeof setupTrackHandlers>[0]

type PlayerEventHandler = (
    queue: GuildQueue,
    track?: Track,
    ...rest: unknown[]
) => Promise<void>

function createTrack(requestedById = 'listener-1'): Track {
    return {
        id: 'track-1',
        title: 'Test Song',
        author: 'Test Artist',
        url: 'https://example.com/track-1',
        source: 'youtube',
        requestedBy: { id: requestedById },
    } as unknown as Track
}

function createAutoplayTrack(requestedById = 'listener-1'): Track {
    return {
        id: 'track-2',
        title: 'Autoplay Song',
        author: 'Autoplay Artist',
        url: 'https://example.com/track-2',
        source: 'youtube',
        metadata: {
            isAutoplay: true,
            requestedById,
            recommendationReason: 'Because you listened to Test Song',
        },
    } as unknown as Track
}

function createQueue(repeatMode: number): GuildQueue {
    return {
        guild: {
            id: 'guild-1',
            name: 'Guild One',
        },
        node: {
            volume: 20,
            setVolume: jest.fn(),
            isPlaying: () => false,
        },
        tracks: {
            size: 1,
            toArray: () => [],
        },
        repeatMode,
    } as unknown as GuildQueue
}

function emptyQueue(): GuildQueue {
    const queue = createQueue(QueueRepeatMode.OFF) as unknown as {
        tracks: { size: number }
        currentTrack: null
    }
    queue.tracks.size = 0
    queue.currentTrack = null
    return queue as unknown as GuildQueue
}

function setupHandlers(
    botUserId = 'bot-1',
): Record<string, PlayerEventHandler> {
    const handlers: Record<string, PlayerEventHandler> = {}
    const player = {
        events: {
            on: jest.fn((event: string, handler: PlayerEventHandler) => {
                handlers[event] = handler
            }),
        },
    }

    setupTrackHandlers({
        player: asParam<TrackHandlerParams['player']>(player),
        client: { user: { id: botUserId } },
    })

    return handlers
}

describe('trackHandlers autoplay replenishment', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        guildRecentSkipCounts.clear()
        replenishQueueMock.mockResolvedValue(undefined)
        addTrackToHistoryMock.mockResolvedValue(undefined)
        sendNowPlayingEmbedMock.mockResolvedValue(undefined)
        updateLastFmNowPlayingMock.mockResolvedValue(undefined)
        scrobbleCurrentTrackIfLastFmMock.mockResolvedValue(undefined)
        saveSnapshotMock.mockResolvedValue(undefined)
        recordImplicitFeedbackMock.mockResolvedValue(undefined)
        recordRecommendationOutcomeMock.mockResolvedValue(undefined)
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    it('observes only filter replacements on playerTrigger without replaying start bookkeeping', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = createTrack()
        await handlers.playerTrigger(queue, track, 'normal')
        expect(telemetryLogMock).not.toHaveBeenCalled()
        resolveActualStreamSourceMock.mockReturnValueOnce('youtube')
        await handlers.playerTrigger(queue, track, 'filters')
        expect(telemetryLogMock).toHaveBeenCalledTimes(1)
        expect(telemetryLogMock).toHaveBeenCalledWith(
            'audio_quality_start',
            expect.objectContaining({
                guildId: 'guild-1',
                trackId: 'track-1',
                source: 'youtube',
                trigger: 'filters',
            }),
        )
        expect(queue.node.setVolume).not.toHaveBeenCalled()
    })

    it('credits only the matching replacement start once, even if another queue uses the same Track', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = createTrack()
        const success = jest
            .spyOn(providerHealthService, 'recordSuccess')
            .mockImplementation(() => {})
        try {
            expectReplacement(queue, track)
            await handlers.playerStart(createQueue(QueueRepeatMode.OFF), track)
            await handlers.playerStart(queue, createTrack())
            expect(success).not.toHaveBeenCalled()
            await handlers.playerStart(queue, track)
            await handlers.playerStart(queue, track)
            expect(success.mock.calls).toEqual([['youtube']])
        } finally {
            success.mockRestore()
        }
    })

    it('keeps the skipTo target and survivor but drops the skipped replacement', async () => {
        const { GuildQueuePlayerNode } =
            jest.requireActual<typeof import('discord-player')>(
                'discord-player',
            )
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const [skipped, target, survivor] = ['a', 'b', 'c'].map((id) =>
            Object.assign(createTrack(), { id }),
        )
        const store = [skipped, target, survivor]
        Object.assign(queue, {
            tracks: {
                store,
                toArray: () => store.slice(),
                find: store.find.bind(store),
                removeOne: (match: (track: Track) => boolean) =>
                    store.splice(store.findIndex(match), 1),
            },
            emit: (event: string, q: GuildQueue, payload: Track | Track[]) =>
                handlers[event](q, partial(payload)),
        })
        const skip = jest.fn(() => {
            expect(store).toEqual([target, survivor])
            return store.shift() === target
        })
        const node = Object.assign(
            Object.create(GuildQueuePlayerNode.prototype),
            { queue, skip },
        )
        const success = jest
            .spyOn(providerHealthService, 'recordSuccess')
            .mockImplementation(() => {})
        try {
            for (const track of store) expectReplacement(queue, track)
            expect(node.skipTo(1)).toBe(true)
            expect(skip).toHaveBeenCalledTimes(1)
            expect(store).toEqual([survivor])
            await handlers.playerStart(queue, skipped)
            expect(success).not.toHaveBeenCalled()
            await handlers.playerStart(queue, target)
            expect(success).toHaveBeenCalledTimes(1)
            await handlers.playerStart(queue, survivor)
            expect(success).toHaveBeenCalledTimes(2)
        } finally {
            success.mockRestore()
        }
    })

    it('keeps a replacement reinserted during a synchronous move', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = createTrack()
        const store = [createTrack()]
        queue.tracks.toArray = () => store.slice()
        const success = jest
            .spyOn(providerHealthService, 'recordSuccess')
            .mockImplementation(() => {})
        try {
            expectReplacement(queue, track)
            handlers.audioTrackRemove(queue, track)
            store.push(track)
            await Promise.resolve()
            await handlers.playerStart(queue, track)
            expect(success.mock.calls).toEqual([['youtube']])
        } finally {
            success.mockRestore()
        }
    })

    it.each(['audioTrackRemove', 'audioTracksRemove'] as const)(
        'does not credit a discarded recovery after %s',
        async (event) => {
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.OFF)
            const track = createTrack()
            const success = jest
                .spyOn(providerHealthService, 'recordSuccess')
                .mockImplementation(() => {})
            try {
                expectReplacement(queue, track)
                handlers[event](
                    queue,
                    event === 'audioTrackRemove' ? track : partial([track]),
                )
                await handlers.playerStart(queue, track)
                expect(success).not.toHaveBeenCalled()
            } finally {
                success.mockRestore()
            }
        },
    )

    it('consumes a linked request on playerStart before awaiting other work', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = createTrack()
        const owner = {}
        beginRequest(owner, 'guild-1', 'play')
        bindTracks(owner, [track])
        expect(pendingRequest(track)).toBeDefined()
        const started = handlers.playerStart(queue, track)
        expect(pendingRequest(track)).toBeUndefined()
        await started
    })

    it('logs track_stream_source telemetry on playerStart with guildId and resolved source', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = createTrack()
        resolveActualStreamSourceMock.mockReturnValueOnce('soundcloud-bridge')

        await handlers.playerStart(queue, track)

        expect(telemetryLogMock).toHaveBeenCalledWith(
            'audio_quality_start',
            expect.objectContaining({
                guildId: 'guild-1',
                source: 'soundcloud-bridge',
                channelBitrateBps: 'unknown',
                sourceCodec: 'unknown',
            }),
        )
        expect(resolveActualStreamSourceMock).toHaveBeenCalledWith(track)
        expect(telemetryLogMock).toHaveBeenCalledWith('track_stream_source', {
            guildId: 'guild-1',
            source: 'soundcloud-bridge',
        })
    })

    it('starts each track at the default volume when nobody chose one', async () => {
        clearChosenVolumes()
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)

        await handlers.playerStart(queue, createTrack())

        expect(queue.node.setVolume).toHaveBeenCalledWith(50)
    })

    it('starts each track at the volume the listeners chose', async () => {
        rememberChosenVolume('guild-1', 35)
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)

        await handlers.playerStart(queue, createTrack())

        expect(queue.node.setVolume).toHaveBeenCalledWith(35)
        clearChosenVolumes()
    })

    describe('track start in an empty 24/7 channel', () => {
        function stayQueue(people: number, stayConnected = true) {
            const queue = createQueue(QueueRepeatMode.OFF)
            let paused = false
            const setPaused = jest.fn((value: boolean) => {
                paused = value
                return true
            })
            Object.assign(queue, {
                options: {
                    pauseOnEmpty: true,
                    leaveOnEmpty: !stayConnected,
                    leaveOnEnd: !stayConnected,
                },
                channel: {
                    members: new Collection([
                        ['bot-1', { user: { bot: true } }],
                        ...Array.from(
                            { length: people },
                            (_, i) =>
                                [`p${i}`, { user: { bot: false } }] as const,
                        ),
                    ]),
                },
            })
            Object.assign(queue.node, {
                isPlaying: () => !paused,
                isPaused: () => paused,
                setPaused,
            })
            return { queue, setPaused }
        }

        it('holds the track paused, marked to resume on the next join', async () => {
            const handlers = setupHandlers()
            const { queue, setPaused } = stayQueue(0)

            const started = handlers.playerStart(queue, createTrack())
            // Never inside the audio player's own state change.
            expect(setPaused).not.toHaveBeenCalled()
            await started

            expect(setPaused).toHaveBeenCalledTimes(1)
            expect(setPaused).toHaveBeenCalledWith(true)
            expect(isPausedOnEmpty(queue)).toBe(true)
        })

        it.each([
            ['someone is in the call', 1, true],
            ['24/7 is off', 0, false],
        ])('plays on when %s', async (_reason, people, stayConnected) => {
            const handlers = setupHandlers()
            const { queue, setPaused } = stayQueue(people, stayConnected)

            await handlers.playerStart(queue, createTrack())

            expect(setPaused).not.toHaveBeenCalled()
        })

        it('leaves a pause made by a person as theirs', async () => {
            const handlers = setupHandlers()
            const { queue } = stayQueue(0)
            queue.node.setPaused(true)

            await handlers.playerStart(queue, createTrack())

            expect(isPausedOnEmpty(queue)).toBe(false)
        })
    })

    describe('restart between songs', () => {
        afterEach(() => resetRestartDrainForTests())

        it('holds the new track and saves the session once a restart is requested', async () => {
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.OFF) as unknown as {
                node: Record<string, unknown>
            }
            const pause = jest.fn(() => true)
            queue.node.pause = pause
            queue.node.resume = jest.fn(() => true)
            requestRestartAtBoundary()

            await handlers.playerStart(
                partial<GuildQueue>(queue),
                createTrack(),
            )

            expect(pause).toHaveBeenCalledTimes(1)
            expect(postRestartNoticeMock).toHaveBeenCalledWith(queue)
            expect(saveSnapshotMock).toHaveBeenCalledWith(queue)
        })

        it('a guild handed to the standby at this track start is not also held', async () => {
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.OFF) as unknown as {
                node: Record<string, unknown>
            }
            const pause = jest.fn(() => true)
            queue.node.pause = pause
            requestRestartAtBoundary()
            handOverAtTrackStartMock.mockReturnValueOnce(true)

            await handlers.playerStart(
                partial<GuildQueue>(queue),
                createTrack(),
            )

            expect(handOverAtTrackStartMock).toHaveBeenCalledWith(queue)
            expect(pause).not.toHaveBeenCalled()
            expect(postRestartNoticeMock).not.toHaveBeenCalled()
        })

        it('a guild handed over at track start posts no embed on the old bot', async () => {
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.OFF)
            handOverAtTrackStartMock.mockReturnValueOnce(true)

            await handlers.playerStart(
                partial<GuildQueue>(queue),
                createTrack(),
            )

            expect(sendNowPlayingEmbedMock).not.toHaveBeenCalled()
        })

        it('does not pause anything without a request', async () => {
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.OFF) as unknown as {
                node: Record<string, unknown>
            }
            const pause = jest.fn(() => true)
            queue.node.pause = pause

            await handlers.playerStart(
                partial<GuildQueue>(queue),
                createTrack(),
            )

            expect(pause).not.toHaveBeenCalled()
            expect(postRestartNoticeMock).not.toHaveBeenCalled()
        })
    })

    it('sets the voice channel status even when the now-playing embed fails', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        sendNowPlayingEmbedMock.mockRejectedValueOnce(new Error('embed failed'))

        await handlers.playerStart(queue, createTrack())

        expect(setTrackStatusMock).toHaveBeenCalledWith(queue)
    })

    it('logs a rejected voice status update instead of leaking it', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        setTrackStatusMock.mockRejectedValueOnce(new Error('status failed'))

        await handlers.playerStart(queue, createTrack())
        await Promise.resolve()

        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Error setting voice channel status:',
            }),
        )
    })

    it('schedules the next Spotify prefetch only after handlePlayerStart finished', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = createTrack()
        const order: string[] = []
        sendNowPlayingEmbedMock.mockImplementationOnce(async () => {
            await Promise.resolve()
            order.push('handlePlayerStart')
        })
        scheduleNextSpotifyPrefetchMock.mockImplementationOnce(() => {
            order.push('prefetch')
        })

        await handlers.playerStart(queue, track)

        expect(scheduleNextSpotifyPrefetchMock).toHaveBeenCalledTimes(1)
        expect(scheduleNextSpotifyPrefetchMock).toHaveBeenCalledWith(
            queue,
            track,
        )
        expect(order).toEqual(['handlePlayerStart', 'prefetch'])
    })

    it('lets a running refill add nothing once autoplay is turned off', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)

        await handlers.playerStart(queue, createTrack())
        await handlers.playerFinish(queue, createTrack())

        const checks = replenishQueueMock.mock.calls.map(
            (call) => (call as unknown[])[3] as { shouldEnqueue(): boolean },
        )
        expect(checks).toHaveLength(2)
        expect(checks.map((c) => c.shouldEnqueue())).toEqual([true, true])
        Object.assign(queue, { repeatMode: QueueRepeatMode.OFF })
        expect(checks.map((c) => c.shouldEnqueue())).toEqual([false, false])
    })

    it('retries the refill after 5s when the first one reports a failure', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        replenishQueueMock.mockResolvedValueOnce(false)

        await handlers.playerStart(queue, createTrack())
        expect(replenishQueueMock).toHaveBeenCalledTimes(1)

        await jest.advanceTimersByTimeAsync(5000)
        expect(replenishQueueMock).toHaveBeenCalledTimes(2)
    })

    it('skips the 5s retry once a refill suppression has landed', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        replenishQueueMock.mockResolvedValueOnce(false)

        await handlers.playerStart(queue, createTrack())
        jest.mocked(isReplenishSuppressed).mockReturnValue(true)
        await jest.advanceTimersByTimeAsync(5000)
        jest.mocked(isReplenishSuppressed).mockReturnValue(false)

        expect(replenishQueueMock).toHaveBeenCalledTimes(1)
    })

    it('skips the 5s retry once autoplay was turned off', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        replenishQueueMock.mockResolvedValueOnce(false)

        await handlers.playerStart(queue, createTrack())
        ;(queue as { repeatMode: number }).repeatMode = QueueRepeatMode.OFF
        await jest.advanceTimersByTimeAsync(5000)

        expect(replenishQueueMock).toHaveBeenCalledTimes(1)
    })

    it('does not retry the refill when it succeeds', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        replenishQueueMock.mockResolvedValueOnce(true)

        await handlers.playerStart(queue, createTrack())
        await jest.advanceTimersByTimeAsync(5000)

        expect(replenishQueueMock).toHaveBeenCalledTimes(1)
    })

    it('does not record feedback on playerFinish when track played < 80%', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const playerStart = handlers.playerStart
        const playerFinish = handlers.playerFinish
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        const finishedTrack = {
            ...createTrack('listener-finish-2'),
            durationMS: 100000,
        }

        await playerStart(queue, asTrack(finishedTrack))
        jest.advanceTimersByTime(60000)
        await playerFinish(queue, asTrack(finishedTrack))

        expect(recordImplicitFeedbackMock).not.toHaveBeenCalled()
    })

    it('records implicit dislike on playerSkip when track played < 30%', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const playerStart = handlers.playerStart
        const playerSkip = handlers.playerSkip
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        const skippedTrack = {
            ...createTrack('listener-skip-1'),
            durationMS: 100000,
        }

        await playerStart(queue, asTrack(skippedTrack))
        jest.advanceTimersByTime(20000)
        await playerSkip(queue, asTrack(skippedTrack))

        expect(recordImplicitFeedbackMock).toHaveBeenCalledWith(
            'listener-skip-1',
            'testsong::testartist',
            'implicit_dislike',
        )
    })

    it('increments getRecentSkipCount on early skip and resets on track completion', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const queue = {
            ...createQueue(QueueRepeatMode.AUTOPLAY),
            guild: { id: 'guild-skip-count', name: 'Skip Count Guild' },
        } as unknown as GuildQueue
        const track = { ...createTrack('skip-count-user'), durationMS: 100000 }

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(10000) // 10% through — early skip
        await handlers.playerSkip(queue, asTrack(track))
        expect(getRecentSkipCount(queue.guild.id)).toBe(1)

        // Another early skip increments further
        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(10000)
        await handlers.playerSkip(queue, asTrack(track))
        expect(getRecentSkipCount(queue.guild.id)).toBe(2)

        // Completing a track (>80%) resets the counter
        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(90000)
        await handlers.playerFinish(queue, asTrack(track))
        expect(getRecentSkipCount(queue.guild.id)).toBe(0)
    })

    it('does not increment getRecentSkipCount when skip is after 30% of track', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const queue = {
            ...createQueue(QueueRepeatMode.AUTOPLAY),
            guild: { id: 'guild-skip-late', name: 'Skip Late Guild' },
        } as unknown as GuildQueue
        const track = { ...createTrack('skip-late-user'), durationMS: 100000 }

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(50000) // 50% through — late skip
        await handlers.playerSkip(queue, asTrack(track))
        expect(getRecentSkipCount(queue.guild.id)).toBe(0)
    })

    it('__resetTrackHandlerCachesForTests clears skip counts and track start times', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const queue = {
            ...createQueue(QueueRepeatMode.AUTOPLAY),
            guild: { id: 'guild-reset-test', name: 'Reset Test Guild' },
        } as unknown as GuildQueue
        const track = { ...createTrack('reset-user'), durationMS: 100000 }

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(10000) // 10% through — early skip
        await handlers.playerSkip(queue, asTrack(track))
        expect(getRecentSkipCount(queue.guild.id)).toBe(1)

        __resetTrackHandlerCachesForTests()

        expect(getRecentSkipCount(queue.guild.id)).toBe(0)

        // start times dropped too: a finish for a track whose start time
        // was wiped never enters the completionRatio branch, so no implicit
        // feedback is recorded even though the track "played" for 90s.
        recordImplicitFeedbackMock.mockClear()
        await handlers.playerStart(queue, asTrack(track))
        __resetTrackHandlerCachesForTests()
        jest.advanceTimersByTime(90000)
        await handlers.playerFinish(queue, asTrack(track))
        expect(recordImplicitFeedbackMock).not.toHaveBeenCalled()
    })

    it('does not record feedback on playerSkip when track < 20 seconds duration', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const playerStart = handlers.playerStart
        const playerSkip = handlers.playerSkip
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        const shortTrack = {
            ...createTrack('listener-skip-2'),
            durationMS: 10000,
        }

        await playerStart(queue, asTrack(shortTrack))
        jest.advanceTimersByTime(5000)
        await playerSkip(queue, asTrack(shortTrack))

        expect(recordImplicitFeedbackMock).not.toHaveBeenCalled()
    })

    it('does not record feedback on playerSkip when track played > 30%', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const playerStart = handlers.playerStart
        const playerSkip = handlers.playerSkip
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        const skippedTrack = {
            ...createTrack('listener-skip-3'),
            durationMS: 100000,
        }

        await playerStart(queue, asTrack(skippedTrack))
        jest.advanceTimersByTime(50000)
        await playerSkip(queue, asTrack(skippedTrack))

        expect(recordImplicitFeedbackMock).not.toHaveBeenCalled()
    })

    it('records implicit like for track with metadata requestedById on playerFinish', async () => {
        jest.useFakeTimers()
        const handlers = setupHandlers()
        const playerStart = handlers.playerStart
        const playerFinish = handlers.playerFinish
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        const metadataTrack = {
            id: 'track-3',
            title: 'Metadata Track',
            author: 'Metadata Artist',
            url: 'https://example.com/track-3',
            source: 'youtube',
            requestedBy: undefined,
            metadata: {
                requestedById: 'listener-finish-3',
            },
            durationMS: 100000,
        } as unknown as Track

        await playerStart(queue, metadataTrack)
        jest.advanceTimersByTime(85000)
        await playerFinish(queue, metadataTrack)

        expect(recordImplicitFeedbackMock).toHaveBeenCalledWith(
            'listener-finish-3',
            'metadatatrack::metadataartist',
            'implicit_like',
        )
    })

    it('clears replenish suppression when an explicit track starts (#1998)', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = createTrack('listener-1')

        await handlers.playerStart(queue, track)

        expect(setReplenishSuppressedMock).toHaveBeenCalledWith('guild-1', 0)
    })

    it('does NOT clear replenish suppression when an autoplay track starts (#1998)', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        const autoplayTrack = createAutoplayTrack('listener-1')

        await handlers.playerStart(queue, autoplayTrack)

        expect(setReplenishSuppressedMock).not.toHaveBeenCalled()
    })

    describe('autoplay recommendation outcome recording', () => {
        it('records accepted outcome on playerFinish when autoplay track played past 30%', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const playerStart = handlers.playerStart
            const playerFinish = handlers.playerFinish
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const autoplayTrack = {
                ...createAutoplayTrack('listener-1'),
                id: 'autoplay-track-1',
                durationMS: 100000,
            } as unknown as Track

            await playerStart(queue, autoplayTrack)
            jest.advanceTimersByTime(35000) // 35% through track
            await playerFinish(queue, autoplayTrack)

            expect(recordRecommendationOutcomeMock).toHaveBeenCalledWith({
                guildId: 'guild-1',
                trackId: 'autoplay-track-1',
                outcome: 'accepted',
            })
        })

        it('records rejected outcome on playerSkip when autoplay track skipped within 5s', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const playerStart = handlers.playerStart
            const playerSkip = handlers.playerSkip
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const autoplayTrack = {
                ...createAutoplayTrack('listener-1'),
                id: 'autoplay-track-2',
                durationMS: 100000,
            } as unknown as Track

            await playerStart(queue, autoplayTrack)
            jest.advanceTimersByTime(3000) // 3s into track
            await playerSkip(queue, autoplayTrack)

            expect(recordRecommendationOutcomeMock).toHaveBeenCalledWith({
                guildId: 'guild-1',
                trackId: 'autoplay-track-2',
                outcome: 'rejected',
            })
        })

        it('records rejected outcome on playerSkip when autoplay track skipped before 30% (the prior dead zone)', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const playerStart = handlers.playerStart
            const playerSkip = handlers.playerSkip
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const autoplayTrack = {
                ...createAutoplayTrack('listener-1'),
                id: 'autoplay-track-3',
                durationMS: 100000,
            } as unknown as Track

            await playerStart(queue, autoplayTrack)
            jest.advanceTimersByTime(15000) // 15% — was the lost "ambiguous" band
            await playerSkip(queue, autoplayTrack)

            expect(recordRecommendationOutcomeMock).toHaveBeenCalledWith({
                guildId: 'guild-1',
                trackId: 'autoplay-track-3',
                outcome: 'rejected',
            })
        })

        it('does not record outcome for an ambiguous skip after 30%', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const playerStart = handlers.playerStart
            const playerSkip = handlers.playerSkip
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const autoplayTrack = {
                ...createAutoplayTrack('listener-1'),
                id: 'autoplay-track-3b',
                durationMS: 100000,
            } as unknown as Track

            await playerStart(queue, autoplayTrack)
            jest.advanceTimersByTime(55000) // 55% — meaningful listen, ambiguous
            await playerSkip(queue, autoplayTrack)

            expect(recordRecommendationOutcomeMock).not.toHaveBeenCalled()
        })

        it('records rejected outcome on playerFinish when an autoplay track ends at or below 30% (skip routed through finish)', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const playerStart = handlers.playerStart
            const playerFinish = handlers.playerFinish
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const autoplayTrack = {
                ...createAutoplayTrack('listener-1'),
                id: 'autoplay-track-finish-reject',
                durationMS: 100000,
            } as unknown as Track

            await playerStart(queue, autoplayTrack)
            jest.advanceTimersByTime(12000) // 12% — early end / skip via finish
            await playerFinish(queue, autoplayTrack)

            expect(recordRecommendationOutcomeMock).toHaveBeenCalledWith({
                guildId: 'guild-1',
                trackId: 'autoplay-track-finish-reject',
                outcome: 'rejected',
            })
        })

        it('records outcomes for short (≤20s) autoplay tracks too — consistent across paths', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const playerStart = handlers.playerStart
            const playerSkip = handlers.playerSkip
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const shortTrack = {
                ...createAutoplayTrack('listener-1'),
                id: 'autoplay-short-1',
                durationMS: 15000, // ≤20s — previously suppressed on the skip path
            } as unknown as Track

            await playerStart(queue, shortTrack)
            jest.advanceTimersByTime(2000) // ~13% in
            await playerSkip(queue, shortTrack)

            expect(recordRecommendationOutcomeMock).toHaveBeenCalledWith({
                guildId: 'guild-1',
                trackId: 'autoplay-short-1',
                outcome: 'rejected',
            })
        })

        it('does not record outcome for non-autoplay tracks on playerFinish', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const playerStart = handlers.playerStart
            const playerFinish = handlers.playerFinish
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const manualTrack = {
                ...createTrack('listener-1'),
                id: 'manual-track-1',
                durationMS: 100000,
            } as unknown as Track

            await playerStart(queue, manualTrack)
            jest.advanceTimersByTime(85000)
            await playerFinish(queue, manualTrack)

            expect(recordRecommendationOutcomeMock).not.toHaveBeenCalled()
        })

        it('does not record outcome for non-autoplay tracks on playerSkip', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const playerStart = handlers.playerStart
            const playerSkip = handlers.playerSkip
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const manualTrack = {
                ...createTrack('listener-1'),
                id: 'manual-track-2',
                durationMS: 100000,
            } as unknown as Track

            await playerStart(queue, manualTrack)
            jest.advanceTimersByTime(3000)
            await playerSkip(queue, manualTrack)

            expect(recordRecommendationOutcomeMock).not.toHaveBeenCalled()
        })

        it('does not record outcome for autoplay track skipped after 30% completion', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const playerStart = handlers.playerStart
            const playerSkip = handlers.playerSkip
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const autoplayTrack = {
                ...createAutoplayTrack('listener-1'),
                id: 'autoplay-track-4',
                durationMS: 100000,
            } as unknown as Track

            await playerStart(queue, autoplayTrack)
            jest.advanceTimersByTime(35000) // 35% through (past the 30% threshold)
            await playerSkip(queue, autoplayTrack)

            expect(recordRecommendationOutcomeMock).not.toHaveBeenCalled()
        })
    })

    describe('autoplay outcome diagnostic log (#1275)', () => {
        const findEvalLog = ():
            { data?: Record<string, unknown> } | undefined =>
            infoLogMock.mock.calls.find(
                (call) =>
                    (call[0] as { message?: string } | undefined)?.message ===
                    'Autoplay outcome eval',
            )?.[0] as { data?: Record<string, unknown> } | undefined

        it('logs path=skip, recordedOutcome=rejected for an autoplay skip before 30%', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const track = {
                ...createAutoplayTrack('listener-1'),
                id: 'diag-skip-reject',
                durationMS: 100000,
            } as unknown as Track

            await handlers.playerStart(queue, track)
            jest.advanceTimersByTime(15000) // 15%
            await handlers.playerSkip(queue, track)

            expect(findEvalLog()).toMatchObject({
                data: {
                    path: 'skip',
                    trackId: 'diag-skip-reject',
                    hasStartTime: true,
                    playedRatio: 0.15,
                    recordedOutcome: 'rejected',
                },
            })
        })

        it('logs recordedOutcome=ambiguous(dropped) for an autoplay skip after 30%', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const track = {
                ...createAutoplayTrack('listener-1'),
                id: 'diag-skip-ambig',
                durationMS: 100000,
            } as unknown as Track

            await handlers.playerStart(queue, track)
            jest.advanceTimersByTime(55000) // 55%
            await handlers.playerSkip(queue, track)

            expect(findEvalLog()).toMatchObject({
                data: { path: 'skip', recordedOutcome: 'ambiguous(dropped)' },
            })
        })

        it('logs path=finish, recordedOutcome=accepted for an autoplay finish past 30%', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const track = {
                ...createAutoplayTrack('listener-1'),
                id: 'diag-finish-accept',
                durationMS: 100000,
            } as unknown as Track

            await handlers.playerStart(queue, track)
            jest.advanceTimersByTime(40000)
            await handlers.playerFinish(queue, track)

            expect(findEvalLog()).toMatchObject({
                data: { path: 'finish', recordedOutcome: 'accepted' },
            })
        })

        it('flags hasStartTime=false / no-timing when a skip has no recorded start (the H1 race)', async () => {
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const track = {
                ...createAutoplayTrack('listener-1'),
                id: 'diag-no-timing',
                durationMS: 100000,
            } as unknown as Track

            // No playerStart → no start time recorded for this track.
            await handlers.playerSkip(queue, track)

            expect(findEvalLog()).toMatchObject({
                data: {
                    hasStartTime: false,
                    playedRatio: null,
                    recordedOutcome: 'none(no-timing)',
                },
            })
        })

        it('does not emit the diagnostic for non-autoplay tracks', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const track = {
                ...createTrack('listener-1'),
                id: 'diag-manual',
                durationMS: 100000,
            } as unknown as Track

            await handlers.playerStart(queue, track)
            jest.advanceTimersByTime(10000)
            await handlers.playerSkip(queue, track)

            expect(findEvalLog()).toBeUndefined()
        })
    })

    // #1275 probe: prod shows 0 rejected all-time despite a working accepted
    // path. The isolated tests above pass, so the per-event logic is correct.
    // These exercise the REALISTIC continuous-autoplay sequencing where the
    // next track's playerStart interleaves with the previous track's terminal
    // event — guildTrackStartTimes is keyed per-GUILD (one timestamp shared
    // across overlapping track lifecycles), which the isolated tests never hit.
    describe('interleaved continuous-autoplay sequencing (#1275 probe)', () => {
        const autoplay = (id: string) =>
            ({
                ...createAutoplayTrack('listener-1'),
                id,
                durationMS: 100000,
            }) as unknown as Track

        it('records rejected for an early skip that follows a completed track (finish→start→skip order)', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const trackA = autoplay('seq-A')
            const trackB = autoplay('seq-B')

            await handlers.playerStart(queue, trackA)
            jest.advanceTimersByTime(90000) // A plays to 90%
            await handlers.playerFinish(queue, trackA) // accepted, clears startTime
            await handlers.playerStart(queue, trackB) // startTime reset for B
            jest.advanceTimersByTime(10000) // B plays 10%
            await handlers.playerSkip(queue, trackB)

            expect(recordRecommendationOutcomeMock).toHaveBeenCalledWith({
                guildId: 'guild-1',
                trackId: 'seq-A',
                outcome: 'accepted',
            })
            expect(recordRecommendationOutcomeMock).toHaveBeenCalledWith({
                guildId: 'guild-1',
                trackId: 'seq-B',
                outcome: 'rejected',
            })
        })

        it('records rejected when the next track starts BEFORE the skip event fires (start→start→skip order)', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const trackA = autoplay('race-A')
            const trackB = autoplay('race-B')

            await handlers.playerStart(queue, trackA)
            jest.advanceTimersByTime(10000) // A plays 10%, user skips
            // discord-player advances to B before emitting skip for A
            await handlers.playerStart(queue, trackB)
            await handlers.playerSkip(queue, trackA)

            // A was skipped early — it must register as a rejection, not vanish.
            expect(recordRecommendationOutcomeMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    trackId: 'race-A',
                    outcome: 'rejected',
                }),
            )
        })

        it('does NOT misrecord a completed track as rejected when the next track starts before its finish event (start→start→finish order)', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const trackA = autoplay('mis-A')
            const trackB = autoplay('mis-B')

            await handlers.playerStart(queue, trackA)
            jest.advanceTimersByTime(90000) // A plays to 90% — a clear ACCEPT
            // next track begins before A's (buffered) finish event arrives
            await handlers.playerStart(queue, trackB)
            await handlers.playerFinish(queue, trackA)

            // A genuinely completed; the shared per-guild startTime must not
            // cause it to be misclassified as a rejection.
            expect(recordRecommendationOutcomeMock).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    trackId: 'mis-A',
                    outcome: 'rejected',
                }),
            )
        })
    })

    // #2334: discord-player re-dispatches the SAME Track instance under repeat
    // modes (verified in discord-player's dist — history.push(track) at :5904,
    // then that identical object comes back out at :5914/:5922). A per-instance
    // WeakMap<Track, number> only holds one value, so if the next repeat's
    // playerStart fires (and overwrites the entry) before the previous play's
    // playerFinish reads it, that finish gets the wrong play's start time.
    describe('repeat-mode same-instance start time collision (#2334)', () => {
        it('gives each play of the SAME Track instance its own start time when the next start fires before the previous finish', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            // One Track object played twice — discord-player's repeat dispatch
            // reuses the identical instance, not a copy.
            const track = {
                ...createAutoplayTrack('listener-1'),
                id: 'repeat-collide',
                durationMS: 100000,
            } as unknown as Track

            await handlers.playerStart(queue, track) // play N starts at t=0
            jest.advanceTimersByTime(90000)
            // repeat re-dispatches the SAME instance for play N+1 before play
            // N's playerFinish has been emitted
            await handlers.playerStart(queue, track) // play N+1 starts at t=90000
            jest.advanceTimersByTime(5000)
            await handlers.playerFinish(queue, track) // finish for play N (t=95000)
            jest.advanceTimersByTime(5000)
            await handlers.playerFinish(queue, track) // finish for play N+1 (t=100000)

            // Play N: started at 0, finished at 95000 -> 95% played -> accepted.
            expect(recordRecommendationOutcomeMock).toHaveBeenNthCalledWith(1, {
                guildId: 'guild-1',
                trackId: 'repeat-collide',
                outcome: 'accepted',
            })
            // Play N+1: started at 90000, finished at 100000 -> 10% played ->
            // rejected. A collided start time would either misclassify this as
            // accepted (using play N's 0) or drop it entirely (already
            // consumed by play N's finish).
            expect(recordRecommendationOutcomeMock).toHaveBeenNthCalledWith(2, {
                guildId: 'guild-1',
                trackId: 'repeat-collide',
                outcome: 'rejected',
            })
        })

        // The terminal handlers await scrobble and history work before they use
        // the start time. If they read the queue then removed from it across
        // that await, two overlapping finishes could take the same entry. Both
        // handlers here enter before either's awaits resolve.
        it('gives each of two concurrently running finishes its own start time', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const track = {
                ...createAutoplayTrack('listener-1'),
                id: 'concurrent-finish',
                durationMS: 100000,
            } as unknown as Track

            await handlers.playerStart(queue, track)
            jest.advanceTimersByTime(90000)
            await handlers.playerStart(queue, track)
            jest.advanceTimersByTime(5000)

            await Promise.all([
                handlers.playerFinish(queue, track),
                handlers.playerFinish(queue, track),
            ])

            const outcomes = recordRecommendationOutcomeMock.mock.calls.map(
                (call) => (call[0] as { outcome: string }).outcome,
            )
            // One play ran 95s of 100s, the other 5s. Taking the same entry
            // twice would classify both the same way.
            expect(outcomes.sort()).toEqual(['accepted', 'rejected'])
        })

        // #2298: the mirror case. Two DISTINCT Track objects can carry the same
        // track id, because the same song can be queued twice and be in flight
        // at once. This guards the behaviour, not the key: it fails if the store
        // ever goes back to holding a single start time per entry, whichever way
        // that entry is keyed.
        it('gives two distinct Track objects sharing one track id their own start times', async () => {
            jest.useFakeTimers()
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.AUTOPLAY)
            const base = {
                ...createAutoplayTrack('listener-1'),
                id: 'same-id',
                durationMS: 100000,
            }
            const trackA = { ...base } as unknown as Track
            const trackB = { ...base } as unknown as Track

            await handlers.playerStart(queue, trackA)
            jest.advanceTimersByTime(90000)
            await handlers.playerStart(queue, trackB)
            jest.advanceTimersByTime(5000)
            await handlers.playerFinish(queue, trackA) // 95% played
            jest.advanceTimersByTime(5000)
            await handlers.playerFinish(queue, trackB) // 10% played

            expect(recordRecommendationOutcomeMock).toHaveBeenNthCalledWith(1, {
                guildId: 'guild-1',
                trackId: 'same-id',
                outcome: 'accepted',
            })
            expect(recordRecommendationOutcomeMock).toHaveBeenNthCalledWith(2, {
                guildId: 'guild-1',
                trackId: 'same-id',
                outcome: 'rejected',
            })
        })
    })
})

describe('track history playback fields (#2652)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        guildRecentSkipCounts.clear()
        replenishQueueMock.mockResolvedValue(undefined)
        addTrackToHistoryMock.mockResolvedValue(undefined)
        sendNowPlayingEmbedMock.mockResolvedValue(undefined)
        updateLastFmNowPlayingMock.mockResolvedValue(undefined)
        scrobbleCurrentTrackIfLastFmMock.mockResolvedValue(undefined)
        saveSnapshotMock.mockResolvedValue(undefined)
        recordImplicitFeedbackMock.mockResolvedValue(undefined)
        recordRecommendationOutcomeMock.mockResolvedValue(undefined)
        jest.useFakeTimers()
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    it('a manual skip records one skipped row with the seconds played, not a second row on the following finish', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = { ...createTrack('history-skip'), durationMS: 200_000 }

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(42_000)
        await handlers.playerSkip(queue, asTrack(track), 'MANUAL')
        await handlers.playerFinish(queue, asTrack(track))

        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(1)
        expect(addTrackToHistoryMock).toHaveBeenCalledWith(track, 'guild-1', {
            skipped: true,
            playDuration: 42,
        })
        expect(scrobbleCurrentTrackIfLastFmMock).toHaveBeenCalledTimes(1)
        expect(scrobbleCurrentTrackIfLastFmMock).toHaveBeenCalledWith(
            queue,
            track,
            42,
        )
    })

    it('a play that ends on its own records the seconds played and is not skipped', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = { ...createTrack('history-finish'), durationMS: 200_000 }

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(199_600)
        await handlers.playerFinish(queue, asTrack(track))

        expect(addTrackToHistoryMock).toHaveBeenCalledWith(track, 'guild-1', {
            playDuration: 200,
        })
        // The play time reaches the scrobble gate on finish too.
        expect(scrobbleCurrentTrackIfLastFmMock).toHaveBeenCalledWith(
            queue,
            track,
            200,
        )
    })

    it('a stream that never started (ERR_NO_STREAM) is neither recorded nor scrobbled', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = createTrack('history-no-stream')

        await handlers.playerSkip(queue, track, 'ERR_NO_STREAM')

        expect(addTrackToHistoryMock).not.toHaveBeenCalled()
        expect(scrobbleCurrentTrackIfLastFmMock).not.toHaveBeenCalled()
    })

    it('a finish for a track whose stream never started records and scrobbles nothing but still runs queue exhaustion', async () => {
        const handlers = setupHandlers()
        // Empty queue, so the exhaustion branch (clearStatus) really runs.
        const queue = emptyQueue()
        const track = createTrack('history-finish-no-start')

        await handlers.playerFinish(queue, track)

        expect(addTrackToHistoryMock).not.toHaveBeenCalled()
        expect(scrobbleCurrentTrackIfLastFmMock).not.toHaveBeenCalled()
        expect(clearStatusMock).toHaveBeenCalledWith(queue)
    })

    it('an ERR_NO_STREAM skip followed by the finish for the same track records nothing', async () => {
        const handlers = setupHandlers()
        const queue = emptyQueue()
        const track = createTrack('history-no-stream-finish')

        await handlers.playerSkip(queue, track, 'ERR_NO_STREAM')
        await handlers.playerFinish(queue, track)

        expect(addTrackToHistoryMock).not.toHaveBeenCalled()
        expect(scrobbleCurrentTrackIfLastFmMock).not.toHaveBeenCalled()
        expect(clearStatusMock).toHaveBeenCalledWith(queue)
    })

    it('a requested stream that dies right after it starts is not recorded and is recovered', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        const track = {
            ...createTrack('collapsed-request'),
            durationMS: 240_000,
        }

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(100)
        await handlers.playerFinish(queue, asTrack(track))

        expect(addTrackToHistoryMock).not.toHaveBeenCalled()
        expect(scrobbleCurrentTrackIfLastFmMock).not.toHaveBeenCalled()
        expect(recoverCollapsedRequestMock).toHaveBeenCalledWith(queue, track)
    })

    it('an autoplay pick whose stream dies at once is not a rejection and is not recovered', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.AUTOPLAY)
        const track = { ...createAutoplayTrack(), durationMS: 240_000 }

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(100)
        await handlers.playerFinish(queue, asTrack(track))

        expect(recordRecommendationOutcomeMock).not.toHaveBeenCalled()
        expect(recordAutoplayRejectionMock).not.toHaveBeenCalled()
        expect(addTrackToHistoryMock).not.toHaveBeenCalled()
        expect(recoverCollapsedRequestMock).not.toHaveBeenCalled()
    })

    it('the autoplay pick set aside for a recovered request is not recorded as a skip', async () => {
        const handlers = setupHandlers()
        const pick = { ...createAutoplayTrack(), durationMS: 240_000 }
        const queue = createQueue(QueueRepeatMode.AUTOPLAY) as unknown as {
            currentTrack: Track
            insertTrack: jest.Mock
            node: { skip: jest.Mock }
        }
        queue.currentTrack = asTrack(pick)
        queue.insertTrack = jest.fn()
        queue.node.skip = jest.fn()
        const { recoverCollapsedRequest } =
            jest.requireActual<typeof import('./collapsedStream')>(
                './collapsedStream',
            )

        await handlers.playerStart(asGuildQueue(queue), asTrack(pick))
        await recoverCollapsedRequest(
            asGuildQueue(queue),
            createTrack('collapsed'),
            { recover: async () => createTrack('replacement') },
        )
        await handlers.playerSkip(asGuildQueue(queue), asTrack(pick), 'MANUAL')

        expect(queue.node.skip).toHaveBeenCalledTimes(1)
        expect(addTrackToHistoryMock).not.toHaveBeenCalled()
        expect(recordAutoplayRejectionMock).not.toHaveBeenCalled()
        expect(recordRecommendationOutcomeMock).not.toHaveBeenCalled()
    })

    it('a requested track that played past the collapse window records normally', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = { ...createTrack('short-but-real'), durationMS: 240_000 }

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(2_000)
        await handlers.playerFinish(queue, asTrack(track))

        expect(recoverCollapsedRequestMock).not.toHaveBeenCalled()
        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(1)
    })

    it('a normal start then finish still records once with the play time and scrobbles once', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.OFF)
        const track = { ...createTrack('history-normal'), durationMS: 120_000 }

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(120_000)
        await handlers.playerFinish(queue, asTrack(track))

        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(1)
        expect(addTrackToHistoryMock).toHaveBeenCalledWith(track, 'guild-1', {
            playDuration: 120,
        })
        expect(scrobbleCurrentTrackIfLastFmMock).toHaveBeenCalledTimes(1)
        expect(scrobbleCurrentTrackIfLastFmMock).toHaveBeenCalledWith(
            queue,
            track,
            120,
        )
    })

    it('a skip whose finish never came does not suppress the next play of the same track', async () => {
        const handlers = setupHandlers()
        const queue = createQueue(QueueRepeatMode.TRACK)
        const track = { ...createTrack('history-repeat'), durationMS: 200_000 }

        await handlers.playerStart(queue, asTrack(track))
        await handlers.playerSkip(queue, asTrack(track), 'MANUAL')
        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(10_000)
        await handlers.playerFinish(queue, asTrack(track))

        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(2)
        expect(addTrackToHistoryMock).toHaveBeenLastCalledWith(
            track,
            'guild-1',
            { playDuration: 10 },
        )
    })
})

describe('track history when a queue is deleted mid-play', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        guildRecentSkipCounts.clear()
        replenishQueueMock.mockResolvedValue(undefined)
        addTrackToHistoryMock.mockResolvedValue(undefined)
        sendNowPlayingEmbedMock.mockResolvedValue(undefined)
        updateLastFmNowPlayingMock.mockResolvedValue(undefined)
        scrobbleCurrentTrackIfLastFmMock.mockResolvedValue(undefined)
        saveSnapshotMock.mockResolvedValue(undefined)
        recordImplicitFeedbackMock.mockResolvedValue(undefined)
        recordRecommendationOutcomeMock.mockResolvedValue(undefined)
        jest.useFakeTimers()
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    // discord-player stops the voice player before it emits queueDelete (and
    // after skip/finish), so queue.currentTrack is null on these paths; the
    // handlers must not depend on it.
    function makeQueue(guildId = 'guild-1'): GuildQueue {
        const base = createQueue(QueueRepeatMode.OFF) as unknown as {
            guild: { id: string; name: string }
        }
        return {
            ...base,
            guild: { ...base.guild, id: guildId },
            currentTrack: null,
        } as unknown as GuildQueue
    }

    function sessionEnd(guildId = 'guild-1') {
        return infoLogMock.mock.calls
            .map(([entry]) => entry)
            .filter(
                (entry) =>
                    entry.message === 'Session ended' &&
                    entry.data.guildId === guildId,
            )
            .at(-1)?.data
    }

    it('logs how many tracks were skipped in a row before the session ended', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue()
        const played = { ...createTrack('streak-0'), durationMS: 200_000 }
        const picked = {
            ...createTrack('streak-1'),
            durationMS: 200_000,
            metadata: { isAutoplay: true },
        }
        const requested = { ...createTrack('streak-2'), durationMS: 200_000 }

        await handlers.playerStart(queue, asTrack(played))
        jest.advanceTimersByTime(190_000)
        await handlers.playerFinish(queue, asTrack(played))
        await handlers.playerStart(queue, asTrack(picked))
        jest.advanceTimersByTime(5_000)
        await handlers.playerSkip(queue, asTrack(picked))
        await handlers.playerStart(queue, asTrack(requested))
        jest.advanceTimersByTime(5_000)
        await handlers.playerSkip(queue, asTrack(requested))
        await handlers.queueDelete(queue)

        expect(sessionEnd()).toMatchObject({
            skipsBeforeEnd: 2,
            autoplaySkipsBeforeEnd: 1,
        })
    })

    it('a queue deleted to hand it to the standby is not a session end', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue('guild-moved')
        const track = { ...createTrack('moved-0'), durationMS: 200_000 }
        await handlers.playerStart(queue, asTrack(track))
        markGuildHandedOut('guild-moved')
        try {
            await handlers.queueDelete(queue)
        } finally {
            resetGuildHandoverStateForTests()
        }

        expect(sessionEnd('guild-moved')).toBeUndefined()
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Session handed over to the standby',
            }),
        )
    })

    it('a queue torn down by the shutdown after its save is not a session end', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue('guild-shutdown')
        const track = { ...createTrack('shutdown-0'), durationMS: 200_000 }
        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(60_000)
        isLeftForNextBotMock.mockReturnValueOnce(true)
        await handlers.queueDelete(queue)

        expect(sessionEnd('guild-shutdown')).toBeUndefined()
        // The next bot resumes the track and records the whole play.
        expect(addTrackToHistoryMock).not.toHaveBeenCalled()
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Session left for the next bot (shutdown)',
            }),
        )
    })

    it('a track resumed after a deploy counts what the old bot played, once', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue('guild-resumed')
        const track = {
            ...createTrack('resumed-0'),
            durationMS: 200_000,
            metadata: {
                resumedFromMs: 120_000,
                sessionCounted: true,
            } as Record<string, unknown>,
            setMetadata(m: Record<string, unknown>) {
                this.metadata = m
            },
        }
        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(79_600)
        await handlers.playerFinish(queue, asTrack(track))

        // One play of the whole track, not 80 s of a skipped one.
        expect(addTrackToHistoryMock).toHaveBeenCalledWith(
            track,
            'guild-resumed',
            { playDuration: 200 },
        )

        // A repeat of the same Track object is a new play, in full.
        expect(track.metadata).toEqual({})
        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(10_000)
        await handlers.playerFinish(queue, asTrack(track))
        expect(addTrackToHistoryMock).toHaveBeenLastCalledWith(
            track,
            'guild-resumed',
            expect.objectContaining({ playDuration: 10 }),
        )
        await handlers.queueDelete(queue)
        // The old bot counted the first start; the repeat counts here.
        expect(sessionEnd('guild-resumed')).toMatchObject({ tracks: 1 })
    })

    it('marks a session whose audio never came from YouTube', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue()
        const bridged = { ...createTrack('sc-0'), durationMS: 200_000 }
        resolveActualStreamSourceMock.mockReturnValueOnce('soundcloud-bridge')

        await handlers.playerStart(queue, asTrack(bridged))
        await handlers.queueDelete(queue)

        expect(sessionEnd()).toMatchObject({
            tracks: 1,
            youtubeTracks: 0,
            withoutYoutube: true,
        })
    })

    it('counts the tracks of a session that took audio from YouTube', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue()
        const fromYoutube = { ...createTrack('yt-0'), durationMS: 200_000 }
        resolveActualStreamSourceMock.mockReturnValueOnce('youtube')

        await handlers.playerStart(queue, asTrack(fromYoutube))
        await handlers.queueDelete(queue)

        expect(sessionEnd()).toMatchObject({
            tracks: 1,
            youtubeTracks: 1,
            withoutYoutube: false,
        })
    })

    describe('end reason', () => {
        afterEach(() => {
            isEndLeaveMock.mockReturnValue(false)
            resetSessionEndReasonsForTests()
        })

        it('logs the cause marked before the delete (/stop)', async () => {
            const handlers = setupHandlers()
            const queue = makeQueue()
            markSessionEnd('guild-1', 'stop')

            await handlers.queueDelete(queue)

            expect(sessionEnd()).toMatchObject({ endReason: 'stop' })
        })

        it('reads discord-player leaving an autoplay queue that ran dry as autoplay_ran_dry', async () => {
            const handlers = setupHandlers()
            const queue = makeQueue()
            ;(queue as unknown as { repeatMode: number }).repeatMode =
                QueueRepeatMode.AUTOPLAY
            isEndLeaveMock.mockReturnValue(true)

            await handlers.queueDelete(queue)

            expect(sessionEnd()).toMatchObject({
                endReason: 'autoplay_ran_dry',
            })
        })

        it('reads the same leave without autoplay as queue_end', async () => {
            const handlers = setupHandlers()
            isEndLeaveMock.mockReturnValue(true)

            await handlers.queueDelete(makeQueue())

            expect(sessionEnd()).toMatchObject({ endReason: 'queue_end' })
        })

        it('reads a delete with leaveOnEmpty on and nobody in the call as empty_channel', async () => {
            const handlers = setupHandlers()
            const queue = makeQueue()
            ;(queue as unknown as { options: object }).options = {
                leaveOnEmpty: true,
            }

            await handlers.queueDelete(queue)

            expect(sessionEnd()).toMatchObject({ endReason: 'empty_channel' })
        })

        it('says unknown when nothing explains the delete', async () => {
            const handlers = setupHandlers()

            await handlers.queueDelete(makeQueue())

            expect(sessionEnd()).toMatchObject({ endReason: 'unknown' })
        })
    })

    it('leaves the YouTube mark out of a session that started no track', async () => {
        const handlers = setupHandlers()

        await handlers.queueDelete(makeQueue('guild-empty'))

        expect(sessionEnd('guild-empty')).toMatchObject({ tracks: 0 })
        expect(sessionEnd('guild-empty')).not.toHaveProperty('withoutYoutube')
    })

    it('resets the skip streak when a track plays through', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue()
        const skipped = { ...createTrack('reset-0'), durationMS: 200_000 }
        const played = { ...createTrack('reset-1'), durationMS: 200_000 }

        await handlers.playerStart(queue, asTrack(skipped))
        jest.advanceTimersByTime(5_000)
        await handlers.playerSkip(queue, asTrack(skipped))
        await handlers.playerStart(queue, asTrack(played))
        jest.advanceTimersByTime(190_000)
        await handlers.playerFinish(queue, asTrack(played))
        await handlers.queueDelete(queue)

        expect(sessionEnd()).toMatchObject({ skipsBeforeEnd: 0 })
    })

    it('does not count a skip after most of the track was heard', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue()
        const early = { ...createTrack('late-0'), durationMS: 200_000 }
        const late = { ...createTrack('late-1'), durationMS: 200_000 }

        await handlers.playerStart(queue, asTrack(early))
        jest.advanceTimersByTime(5_000)
        await handlers.playerSkip(queue, asTrack(early))
        await handlers.playerStart(queue, asTrack(late))
        jest.advanceTimersByTime(150_000)
        await handlers.playerSkip(queue, asTrack(late))
        await handlers.queueDelete(queue)

        expect(sessionEnd()).toMatchObject({ skipsBeforeEnd: 0 })
    })

    it('counts the last skip even when the session ends before its writes finish', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue()
        const skipped = { ...createTrack('race-0'), durationMS: 200_000 }
        let release: () => void = () => {}
        addTrackToHistoryMock.mockReturnValueOnce(
            new Promise<void>((resolve) => {
                release = resolve
            }),
        )

        await handlers.playerStart(queue, asTrack(skipped))
        jest.advanceTimersByTime(5_000)
        const skipping = handlers.playerSkip(queue, asTrack(skipped))
        await handlers.queueDelete(queue)
        release()
        await skipping

        expect(sessionEnd()).toMatchObject({ skipsBeforeEnd: 1 })
    })

    it('starts the next session with no skip streak', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue()
        const skipped = { ...createTrack('next-0'), durationMS: 200_000 }

        await handlers.playerStart(queue, asTrack(skipped))
        jest.advanceTimersByTime(5_000)
        await handlers.playerSkip(queue, asTrack(skipped))
        await handlers.queueDelete(queue)
        await handlers.queueDelete(queue)

        expect(sessionEnd()).toMatchObject({ skipsBeforeEnd: 0 })
    })

    it('records the interrupted play once, with the seconds played (/stop, /leave, disconnect, empty channel)', async () => {
        const handlers = setupHandlers()
        const track = { ...createTrack('delete-stop'), durationMS: 200_000 }
        const queue = makeQueue()

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(65_000)
        await handlers.queueDelete(queue)
        // A second delete signal for the same play (e.g. disconnect after
        // stop) finds nothing left to record.
        await handlers.queueDelete(queue)

        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(1)
        expect(addTrackToHistoryMock).toHaveBeenCalledWith(track, 'guild-1', {
            playDuration: 65,
        })
        expect(scrobbleCurrentTrackIfLastFmMock).toHaveBeenCalledTimes(1)
        expect(scrobbleCurrentTrackIfLastFmMock).toHaveBeenCalledWith(
            queue,
            track,
            65,
        )
    })

    it('hands the cut-short play time to the scrobbler for a short /stop and a long skip', async () => {
        const handlers = setupHandlers()
        const stopped = { ...createTrack('stop-short'), durationMS: 200_000 }
        const stopQueue = makeQueue()
        await handlers.playerStart(stopQueue, asTrack(stopped))
        jest.advanceTimersByTime(2_000)
        await handlers.queueDelete(stopQueue)

        const skipped = { ...createTrack('skip-long'), durationMS: 200_000 }
        const skipQueue = makeQueue()
        await handlers.playerStart(skipQueue, asTrack(skipped))
        jest.advanceTimersByTime(150_000)
        await handlers.playerSkip(skipQueue, asTrack(skipped), 'MANUAL')

        expect(scrobbleCurrentTrackIfLastFmMock).toHaveBeenNthCalledWith(
            1,
            stopQueue,
            stopped,
            2,
        )
        expect(scrobbleCurrentTrackIfLastFmMock).toHaveBeenNthCalledWith(
            2,
            skipQueue,
            skipped,
            150,
        )
    })

    it('starts the autoplay failure streak over when the queue is deleted', async () => {
        const { recordAutoplayStreamFailure } = jest.requireActual<
            typeof import('./autoplayFailureStreak')
        >('./autoplayFailureStreak')
        const handlers = setupHandlers()
        const queue = makeQueue()
        recordAutoplayStreamFailure('guild-1')
        recordAutoplayStreamFailure('guild-1')

        await handlers.queueDelete(queue)

        expect(recordAutoplayStreamFailure('guild-1')).toBe(1)
    })

    it('does not record again when a skip already recorded the play', async () => {
        const handlers = setupHandlers()
        const track = {
            ...createTrack('delete-after-skip'),
            durationMS: 200_000,
        }
        const queue = makeQueue()

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(10_000)
        await handlers.playerSkip(queue, asTrack(track), 'MANUAL')
        await handlers.queueDelete(queue)

        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(1)
        expect(addTrackToHistoryMock).toHaveBeenCalledWith(track, 'guild-1', {
            skipped: true,
            playDuration: 10,
        })
    })

    it('does not record again when the play already finished', async () => {
        const handlers = setupHandlers()
        const track = {
            ...createTrack('delete-after-finish'),
            durationMS: 200_000,
        }
        const queue = makeQueue()

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(200_000)
        await handlers.playerFinish(queue, asTrack(track))
        await handlers.queueDelete(queue)

        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(1)
        expect(addTrackToHistoryMock).toHaveBeenCalledWith(track, 'guild-1', {
            playDuration: 200,
        })
    })

    it('still records a normal finish exactly once when no delete follows', async () => {
        const handlers = setupHandlers()
        const track = { ...createTrack('finish-only'), durationMS: 100_000 }
        const queue = makeQueue()

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(100_000)
        await handlers.playerFinish(queue, asTrack(track))

        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(1)
    })

    it('records nothing for a stream that never started (ERR_NO_STREAM) or an idle queue', async () => {
        const handlers = setupHandlers()
        const failed = createTrack('delete-no-stream')
        const failedQueue = makeQueue()

        await handlers.playerSkip(failedQueue, failed, 'ERR_NO_STREAM')
        await handlers.queueDelete(failedQueue)
        await handlers.queueDelete(makeQueue())

        expect(addTrackToHistoryMock).not.toHaveBeenCalled()
        expect(scrobbleCurrentTrackIfLastFmMock).not.toHaveBeenCalled()
    })

    it('clears the idle-disconnect timer so it cannot hit a new session (#2985)', async () => {
        const handlers = setupHandlers()
        clearIdleTimerMock.mockClear()

        await handlers.queueDelete(makeQueue('guild-idle'))

        expect(clearIdleTimerMock).toHaveBeenCalledWith('guild-idle')
    })

    it('arms the leave notice when the queue runs dry and drops it when music starts', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue('guild-leave')

        await handlers.emptyQueue(queue)
        expect(armEndLeaveNoticeMock).toHaveBeenCalledWith(queue)

        await handlers.playerStart(queue, asTrack(createTrack('back')))
        expect(clearLeaveNoticeMock).toHaveBeenCalledWith('guild-leave')
    })

    it('clears the per-guild autoplay state of the ended session (#3280)', async () => {
        const handlers = setupHandlers()
        clearAutoplayGuildStateMock.mockClear()

        await handlers.queueDelete(makeQueue('guild-ended'))

        expect(clearAutoplayGuildStateMock).toHaveBeenCalledWith('guild-ended')
    })

    it('does not throw when the scrobble fails', async () => {
        const handlers = setupHandlers()
        const track = {
            ...createTrack('delete-scrobble-error'),
            durationMS: 200_000,
        }
        const queue = makeQueue()
        scrobbleCurrentTrackIfLastFmMock.mockRejectedValueOnce(
            new Error('boom'),
        )

        await handlers.playerStart(queue, asTrack(track))
        await expect(handlers.queueDelete(queue)).resolves.toBeUndefined()
    })

    it('does not throw when the history write fails', async () => {
        const handlers = setupHandlers()
        const track = {
            ...createTrack('delete-history-error'),
            durationMS: 200_000,
        }
        const queue = makeQueue()
        addTrackToHistoryMock.mockRejectedValueOnce(new Error('db down'))

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(60_000)
        await expect(handlers.queueDelete(queue)).resolves.toBeUndefined()
        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(1)
    })

    it('keeps manual pauses and ordinary queues on their existing schedules', () => {
        const manual = makeQueue('manual')
        const ordinary = makeQueue('ordinary')
        Object.assign(manual, {
            options: { leaveOnEmpty: false, leaveOnEnd: false },
            node: { isPaused: () => true },
        })
        Object.assign(ordinary, {
            options: { leaveOnEmpty: true, leaveOnEnd: true },
            node: { isPaused: () => true },
        })
        markPausedOnEmpty(ordinary)
        const run = jest.fn()
        for (const timers of nextTrackTimers) {
            timers.schedule(manual, 1000, run)
            timers.schedule(ordinary, 1000, run)
        }
        jest.advanceTimersByTime(1_000)
        expect(run).toHaveBeenCalledTimes(4)
    })

    it('freezes both existing timers when restore adopts a pause without a playerPause event', () => {
        const handlers = setupHandlers()
        const queue = makeQueue('restored')
        let paused = true
        const setPaused = jest.fn()
        Object.assign(queue, {
            options: {
                leaveOnEmpty: false,
                leaveOnEnd: false,
                pauseOnEmpty: true,
            },
            channel: { members: { filter: () => ({ size: 0 }) } },
            node: { isPlaying: () => false, isPaused: () => paused, setPaused },
        })
        const lookup = jest.fn()
        const warm = jest.fn()
        nextTrackTimers[0].schedule(queue, 15_000, lookup)
        nextTrackTimers[1].schedule(queue, 45_000, warm)
        jest.advanceTimersByTime(5_000)
        expect(pauseInEmptyChannel(queue)).toBe(true)
        expect(setPaused).not.toHaveBeenCalled()
        jest.advanceTimersByTime(120_000)
        expect(lookup.mock.calls.length + warm.mock.calls.length).toBe(0)
        paused = false
        handlers.playerResume(queue)
        jest.advanceTimersByTime(9_999)
        expect(lookup).not.toHaveBeenCalled()
        jest.advanceTimersByTime(1)
        expect(lookup).toHaveBeenCalledTimes(1)
        jest.advanceTimersByTime(29_999)
        expect(warm).not.toHaveBeenCalled()
        jest.advanceTimersByTime(1)
        expect(warm).toHaveBeenCalledTimes(1)
        jest.advanceTimersByTime(120_000)
        expect(lookup).toHaveBeenCalledTimes(1)
        expect(warm).toHaveBeenCalledTimes(1)
    })

    it('rechecks the empty hold before firing even if a notification was missed', () => {
        const queue = makeQueue('missed')
        let paused = false
        Object.assign(queue, {
            options: { leaveOnEmpty: false, leaveOnEnd: false },
            node: { isPaused: () => paused },
        })
        const run = jest.fn()
        nextTrackTimers[0].schedule(queue, 1000, run)
        paused = true
        markPausedOnEmpty(queue)
        jest.advanceTimersByTime(10_000)
        expect(run).not.toHaveBeenCalled()
        paused = false
        setupHandlers().playerResume(queue)
        jest.advanceTimersByTime(1)
        expect(run).toHaveBeenCalledTimes(1)
    })

    it('freezes both countdowns across an empty hold and resumes each exactly once', () => {
        const handlers = setupHandlers()
        const queue = makeQueue()
        let paused = false
        Object.assign(queue, {
            options: { leaveOnEmpty: false, leaveOnEnd: false },
            node: { isPaused: () => paused },
        })
        const run = jest.fn()
        for (const timers of nextTrackTimers)
            timers.schedule(queue, 15_000, run)
        jest.advanceTimersByTime(5_000)
        paused = true
        handlers.playerPause(queue)
        markPausedOnEmpty(queue)
        jest.advanceTimersByTime(120_000)
        expect(run).not.toHaveBeenCalled()
        paused = false
        handlers.playerResume(queue)
        jest.advanceTimersByTime(9_999)
        expect(run).not.toHaveBeenCalled()
        handlers.playerResume(queue)
        jest.advanceTimersByTime(1)
        expect(run).toHaveBeenCalledTimes(2)
    })

    it('discards held work on deletion even if a late resume arrives', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue()
        Object.assign(queue, {
            options: { leaveOnEmpty: false, leaveOnEnd: false },
            node: { isPaused: () => true },
        })
        markPausedOnEmpty(queue)
        const run = jest.fn()
        for (const timers of nextTrackTimers) timers.schedule(queue, 1000, run)
        await handlers.queueDelete(queue)
        handlers.playerResume(queue)
        jest.advanceTimersByTime(10_000)
        expect(run).not.toHaveBeenCalled()
    })

    it('does not count paused time as played (stop after pause and resume)', async () => {
        const handlers = setupHandlers()
        const track = { ...createTrack('delete-paused'), durationMS: 200_000 }
        const queue = makeQueue()

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(10_000)
        handlers.playerPause(queue)
        jest.advanceTimersByTime(100_000)
        handlers.playerResume(queue)
        jest.advanceTimersByTime(20_000)
        await handlers.queueDelete(queue)

        expect(addTrackToHistoryMock).toHaveBeenCalledWith(track, 'guild-1', {
            playDuration: 30,
        })
        expect(scrobbleCurrentTrackIfLastFmMock).toHaveBeenCalledWith(
            queue,
            track,
            30,
        )
    })

    it('does not count a pause still open at skip time', async () => {
        const handlers = setupHandlers()
        const track = { ...createTrack('skip-paused'), durationMS: 200_000 }
        const queue = makeQueue()

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(5_000)
        handlers.playerPause(queue)
        jest.advanceTimersByTime(300_000)
        await handlers.playerSkip(queue, asTrack(track), 'MANUAL')

        expect(addTrackToHistoryMock).toHaveBeenCalledWith(track, 'guild-1', {
            skipped: true,
            playDuration: 5,
        })
    })

    it('a pause from the previous track does not leak into the next play', async () => {
        const handlers = setupHandlers()
        const first = { ...createTrack('pause-first'), durationMS: 200_000 }
        const second = { ...createTrack('pause-second'), durationMS: 200_000 }
        const queue = makeQueue()

        await handlers.playerStart(queue, asTrack(first))
        handlers.playerPause(queue)
        jest.advanceTimersByTime(50_000)
        await handlers.playerSkip(queue, asTrack(first), 'MANUAL')
        await handlers.playerStart(queue, asTrack(second))
        jest.advanceTimersByTime(40_000)
        await handlers.playerFinish(queue, asTrack(second))

        expect(addTrackToHistoryMock).toHaveBeenLastCalledWith(
            second,
            'guild-1',
            { playDuration: 40 },
        )
    })

    it("does not record a different guild's play on delete", async () => {
        const handlers = setupHandlers()
        const track = { ...createTrack('guild-a-track'), durationMS: 200_000 }
        const guildA = makeQueue('guild-a')
        const guildB = makeQueue('guild-b')

        await handlers.playerStart(guildA, asTrack(track))
        jest.advanceTimersByTime(30_000)
        await handlers.queueDelete(guildB)
        expect(addTrackToHistoryMock).not.toHaveBeenCalled()

        await handlers.queueDelete(guildA)
        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(1)
        expect(addTrackToHistoryMock).toHaveBeenCalledWith(track, 'guild-a', {
            playDuration: 30,
        })
    })

    it('records the latest started track when several played in a row', async () => {
        const handlers = setupHandlers()
        const first = { ...createTrack('seq-first'), durationMS: 200_000 }
        const second = { ...createTrack('seq-second'), durationMS: 200_000 }
        const queue = makeQueue()

        await handlers.playerStart(queue, asTrack(first))
        jest.advanceTimersByTime(200_000)
        await handlers.playerFinish(queue, asTrack(first))
        await handlers.playerStart(queue, asTrack(second))
        jest.advanceTimersByTime(12_000)
        await handlers.queueDelete(queue)

        expect(addTrackToHistoryMock).toHaveBeenCalledTimes(2)
        expect(addTrackToHistoryMock).toHaveBeenLastCalledWith(
            second,
            'guild-1',
            { playDuration: 12 },
        )
    })

    it('still falls back to queue.currentTrack when it is set', async () => {
        const handlers = setupHandlers()
        const track = { ...createTrack('current-set'), durationMS: 200_000 }
        const queue = {
            ...makeQueue(),
            currentTrack: track,
        } as unknown as GuildQueue

        await handlers.playerStart(queue, asTrack(track))
        jest.advanceTimersByTime(8_000)
        await handlers.queueDelete(queue)

        expect(addTrackToHistoryMock).toHaveBeenCalledWith(track, 'guild-1', {
            playDuration: 8,
        })
    })
})

describe('autoplay rejection feedback (#2933)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        guildRecentSkipCounts.clear()
        replenishQueueMock.mockResolvedValue(undefined)
        addTrackToHistoryMock.mockResolvedValue(undefined)
        sendNowPlayingEmbedMock.mockResolvedValue(undefined)
        updateLastFmNowPlayingMock.mockResolvedValue(undefined)
        scrobbleCurrentTrackIfLastFmMock.mockResolvedValue(undefined)
        saveSnapshotMock.mockResolvedValue(undefined)
        recordImplicitFeedbackMock.mockResolvedValue(undefined)
        recordRecommendationOutcomeMock.mockResolvedValue(undefined)
        jest.useFakeTimers()
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    function pick(id: string, author: string, isAutoplay = true): Track {
        return {
            id,
            title: `Song ${id}`,
            author,
            url: `https://example.com/${id}`,
            durationMS: 200_000,
            metadata: isAutoplay ? { isAutoplay: true } : {},
        } as unknown as Track
    }

    function makeQueue(queued: Track[] = []): GuildQueue {
        const base = createQueue(QueueRepeatMode.AUTOPLAY) as unknown as {
            tracks: { size: number }
        }
        const tracks = [...queued]
        return {
            ...base,
            currentTrack: null,
            channel: {
                members: new Map([
                    ['u1', { id: 'u1', user: { bot: false } }],
                    ['bot-1', { id: 'bot-1', user: { bot: true } }],
                ]),
            },
            tracks: {
                get size() {
                    return tracks.length
                },
                toArray: () => [...tracks],
            },
            removeTrack: jest.fn((t: Track) => {
                tracks.splice(tracks.indexOf(t), 1)
            }),
        } as unknown as GuildQueue
    }

    it('an early skip of an autoplay pick is recorded for the listeners before the history write', async () => {
        const handlers = setupHandlers()
        const track = pick('a', 'Artist A')
        const queue = makeQueue()

        await handlers.playerStart(queue, track)
        jest.advanceTimersByTime(10_000)
        await handlers.playerSkip(queue, track, 'MANUAL')

        expect(recordAutoplayRejectionMock).toHaveBeenCalledWith(
            'guild-1',
            ['u1'],
            track,
            1,
        )
        expect(
            recordAutoplayRejectionMock.mock.invocationCallOrder[0],
        ).toBeLessThan(addTrackToHistoryMock.mock.invocationCallOrder[0])
        expect(clearSessionMoodCacheMock).toHaveBeenCalledWith('guild-1')
    })

    it('a skip drops queued autoplay picks by the same artist only', async () => {
        const handlers = setupHandlers()
        const track = pick('a', 'Artist A')
        const sameArtistPick = pick('b', 'Artist A')
        const requested = pick('c', 'Artist A', false)
        const otherPick = pick('d', 'Artist D')
        const queue = makeQueue([sameArtistPick, requested, otherPick])

        await handlers.playerStart(queue, track)
        jest.advanceTimersByTime(10_000)
        await handlers.playerSkip(queue, track, 'MANUAL')

        expect(queue.removeTrack).toHaveBeenCalledTimes(1)
        expect(queue.removeTrack).toHaveBeenCalledWith(sameArtistPick)
    })

    it('a late skip or a requested track records no rejection', async () => {
        const handlers = setupHandlers()
        const late = pick('a', 'Artist A')
        const requested = pick('b', 'Artist B', false)
        const queue = makeQueue()

        await handlers.playerStart(queue, late)
        jest.advanceTimersByTime(100_000)
        await handlers.playerSkip(queue, late, 'MANUAL')
        await handlers.playerStart(queue, requested)
        jest.advanceTimersByTime(10_000)
        await handlers.playerSkip(queue, requested, 'MANUAL')

        expect(recordAutoplayRejectionMock).not.toHaveBeenCalled()
    })

    it('judges the skip by audio played, not by time spent paused', async () => {
        const handlers = setupHandlers()
        const track = pick('a', 'Artist A')
        const queue = makeQueue()

        await handlers.playerStart(queue, track)
        jest.advanceTimersByTime(10_000)
        handlers.playerPause(queue)
        jest.advanceTimersByTime(80_000)
        handlers.playerResume(queue)
        jest.advanceTimersByTime(10_000)
        await handlers.playerSkip(queue, track, 'MANUAL')

        expect(recordAutoplayRejectionMock).toHaveBeenCalledWith(
            'guild-1',
            ['u1'],
            track,
            1,
        )
    })

    // discord-player destroys the voice connection, and with it
    // queue.channel, before it emits queueDelete. The bot's own voice state
    // still has the call until the gateway confirms the leave.
    async function endQueue(
        handlers: ReturnType<typeof setupHandlers>,
        queue: GuildQueue,
        reason: Parameters<typeof markSessionEnd>[1] | null,
    ): Promise<void> {
        const torn = queue as any
        torn.guild = {
            ...torn.guild,
            members: { me: { voice: { channel: torn.channel } } },
        }
        torn.channel = null
        if (reason) markSessionEnd('guild-1', reason)
        await handlers.queueDelete(queue)
    }

    const sessionEndData = () =>
        infoLogMock.mock.calls
            .map(([entry]) => entry)
            .find((entry) => entry.message === 'Session ended')?.data

    it.each(['stop', 'stop_web', 'leave'] as const)(
        'a %s early in an autoplay pick is a mild rejection',
        async (reason) => {
            const handlers = setupHandlers()
            const track = pick('a', 'Artist A')
            const queue = makeQueue()

            await handlers.playerStart(queue, track)
            jest.advanceTimersByTime(30_000)
            await endQueue(handlers, queue, reason)

            expect(recordAutoplayRejectionMock).toHaveBeenCalledWith(
                'guild-1',
                ['u1'],
                track,
                0.5,
            )
            expect(sessionEndData()).toMatchObject({
                endReason: reason,
                listeners: 1,
            })
        },
    )

    it('an early stop from the panel with nobody in the call records no rejection', async () => {
        const handlers = setupHandlers()
        const track = pick('a', 'Artist A')
        const queue = makeQueue()
        ;(queue as any).channel = {
            members: new Map([['bot-1', { id: 'bot-1', user: { bot: true } }]]),
        }

        await handlers.playerStart(queue, track)
        jest.advanceTimersByTime(30_000)
        await endQueue(handlers, queue, 'stop_web')

        expect(recordAutoplayRejectionMock).not.toHaveBeenCalled()
    })

    it('a session that failed early in an autoplay pick is no rejection', async () => {
        const handlers = setupHandlers()
        const track = pick('a', 'Artist A')
        const queue = makeQueue()

        await handlers.playerStart(queue, track)
        jest.advanceTimersByTime(30_000)
        await endQueue(handlers, queue, 'recovery_failed')

        expect(recordAutoplayRejectionMock).not.toHaveBeenCalled()
    })

    it('an unexplained end with people in the call is not read as an empty channel', async () => {
        const handlers = setupHandlers()
        const queue = makeQueue()
        ;(queue as any).options = { leaveOnEmpty: true }

        await handlers.playerStart(queue, pick('a', 'Artist A'))
        await endQueue(handlers, queue, null)

        expect(sessionEndData()).toMatchObject({
            endReason: 'unknown',
            listeners: 1,
        })
    })

    it('a late stop records no rejection', async () => {
        const handlers = setupHandlers()
        const track = pick('a', 'Artist A')
        const queue = makeQueue()

        await handlers.playerStart(queue, track)
        jest.advanceTimersByTime(100_000)
        await endQueue(handlers, queue, 'stop')

        expect(recordAutoplayRejectionMock).not.toHaveBeenCalled()
    })

    it('a skip that arrives as an early playerFinish is a rejection', async () => {
        const handlers = setupHandlers()
        const track = pick('a', 'Artist A')
        const queue = makeQueue()

        await handlers.playerStart(queue, track)
        jest.advanceTimersByTime(10_000)
        await handlers.playerFinish(queue, track)

        expect(recordAutoplayRejectionMock).toHaveBeenCalledWith(
            'guild-1',
            ['u1'],
            track,
            1,
        )
    })
})

describe('play queue timing', () => {
    it.each(['audioTrackAdd', 'audioTracksAdd'] as const)(
        'stops at the first matching %s and excludes stream work',
        async (event) => {
            const observe = jest
                .spyOn(playStageSeconds, 'observe')
                .mockImplementation(() => {})
            const handlers = setupHandlers()
            const queue = createQueue(QueueRepeatMode.OFF)
            const track = createTrack()
            jest.useFakeTimers()
            try {
                await timePlayAttempt(async () => {
                    noteSearchComplete(track)
                    handlers.audioTrackAdd(queue, createTrack())
                    await Promise.resolve()
                    jest.advanceTimersByTime(400)
                    handlers[event](
                        queue,
                        event === 'audioTrackAdd' ? track : partial([track]),
                    )
                    jest.advanceTimersByTime(900)
                    handlers.audioTrackAdd(queue, track)
                })
                expect(observe.mock.calls).toEqual([
                    [{ stage: 'search', outcome: 'ok' }, 0],
                    [{ stage: 'queue_connect', outcome: 'ok' }, 0.4],
                ])
            } finally {
                observe.mockRestore()
                jest.useRealTimers()
            }
        },
    )
})

describe('trackHandlers ASMR block', () => {
    const asmr = { title: 'Nail Polish Brush', author: 'ASMR Bakery' }
    const song = { title: 'Royals', author: 'Lorde' }

    it('removes an ASMR track as soon as it is added', () => {
        const handlers = setupHandlers()
        const queue = {
            ...createQueue(QueueRepeatMode.OFF),
            removeTrack: jest.fn(),
        }

        handlers.audioTrackAdd(asGuildQueue(queue), asTrack(asmr))
        handlers.audioTrackAdd(asGuildQueue(queue), asTrack(song))

        expect(queue.removeTrack).toHaveBeenCalledTimes(1)
        expect(queue.removeTrack).toHaveBeenCalledWith(asmr)
    })

    it('removes the ASMR tracks of a batch, keeping the rest', () => {
        const handlers = setupHandlers()
        const queue = {
            ...createQueue(QueueRepeatMode.OFF),
            removeTrack: jest.fn(),
        }

        handlers.audioTracksAdd(asGuildQueue(queue), partial([song, asmr]))

        expect(queue.removeTrack).toHaveBeenCalledTimes(1)
        expect(queue.removeTrack).toHaveBeenCalledWith(asmr)
    })
})

describe('trackHandlers requests ahead of autoplay', () => {
    const pick = (title: string) => ({
        title,
        author: 'Bot',
        url: `auto:${title}`,
        metadata: { isAutoplay: true },
    })
    const request = (title: string) => ({
        title,
        author: 'ROSALIA',
        url: `req:${title}`,
        metadata: {},
    })

    it('moves a batch added behind the autoplay buffer to the front', () => {
        const handlers = setupHandlers()
        const albumRest = [request('R2'), request('R3')]
        const store = [pick('A1'), pick('A2'), ...albumRest]
        const queue = {
            ...createQueue(QueueRepeatMode.OFF),
            removeTrack: jest.fn(),
            tracks: { store, toArray: () => [...store] },
        }

        handlers.audioTracksAdd(asGuildQueue(queue), partial(albumRest))

        expect(store.map((t) => t.title)).toEqual(['R2', 'R3', 'A1', 'A2'])
    })

    it('moves a single request added behind the autoplay buffer to the front', () => {
        const handlers = setupHandlers()
        const late = request('R1')
        const store = [pick('A1'), late]
        const queue = {
            ...createQueue(QueueRepeatMode.OFF),
            removeTrack: jest.fn(),
            tracks: { store, toArray: () => [...store] },
        }

        handlers.audioTrackAdd(asGuildQueue(queue), asTrack(late))

        expect(store.map((t) => t.title)).toEqual(['R1', 'A1'])
    })
})
