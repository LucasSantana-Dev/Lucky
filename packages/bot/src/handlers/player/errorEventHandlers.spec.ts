import { setupErrorHandlers, handlePlayerError } from './errorEventHandlers'
import {
    BridgeExhaustedError,
    BRIDGE_EXHAUSTED_REPORTED_MARKER,
} from './bridgeExhaustedError'
import { recoverFromStreamExtractionError } from './streamRecovery'
import {
    recordAutoplayStreamFailure,
    resetAutoplayFailureStreak,
} from './autoplayFailureStreak'

const debugLogMock = jest.fn()
const errorLogMock = jest.fn()
const warnLogMock = jest.fn()
const captureExceptionMock = jest.fn()
const notifyChannelStreamFailedMock = jest.fn()
const notifyChannelAutoplayStoppedMock = jest.fn()
const setReplenishSuppressedMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    errorLog: (...args: unknown[]) => errorLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    captureException: (...args: unknown[]) => captureExceptionMock(...args),
}))

jest.mock('../../services/musicManagement/search/providerHealth', () => ({
    providerFromTrack: jest.fn(() => 'youtube'),
    providerHealthService: {
        recordFailure: jest.fn(),
    },
}))

jest.mock('./errorClassification', () => ({
    toErrorDetails: (error: unknown) => {
        if (error instanceof Error) {
            return {
                errorMessage: error.message,
                errorName: error.name,
                errorStack: error.stack,
            }
        }
        return {
            errorMessage: String(error),
            errorName: typeof error,
        }
    },
    toErrorInstance: (error: unknown) =>
        error instanceof Error ? error : undefined,
    runSafely: (message: string, fn: () => void) => {
        try {
            fn()
        } catch (err) {
            errorLogMock({ message, error: err })
        }
    },
    logHandlerFailure: jest.fn(),
}))

jest.mock('./streamFailureNotifier', () => ({
    notifyChannelStreamFailed: (...args: unknown[]) =>
        notifyChannelStreamFailedMock(...args),
    notifyChannelAutoplayStopped: (...args: unknown[]) =>
        notifyChannelAutoplayStoppedMock(...args),
}))

jest.mock('./autoplayOutcomeTracking', () => ({
    isAutoplayTrack: (track: any, clientUserId?: string) =>
        track.metadata?.isAutoplay === true ||
        (clientUserId !== undefined && track.requestedBy?.id === clientUserId),
}))

jest.mock('../../services/musicManagement/replenishSuppressionStore', () => ({
    setReplenishSuppressed: (...args: unknown[]) =>
        setReplenishSuppressedMock(...args),
}))

const recoverFromVoiceConnectTimeoutMock = jest.fn()

jest.mock('./voiceConnectTimeout', () => ({
    isVoiceConnectTimeout: (error: unknown) =>
        error instanceof Error && error.name === 'AbortError',
    recoverFromVoiceConnectTimeout: (...args: unknown[]) =>
        recoverFromVoiceConnectTimeoutMock(...args),
}))

jest.mock('./streamRecovery', () => ({
    handleYouTubeParserError: jest.fn(),
    recoverFromStreamExtractionError: jest.fn(),
}))

jest.mock('../../services/musicManagement/youtubeErrorHandler', () => ({
    analyzeYouTubeError: () => ({
        isParserError: false,
        isCompositeVideoError: false,
        isHypePointsError: false,
        isTypeMismatchError: false,
    }),
}))

type QueueErrorHandler = (queue: any, error: Error) => void
type PlayerErrorHandler = (queue: any, error: Error, track?: any) => unknown
type DebugHandler = (queue: any, message: string) => void
type TopLevelErrorHandler = (error: Error) => void
type TopLevelDebugHandler = (message: string) => void

describe('errorEventHandlers', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('handles top-level player errors and queue errors without throwing', () => {
        const queueHandlers: Record<
            string,
            QueueErrorHandler | PlayerErrorHandler | DebugHandler
        > = {}
        const playerHandlers: Record<
            string,
            TopLevelErrorHandler | TopLevelDebugHandler
        > = {}
        const player = {
            events: {
                on: jest.fn(
                    (
                        event: string,
                        handler:
                            | QueueErrorHandler
                            | PlayerErrorHandler
                            | DebugHandler,
                    ) => {
                        queueHandlers[event] = handler
                    },
                ),
            },
            on: jest.fn(
                (
                    event: string,
                    handler: TopLevelErrorHandler | TopLevelDebugHandler,
                ) => {
                    playerHandlers[event] = handler
                },
            ),
        }

        setupErrorHandlers(player as any)

        const queue = {
            guild: { id: 'guild-1', name: 'Guild 1' },
            connection: {
                state: { status: 'disconnected' },
                rejoin: jest.fn(() => {
                    throw new Error('rejoin failed')
                }),
            },
        }

        expect(() =>
            (queueHandlers.error as QueueErrorHandler)(
                queue,
                new Error('ECONNRESET test'),
            ),
        ).not.toThrow()
        expect(() =>
            (playerHandlers.error as TopLevelErrorHandler)(
                new Error('Unhandled player error'),
            ),
        ).not.toThrow()

        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Unhandled player error:',
                data: expect.objectContaining({
                    errorMessage: 'Unhandled player error',
                }),
            }),
        )
        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('Error in queue'),
                data: expect.objectContaining({
                    guildId: 'guild-1',
                    errorMessage: 'ECONNRESET test',
                }),
            }),
        )
        expect(captureExceptionMock).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({ context: 'player-unhandled-error' }),
        )
        expect(captureExceptionMock).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({
                context: 'player-queue-error',
                guildId: 'guild-1',
            }),
        )
    })

    it('recovers connection when rejoin works on ECONNRESET', () => {
        const queueHandlers: Record<
            string,
            QueueErrorHandler | PlayerErrorHandler | DebugHandler
        > = {}
        const player = {
            events: {
                on: jest.fn(
                    (
                        event: string,
                        handler:
                            | QueueErrorHandler
                            | PlayerErrorHandler
                            | DebugHandler,
                    ) => {
                        queueHandlers[event] = handler
                    },
                ),
            },
            on: jest.fn(),
        }

        setupErrorHandlers(player as any)

        const queue = {
            guild: { id: 'guild-raw', name: 'Guild Raw' },
            connection: {
                state: { status: 'disconnected' },
                rejoin: jest.fn(),
            },
        }

        ;(queueHandlers.error as QueueErrorHandler)(
            queue as any,
            'ECONNRESET' as any,
        )

        expect(queue.connection.rejoin).toHaveBeenCalled()
        expect(debugLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Attempting to recover from connection error',
            }),
        )
    })

    it('wraps a non-Error top-level player payload before capturing it', () => {
        const playerHandlers: Record<
            string,
            TopLevelErrorHandler | TopLevelDebugHandler
        > = {}
        const player = {
            events: {
                on: jest.fn(),
            },
            on: jest.fn(
                (
                    event: string,
                    handler: TopLevelErrorHandler | TopLevelDebugHandler,
                ) => {
                    playerHandlers[event] = handler
                },
            ),
        }

        setupErrorHandlers(player as any)

        ;(playerHandlers.error as TopLevelErrorHandler)('raw failure' as any)

        expect(captureExceptionMock).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({ context: 'player-unhandled-error' }),
        )
    })

    it('emits setup event handlers for queue error, playerError, and debug', () => {
        const eventsOnMock = jest.fn()
        const player = {
            events: {
                on: eventsOnMock,
            },
            on: jest.fn(),
        }

        setupErrorHandlers(player as any)

        expect(eventsOnMock).toHaveBeenCalledWith('error', expect.any(Function))
        expect(eventsOnMock).toHaveBeenCalledWith(
            'playerError',
            expect.any(Function),
        )
        expect(eventsOnMock).toHaveBeenCalledWith('debug', expect.any(Function))
    })

    it('emits setup top-level handlers when player.on is a function', () => {
        const playerOnMock = jest.fn()
        const player = {
            events: {
                on: jest.fn(),
            },
            on: playerOnMock,
        }

        setupErrorHandlers(player as any)

        expect(playerOnMock).toHaveBeenCalledWith('error', expect.any(Function))
        expect(playerOnMock).toHaveBeenCalledWith('debug', expect.any(Function))
    })

    it('does not emit top-level handlers when player.on is not a function', () => {
        const playerOnMock = jest.fn()
        const player = {
            events: {
                on: jest.fn(),
            },
            on: undefined,
        }

        setupErrorHandlers(player as any)

        expect(playerOnMock).not.toHaveBeenCalled()
    })

    it('handles top-level debug messages without throwing', () => {
        const playerHandlers: Record<
            string,
            TopLevelErrorHandler | TopLevelDebugHandler
        > = {}
        const player = {
            events: {
                on: jest.fn(),
            },
            on: jest.fn(
                (
                    event: string,
                    handler: TopLevelErrorHandler | TopLevelDebugHandler,
                ) => {
                    playerHandlers[event] = handler
                },
            ),
        }

        setupErrorHandlers(player as any)

        expect(() => {
            ;(playerHandlers.debug as TopLevelDebugHandler)('debug message')
        }).not.toThrow()

        expect(debugLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('Player runtime debug'),
            }),
        )
    })

    it('handles queue debug messages without throwing', () => {
        const queueHandlers: Record<
            string,
            QueueErrorHandler | PlayerErrorHandler | DebugHandler
        > = {}
        const player = {
            events: {
                on: jest.fn(
                    (
                        event: string,
                        handler:
                            | QueueErrorHandler
                            | PlayerErrorHandler
                            | DebugHandler,
                    ) => {
                        queueHandlers[event] = handler
                    },
                ),
            },
            on: jest.fn(),
        }

        setupErrorHandlers(player as any)

        const queue = { guild: { name: 'Guild 1' } }

        expect(() => {
            ;(queueHandlers.debug as DebugHandler)(
                queue as any,
                'queue debug message',
            )
        }).not.toThrow()

        expect(debugLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('Player debug'),
            }),
        )
    })

    it('logs and captures on a stream extraction error', async () => {
        const queueHandlers: Record<
            string,
            QueueErrorHandler | PlayerErrorHandler | DebugHandler
        > = {}
        const player = {
            events: {
                on: jest.fn(
                    (
                        event: string,
                        handler:
                            | QueueErrorHandler
                            | PlayerErrorHandler
                            | DebugHandler,
                    ) => {
                        queueHandlers[event] = handler
                    },
                ),
            },
            on: jest.fn(),
        }

        setupErrorHandlers(player as any)

        const queue = {
            guild: { id: 'guild-1', name: 'Guild 1' },
            currentTrack: {
                url: 'https://youtube.com/watch?v=123',
                title: 'Test Track',
            },
            node: { skip: jest.fn() },
        }

        await handlePlayerError(
            queue as any,
            new Error('Could not extract stream'),
        )

        expect(captureExceptionMock).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({
                context: 'player-error',
                guildId: 'guild-1',
            }),
            undefined,
        )

        expect(debugLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('stream extraction error'),
            }),
        )
    })

    it('fingerprints classified yt-dlp failures and skips the duplicate errorLog capture', async () => {
        const queue = {
            guild: { id: 'guild-1', name: 'Guild 1' },
            currentTrack: {
                url: 'https://youtube.com/watch?v=123',
                title: 'Test Track',
            },
            node: { skip: jest.fn() },
        }
        errorLogMock.mockClear()
        warnLogMock.mockClear()

        await handlePlayerError(
            queue as any,
            new Error('ERROR: HTTP Error 403: Forbidden'),
        )

        expect(captureExceptionMock).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({ context: 'player-error' }),
            ['player-error', 'youtube', 'forbidden'],
        )
        expect(errorLogMock).not.toHaveBeenCalled()
        expect(warnLogMock).toHaveBeenCalled()
    })

    describe('Bridge exhausted dedupe', () => {
        const makeQueue = () => ({
            guild: { id: 'guild-1', name: 'Guild 1' },
            currentTrack: { url: 'https://youtube.com/watch?v=1', title: 'T' },
            node: { skip: jest.fn() },
        })
        // discord-player wraps the bridge error: only its stack text survives.
        const wrapLikeDiscordPlayer = (inner: Error) =>
            new Error(
                `Could not extract stream for this track\n\n${inner.stack || inner}`,
            )

        beforeEach(() => {
            captureExceptionMock.mockClear()
            errorLogMock.mockClear()
            warnLogMock.mockClear()
        })

        // errorLog forwards to Sentry as well, so it must not run either:
        // that is how LUCKY-47 kept a duplicate event per exhausted play.
        it('skips the exception for a reported exhausted error, logging at warn level', async () => {
            await handlePlayerError(
                makeQueue() as any,
                new BridgeExhaustedError(
                    'Bridge exhausted: no stream for "T"',
                    true,
                ),
            )
            expect(captureExceptionMock).not.toHaveBeenCalled()
            expect(errorLogMock).not.toHaveBeenCalled()
            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('Player error in queue'),
                }),
            )
        })

        it('skips the exception when discord-player wrapped the reported error', async () => {
            const inner = new BridgeExhaustedError(
                'Bridge exhausted: no stream for "T"',
                true,
            )
            await handlePlayerError(
                makeQueue() as any,
                wrapLikeDiscordPlayer(inner),
            )
            expect(captureExceptionMock).not.toHaveBeenCalled()
            expect(errorLogMock).not.toHaveBeenCalled()
        })

        it('skips the exception when the reported error is only in the cause chain', async () => {
            const wrapper = new Error(
                'Could not extract stream for this track',
                {
                    cause: new BridgeExhaustedError(
                        'Bridge exhausted: no stream for "T"',
                        true,
                    ),
                },
            )
            await handlePlayerError(makeQueue() as any, wrapper)
            expect(captureExceptionMock).not.toHaveBeenCalled()
        })

        it('is not fooled by a track title that imitates a fixed marker', async () => {
            await handlePlayerError(
                makeQueue() as any,
                new BridgeExhaustedError(
                    'Bridge exhausted: no stream for "x [sentry-reported]"',
                    false,
                ),
            )
            expect(captureExceptionMock).toHaveBeenCalledTimes(1)
            expect(BRIDGE_EXHAUSTED_REPORTED_MARKER).not.toBe(
                '[sentry-reported]',
            )
        })

        it.each([
            ['empty title', 'Bridge exhausted: no stream for empty title'],
            ['circuit open', 'Bridge exhausted: no stream for "T"'],
        ])(
            'still captures an unreported exhausted error (%s)',
            async (_n, msg) => {
                await handlePlayerError(
                    makeQueue() as any,
                    new BridgeExhaustedError(msg, false),
                )
                await handlePlayerError(
                    makeQueue() as any,
                    wrapLikeDiscordPlayer(new Error(msg)),
                )
                expect(captureExceptionMock).toHaveBeenCalledTimes(2)
                expect(errorLogMock).toHaveBeenCalledTimes(2)
            },
        )

        it('still captures other player errors', async () => {
            await handlePlayerError(makeQueue() as any, new Error('boom'))
            expect(captureExceptionMock).toHaveBeenCalledTimes(1)
        })
    })

    describe('autoplay stream failure streak (2026-10-20)', () => {
        const wrapLikeDiscordPlayer = (inner: Error) =>
            new Error(
                `Could not extract stream for this track\n\n${inner.stack || inner}`,
            )
        const exhausted = () =>
            wrapLikeDiscordPlayer(
                new BridgeExhaustedError(
                    'Bridge exhausted: no stream for "Pick"',
                    true,
                ),
            )
        // After a stream failure queue.currentTrack still holds the last
        // track that played, not the one that failed.
        const lastPlayed = {
            url: 'https://youtube.com/watch?v=played',
            title: "Hit 'Em Up Style (Oops!)",
        }
        const makeQueue = () => ({
            guild: { id: 'guild-1', name: 'Guild 1' },
            currentTrack: lastPlayed,
            player: { client: { user: { id: 'bot-id' } } },
            node: { skip: jest.fn() },
            tracks: { clear: jest.fn() },
        })
        const autoplayPick = (n: number) => ({
            url: `https://soundcloud.com/x/pick-${n}`,
            title: `Pick ${n}`,
            requestedBy: { id: 'bot-id' },
            metadata: { isAutoplay: true },
        })

        beforeEach(() => {
            resetAutoplayFailureStreak('guild-1')
        })

        it('lets discord-player move on below the limit: no recovery, skip or message', async () => {
            const queue = makeQueue()
            await handlePlayerError(
                queue as any,
                exhausted(),
                autoplayPick(1) as any,
            )
            await handlePlayerError(
                queue as any,
                exhausted(),
                autoplayPick(2) as any,
            )

            expect(recoverFromStreamExtractionError).not.toHaveBeenCalled()
            expect(queue.node.skip).not.toHaveBeenCalled()
            expect(notifyChannelStreamFailedMock).not.toHaveBeenCalled()
            expect(notifyChannelAutoplayStoppedMock).not.toHaveBeenCalled()
            expect(queue.tracks.clear).not.toHaveBeenCalled()
        })

        it('stops autoplay with one message on the third failure in a row', async () => {
            const queue = makeQueue()
            for (const n of [1, 2, 3]) {
                await handlePlayerError(
                    queue as any,
                    exhausted(),
                    autoplayPick(n) as any,
                )
            }

            expect(queue.tracks.clear).toHaveBeenCalledTimes(1)
            expect(setReplenishSuppressedMock).toHaveBeenCalledWith(
                'guild-1',
                60 * 60 * 1_000,
            )
            expect(notifyChannelAutoplayStoppedMock).toHaveBeenCalledTimes(1)
            expect(notifyChannelAutoplayStoppedMock).toHaveBeenCalledWith(
                queue,
                3,
            )
            expect(notifyChannelStreamFailedMock).not.toHaveBeenCalled()
            // The bridge already reported each exhausted play once.
            expect(captureExceptionMock).not.toHaveBeenCalled()
        })

        it('counts from zero again after a reset (playerStart)', () => {
            recordAutoplayStreamFailure('guild-1')
            recordAutoplayStreamFailure('guild-1')
            resetAutoplayFailureStreak('guild-1')
            expect(recordAutoplayStreamFailure('guild-1')).toBe(1)
        })

        it('recovers a user track by the failed track, not the stale currentTrack', async () => {
            const queue = makeQueue()
            const userTrack = {
                url: 'https://soundcloud.com/x/user-pick',
                title: 'User Pick',
                requestedBy: { id: 'user-1' },
            }
            await handlePlayerError(queue as any, exhausted(), userTrack as any)

            expect(recoverFromStreamExtractionError).toHaveBeenCalledWith(
                queue,
                userTrack,
            )
            expect(notifyChannelAutoplayStoppedMock).not.toHaveBeenCalled()
        })

        it('tells the channel but does not skip when recovery throws', async () => {
            const queue = makeQueue()
            const userTrack = {
                url: 'https://soundcloud.com/x/user-pick',
                title: 'User Pick',
                requestedBy: { id: 'user-1' },
            }
            jest.mocked(recoverFromStreamExtractionError).mockRejectedValueOnce(
                new Error('search failed'),
            )

            await handlePlayerError(queue as any, exhausted(), userTrack as any)

            expect(notifyChannelStreamFailedMock).toHaveBeenCalledWith(
                queue,
                'User Pick',
            )
            // discord-player already started the next track.
            expect(queue.node.skip).not.toHaveBeenCalled()
        })

        it('passes the track from the playerError event to the handler', async () => {
            const handlers: Record<string, PlayerErrorHandler> = {}
            setupErrorHandlers({
                events: {
                    on: (event: string, handler: PlayerErrorHandler) => {
                        handlers[event] = handler
                    },
                },
            } as any)
            const queue = makeQueue()
            const userTrack = {
                url: 'https://soundcloud.com/x/event-track',
                title: 'Event Track',
                requestedBy: { id: 'user-1' },
            }

            handlers.playerError(queue, exhausted(), userTrack)
            await new Promise((resolve) => setImmediate(resolve))

            expect(recoverFromStreamExtractionError).toHaveBeenCalledWith(
                queue,
                userTrack,
            )
        })
    })

    describe('queue error: nothing left to play (#3081)', () => {
        function setupQueueErrorHandler(): QueueErrorHandler {
            const handlers: Record<string, unknown> = {}
            setupErrorHandlers({
                events: {
                    on: (event: string, handler: Function) => {
                        handlers[event] = handler
                    },
                },
            } as any)
            return handlers.error as QueueErrorHandler
        }

        function nothingToPlayError(): Error {
            const error = new Error(
                'Play request received but track was not provided',
            )
            error.name = 'NoResultError'
            return error
        }

        function makeQueue(overrides: Record<string, unknown> = {}) {
            return {
                guild: { id: 'guild-1', name: 'Guild 1' },
                currentTrack: null,
                tracks: { size: 0 },
                emit: jest.fn(),
                ...overrides,
            }
        }

        it('ends the queue through emptyQueue instead of reporting an error when a failed stream left nothing to play', () => {
            const onError = setupQueueErrorHandler()
            const queue = makeQueue()

            onError(queue, nothingToPlayError())

            expect(queue.emit).toHaveBeenCalledWith('emptyQueue', queue)
            expect(captureExceptionMock).not.toHaveBeenCalled()
            expect(errorLogMock).not.toHaveBeenCalled()
            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ guildId: 'guild-1' }),
                }),
            )
        })

        it('does not end the queue when a track is still current or queued', () => {
            const onError = setupQueueErrorHandler()
            const playing = makeQueue({ currentTrack: { title: 'song' } })
            const queued = makeQueue({ tracks: { size: 2 } })

            onError(playing, nothingToPlayError())
            onError(queued, nothingToPlayError())

            expect(playing.emit).not.toHaveBeenCalled()
            expect(queued.emit).not.toHaveBeenCalled()
            expect(captureExceptionMock).not.toHaveBeenCalled()
        })

        it('still reports other NoResultErrors to Sentry', () => {
            const onError = setupQueueErrorHandler()
            const queue = makeQueue()
            const error = new Error('Could not extract stream for this track')
            error.name = 'NoResultError'

            onError(queue, error)

            expect(queue.emit).not.toHaveBeenCalled()
            expect(captureExceptionMock).toHaveBeenCalled()
        })

        it('keeps a recovered voice connect timeout out of Sentry', () => {
            const onError = setupQueueErrorHandler()
            const queue = makeQueue()
            recoverFromVoiceConnectTimeoutMock.mockReturnValueOnce(true)
            const error = new Error('The operation was aborted')
            error.name = 'AbortError'

            onError(queue, error)

            expect(recoverFromVoiceConnectTimeoutMock).toHaveBeenCalledWith(
                queue,
            )
            expect(warnLogMock).toHaveBeenCalledTimes(1)
            expect(captureExceptionMock).not.toHaveBeenCalled()
            expect(errorLogMock).not.toHaveBeenCalled()
        })

        it('still reports a voice connect timeout the recovery did not take', () => {
            const onError = setupQueueErrorHandler()
            const queue = makeQueue()
            recoverFromVoiceConnectTimeoutMock.mockReturnValueOnce(false)
            const error = new Error('The operation was aborted')
            error.name = 'AbortError'

            onError(queue, error)

            expect(recoverFromVoiceConnectTimeoutMock).toHaveBeenCalledWith(
                queue,
            )
            expect(errorLogMock).toHaveBeenCalledTimes(1)
            expect(captureExceptionMock).toHaveBeenCalledTimes(1)
        })

        it('ends an unrecovered voice connect timeout after reporting it', () => {
            const onError = setupQueueErrorHandler()
            const rejoin = jest.fn()
            const queue = makeQueue({
                connection: { state: { status: 'idle' }, rejoin },
            })
            recoverFromVoiceConnectTimeoutMock.mockReturnValueOnce(false)
            const error = new Error('aborted after ECONNRESET')
            error.name = 'AbortError'

            onError(queue, error)

            expect(captureExceptionMock).toHaveBeenCalledTimes(1)
            expect(debugLogMock).not.toHaveBeenCalled()
            expect(rejoin).not.toHaveBeenCalled()
        })

        it('reports a non-abort queue error to the log and Sentry', () => {
            const onError = setupQueueErrorHandler()
            const error = new Error('ECONNRESET')

            onError(makeQueue(), error)

            expect(errorLogMock).toHaveBeenCalledTimes(1)
            expect(captureExceptionMock).toHaveBeenCalledTimes(1)
            expect(recoverFromVoiceConnectTimeoutMock).not.toHaveBeenCalled()
        })

        it('does not run the voice connect recovery for other errors', () => {
            const onError = setupQueueErrorHandler()

            onError(makeQueue(), new Error('ECONNRESET'))

            expect(recoverFromVoiceConnectTimeoutMock).not.toHaveBeenCalled()
        })
    })
})
