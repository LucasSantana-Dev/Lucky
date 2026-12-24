import { partial } from '../../../tests/utils/partial.js'
import type { GuildQueue } from 'discord-player'

const debugLogMock = jest.fn()
const infoLogMock = jest.fn()
const errorLogMock = jest.fn()
const warnLogMock = jest.fn()
const restoreSnapshotMock = jest.fn()
const saveSnapshotMock = jest.fn()
const deleteSnapshotMock = jest.fn()
const watchdogArmMock = jest.fn()
const watchdogCheckRecoverMock = jest.fn()
const watchdogClearMock = jest.fn()
const watchdogMarkIntentionalStopMock = jest.fn()
const watchdogClearIntentionalStopMock = jest.fn()
const watchdogIsIntentionalStopMock = jest.fn(() => false)
const watchdogRegisterRecoveryControllerMock = jest.fn()
const replenishQueueMock = jest.fn()
const waitForReplenishMock = jest.fn(() => Promise.resolve(true))

jest.mock('@lucky/shared/utils', () => ({
    // The real log context store: voice handlers run in their guild's context.
    ...jest.requireActual<object>('@lucky/shared/utils/general/log/context'),
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    infoLog: (...args: unknown[]) => infoLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
}))

jest.mock('../../services/musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        restoreSnapshot: (...args: unknown[]) => restoreSnapshotMock(...args),
        saveSnapshot: (...args: unknown[]) => saveSnapshotMock(...args),
        deleteSnapshot: (...args: unknown[]) => deleteSnapshotMock(...args),
    },
}))

jest.mock('../../services/musicManagement/watchdog', () => ({
    musicWatchdogService: {
        arm: (...args: unknown[]) => watchdogArmMock(...args),
        checkAndRecover: (...args: unknown[]) =>
            watchdogCheckRecoverMock(...args),
        clear: (...args: unknown[]) => watchdogClearMock(...args),
        isIntentionalStop: watchdogIsIntentionalStopMock,
        markIntentionalStop: watchdogMarkIntentionalStopMock,
        clearIntentionalStop: (...args: unknown[]) =>
            watchdogClearIntentionalStopMock(...args),
        registerRecoveryController: (...args: unknown[]) =>
            watchdogRegisterRecoveryControllerMock(...args),
    },
}))

const offerSessionResumeMock = jest.fn()
jest.mock('./sessionResume', () => ({
    offerSessionResume: (...args: unknown[]) => offerSessionResumeMock(...args),
}))

const postLeaveNoticeMock = jest.fn()
const isEndLeaveMock = jest.fn((..._a: unknown[]) => false)
const isEmptyLeaveMock = jest.fn((..._a: unknown[]) => false)
const disarmEndLeaveNoticeMock = jest.fn()
jest.mock('../../services/musicManagement/leaveNotice', () => ({
    isEmptyLeave: (...args: unknown[]) => isEmptyLeaveMock(...args),
    disarmEndLeaveNotice: (...args: unknown[]) =>
        disarmEndLeaveNoticeMock(...args),
    isEndLeave: (...args: unknown[]) => isEndLeaveMock(...args),
    postLeaveNotice: (...args: unknown[]) => postLeaveNoticeMock(...args),
}))

const clearCollabStateMock = jest.fn()
jest.mock('../../services/musicRecommendation/collaborativePlaylist', () => ({
    collaborativePlaylistService: {
        clearGuildState: (...a: unknown[]) => clearCollabStateMock(...a),
    },
}))

jest.mock('../../services/musicManagement/queueOperations', () => ({
    replenishQueue: (...args: unknown[]) => replenishQueueMock(...args),
    waitForReplenish: (...args: Parameters<typeof waitForReplenishMock>) =>
        waitForReplenishMock(...args),
}))

const ensureStageSpeakerMock = jest.fn<Promise<string>, []>()

jest.mock('../../services/musicManagement/stageSpeaker', () => ({
    ensureStageSpeaker: (...args: unknown[]) => ensureStageSpeakerMock(),
}))

const sessionRestoreIncMock = jest.fn()
jest.mock('../../utils/monitoring/prometheus', () => ({
    sessionRestoreTotal: {
        inc: (...args: unknown[]) => sessionRestoreIncMock(...args),
    },
}))

jest.mock('../../utils/general/embeds', () => ({
    createErrorEmbed: (title: string, body: string) => ({
        kind: 'error',
        title,
        body,
    }),
    createWarningEmbed: (title: string, body: string) => ({
        kind: 'warning',
        title,
        body,
    }),
}))

const translatorForInteractionMock = jest.fn()
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: (...args: unknown[]) =>
        translatorForInteractionMock(...args),
}))

import { translatorFor } from '../../i18n'
import { setReplenishSuppressed } from '../../services/musicManagement/replenishSuppressionStore'
import {
    EMPTY_QUEUE_REFILL_RETRY_MS,
    setupLifecycleHandlers,
    setupStageSpeaker,
    setupVoiceKickDetection,
    __resetStagePausedForTests,
    RECEIVE_LEAVE_GRACE_MS,
} from './lifecycleHandlers'
import {
    asClient,
    asParam,
} from '../../../tests/utils/handlers/handlerFixtures'
import {
    markGuildHandedOut,
    markGuildReceived,
    resetGuildHandoverStateForTests,
    setGuildReceiving,
} from '../../services/handover/guildHandoverState'
import { setStandby } from '../../services/handover/handoverState'

type LifecyclePlayer = Parameters<typeof setupLifecycleHandlers>[0]

type PlayerEventHandler = (queue: GuildQueue, message?: string) => Promise<void>

describe('setupLifecycleHandlers', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        restoreSnapshotMock.mockResolvedValue({ restoredCount: 0 })
        saveSnapshotMock.mockResolvedValue(null)
        watchdogCheckRecoverMock.mockResolvedValue('none')
        watchdogIsIntentionalStopMock.mockReturnValue(false)
        // Mirrors the real MusicWatchdogService.registerRecoveryController():
        // a fresh AbortController per call plus a release spy the caller
        // must invoke once its restore settles.
        watchdogRegisterRecoveryControllerMock.mockImplementation(() => ({
            controller: new AbortController(),
            release: jest.fn(),
        }))
    })

    it('restores snapshot and arms watchdog on connection', async () => {
        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-1', name: 'Guild 1' },
            metadata: { requestedBy: { id: 'user-1' } },
            connection: {
                state: { status: 'ready' },
                joinConfig: {},
            },
        } as unknown as GuildQueue

        await handlers.connection(queue)

        expect(restoreSnapshotMock).toHaveBeenCalledWith(
            queue,
            expect.objectContaining({ id: 'user-1' }),
            expect.objectContaining({ signal: expect.anything() }),
        )
        expect(watchdogArmMock).toHaveBeenCalledWith(queue)
    })

    it('registers the restore controller with the watchdog instead of a private one, so a stop can abort it too (#2335 follow-up)', async () => {
        // Regression: this restore used to create its own private
        // AbortController that the watchdog's markIntentionalStop() never
        // saw. A stop landing during THIS restore (started here, off the
        // player's `connection` event, not off recoverOrphanSession) would
        // never be observed. Registering through the watchdog's shared
        // registry closes that gap.
        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-shared', name: 'Guild Shared' },
            metadata: { requestedBy: { id: 'user-1' } },
            connection: { state: { status: 'ready' }, joinConfig: {} },
        } as unknown as GuildQueue

        await handlers.connection(queue)

        expect(watchdogRegisterRecoveryControllerMock).toHaveBeenCalledWith(
            'guild-shared',
        )
        const { controller, release } = watchdogRegisterRecoveryControllerMock
            .mock.results[0].value as ReturnType<
            typeof watchdogRegisterRecoveryControllerMock
        >
        expect(restoreSnapshotMock).toHaveBeenCalledWith(
            queue,
            expect.objectContaining({ id: 'user-1' }),
            expect.objectContaining({ signal: controller.signal }),
        )
        // The registered controller must be released once the restore
        // settles, or it leaks in the watchdog's registry for this guild.
        expect(release).toHaveBeenCalled()
    })

    it('clears a stale intentional-stop flag once the new session arms (#2246)', async () => {
        watchdogIsIntentionalStopMock.mockReturnValue(true)

        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-1', name: 'Guild 1' },
            metadata: { requestedBy: { id: 'user-1' } },
            connection: { state: { status: 'ready' }, joinConfig: {} },
        } as unknown as GuildQueue

        await handlers.connection(queue)

        expect(watchdogClearIntentionalStopMock).toHaveBeenCalledWith('guild-1')
    })

    it('aborts the restore and continues with an empty queue when it exceeds the deadline', async () => {
        jest.useFakeTimers()
        let capturedSignal: AbortSignal | undefined
        // Restore never resolves, so the 2s deadline wins the race.
        restoreSnapshotMock.mockImplementation(
            (_q: unknown, _rb: unknown, opts: unknown) => {
                capturedSignal = (opts as { signal?: AbortSignal })?.signal
                return new Promise<never>(() => {})
            },
        )

        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }
        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-1', name: 'Guild 1' },
            metadata: { requestedBy: { id: 'user-1' } },
            connection: { state: { status: 'ready' }, joinConfig: {} },
        } as unknown as GuildQueue

        const pending = handlers.connection(queue)
        await jest.advanceTimersByTimeAsync(2000)
        await pending

        // A deadline is not a failure: the restore may still complete (#3076).
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message:
                    'Snapshot restore still running past the deadline, not waiting for it',
            }),
        )
        expect(infoLogMock).not.toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Snapshot restore failed, continuing with empty queue',
            }),
        )
        // The hung restore was cancelled so it can't enqueue tracks afterward.
        expect(capturedSignal?.aborted).toBe(true)
        // Service stays armed despite the failed restore.
        expect(watchdogArmMock).toHaveBeenCalledWith(queue)
        jest.useRealTimers()
    })

    it('logs the real outcome when a restore completes after the deadline (#3076)', async () => {
        jest.useFakeTimers()
        let finish: (v: unknown) => void = () => {}
        restoreSnapshotMock.mockImplementation(
            () =>
                new Promise((resolve) => {
                    finish = resolve
                }),
        )
        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }
        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))
        const queue = {
            guild: { id: 'guild-1', name: 'Guild 1' },
            metadata: { requestedBy: { id: 'user-1' } },
            connection: { state: { status: 'ready' }, joinConfig: {} },
        } as unknown as GuildQueue

        const pending = handlers.connection(queue)
        await jest.advanceTimersByTimeAsync(2000)
        await pending
        finish({ restoredCount: 9, sessionSnapshotId: 's' })
        await jest.advanceTimersByTimeAsync(0)

        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Snapshot restore finished after the deadline',
                data: { guildId: 'guild-1', restoredCount: 9, aborted: true },
            }),
        )
        expect(sessionRestoreIncMock).toHaveBeenCalledTimes(1)
        expect(sessionRestoreIncMock).toHaveBeenCalledWith({
            outcome: 'late_restored',
        })
        jest.useRealTimers()
    })

    it('logs a restore that rejects after the deadline with its error (#3076)', async () => {
        jest.useFakeTimers()
        let fail: (e: Error) => void = () => {}
        restoreSnapshotMock.mockImplementation(
            () =>
                new Promise((_, reject) => {
                    fail = reject
                }),
        )
        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }
        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))
        const queue = {
            guild: { id: 'guild-1', name: 'Guild 1' },
            metadata: { requestedBy: { id: 'user-1' } },
            connection: { state: { status: 'ready' }, joinConfig: {} },
        } as unknown as GuildQueue

        const pending = handlers.connection(queue)
        await jest.advanceTimersByTimeAsync(2000)
        await pending
        fail(new Error('stream bridge died'))
        await jest.advanceTimersByTimeAsync(0)

        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Snapshot restore failed after the deadline',
                data: { guildId: 'guild-1', error: 'stream bridge died' },
            }),
        )
        expect(sessionRestoreIncMock).toHaveBeenCalledWith({
            outcome: 'late_failed',
        })
        jest.useRealTimers()
    })

    it('still logs a restore that rejects before the deadline as failed', async () => {
        restoreSnapshotMock.mockRejectedValueOnce(new Error('db down'))
        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }
        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))
        const queue = {
            guild: { id: 'guild-1', name: 'Guild 1' },
            metadata: { requestedBy: { id: 'user-1' } },
            connection: { state: { status: 'ready' }, joinConfig: {} },
        } as unknown as GuildQueue

        await handlers.connection(queue)

        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Snapshot restore failed, continuing with empty queue',
            }),
        )
        expect(sessionRestoreIncMock).toHaveBeenCalledWith({
            outcome: 'failed',
        })
    })

    it.each([
        [3, 'restored'],
        [0, 'empty'],
    ])(
        'counts a restore of %i tracks inside the deadline as %s (#3151)',
        async (restoredCount, outcome) => {
            restoreSnapshotMock.mockResolvedValueOnce({ restoredCount })
            const handlers: Record<string, PlayerEventHandler> = {}
            const player = {
                events: {
                    on: jest.fn(
                        (event: string, handler: PlayerEventHandler) => {
                            handlers[event] = handler
                        },
                    ),
                },
            }
            setupLifecycleHandlers(asParam<LifecyclePlayer>(player))
            const queue = {
                guild: { id: 'guild-1', name: 'Guild 1' },
                metadata: { requestedBy: { id: 'user-1' } },
                connection: { state: { status: 'ready' }, joinConfig: {} },
            } as unknown as GuildQueue

            await handlers.connection(queue)

            expect(sessionRestoreIncMock).toHaveBeenCalledTimes(1)
            expect(sessionRestoreIncMock).toHaveBeenCalledWith({ outcome })
        },
    )

    it('does NOT restore snapshot on connection when intentional stop is set (#1948)', async () => {
        watchdogIsIntentionalStopMock.mockReturnValue(true)

        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-kicked', name: 'Guild Kicked' },
            metadata: { requestedBy: { id: 'user-1' } },
            connection: { state: { status: 'ready' }, joinConfig: {} },
        } as unknown as GuildQueue

        await handlers.connection(queue)

        expect(restoreSnapshotMock).not.toHaveBeenCalled()
        // Watchdog still arms — this guard only skips the stale-session restore.
        expect(watchdogArmMock).toHaveBeenCalledWith(queue)
    })

    it('saves snapshot and triggers recovery on disconnect', async () => {
        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-2', name: 'Guild 2' },
        } as unknown as GuildQueue

        await handlers.disconnect(queue)

        expect(saveSnapshotMock).toHaveBeenCalledWith(queue)
        expect(watchdogCheckRecoverMock).toHaveBeenCalledWith(queue)
    })

    it('does NOT call checkAndRecover when connectionDestroyed', async () => {
        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-3', name: 'Guild 3' },
        } as unknown as GuildQueue

        await handlers.connectionDestroyed(queue)

        expect(saveSnapshotMock).toHaveBeenCalled()
        expect(watchdogCheckRecoverMock).not.toHaveBeenCalled()
    })

    it('does NOT save snapshot or call checkAndRecover when disconnect is intentional stop (#2241)', async () => {
        watchdogIsIntentionalStopMock.mockReturnValue(true)

        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-4', name: 'Guild 4' },
        } as unknown as GuildQueue

        await handlers.disconnect(queue)

        // Regression: an intentional /stop already deleted the snapshot.
        // Re-saving it here resurrected it, which the orphan-session monitor
        // later restored as if it were an accidental disconnect.
        expect(saveSnapshotMock).not.toHaveBeenCalled()
        expect(watchdogCheckRecoverMock).not.toHaveBeenCalled()
    })

    it('does NOT save snapshot on connectionDestroyed when it is an intentional stop (#2241)', async () => {
        watchdogIsIntentionalStopMock.mockReturnValue(true)

        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-3b', name: 'Guild 3b' },
        } as unknown as GuildQueue

        await handlers.connectionDestroyed(queue)

        expect(saveSnapshotMock).not.toHaveBeenCalled()
    })

    it('does NOT save snapshot on emptyChannel when it is an intentional stop (#2241)', async () => {
        watchdogIsIntentionalStopMock.mockReturnValue(true)

        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-empty', name: 'Guild Empty' },
        } as unknown as GuildQueue

        await handlers.emptyChannel(queue)

        expect(saveSnapshotMock).not.toHaveBeenCalled()
        expect(offerSessionResumeMock).not.toHaveBeenCalled()
        expect(watchdogClearMock).toHaveBeenCalledWith('guild-empty')
    })

    describe('leave notice', () => {
        const setup = () => {
            const handlers: Record<string, PlayerEventHandler> = {}
            const player = {
                events: {
                    on: jest.fn(
                        (event: string, handler: PlayerEventHandler) => {
                            handlers[event] = handler
                        },
                    ),
                },
            }
            setupLifecycleHandlers(asParam<LifecyclePlayer>(player))
            return handlers
        }
        const queueWith = (overrides: Record<string, unknown>) =>
            ({
                guild: { id: 'guild-leave', name: 'Guild Leave' },
                ...overrides,
            }) as unknown as GuildQueue

        it('explains the leave when leaveOnEmpty deleted the queue', async () => {
            isEmptyLeaveMock.mockReturnValueOnce(true)
            const handlers = setup()
            const queue = queueWith({})

            await handlers.emptyChannel(queue)

            expect(postLeaveNoticeMock).toHaveBeenCalledWith(queue, 'empty')
        })

        it('stays quiet on an empty channel in 24/7 mode (no leave)', async () => {
            isEmptyLeaveMock.mockReturnValueOnce(false)
            const handlers = setup()
            const queue = queueWith({})

            await handlers.emptyChannel(queue)

            expect(isEmptyLeaveMock).toHaveBeenCalledWith(queue)

            expect(postLeaveNoticeMock).not.toHaveBeenCalled()
        })

        it('explains the leaveOnEnd teardown', async () => {
            isEndLeaveMock.mockReturnValueOnce(true)
            const handlers = setup()
            const queue = queueWith({})

            await handlers.connectionDestroyed(queue)

            expect(postLeaveNoticeMock).toHaveBeenCalledWith(queue, 'end')
        })

        it('stays quiet on any other teardown (/stop, kick, idle)', async () => {
            isEndLeaveMock.mockReturnValueOnce(false)
            const handlers = setup()

            await handlers.connectionDestroyed(queueWith({}))

            expect(postLeaveNoticeMock).not.toHaveBeenCalled()
        })
    })

    describe('emptyChannel resume offer', () => {
        const setup = () => {
            const handlers: Record<string, PlayerEventHandler> = {}
            const player = {
                events: {
                    on: jest.fn(
                        (event: string, handler: PlayerEventHandler) => {
                            handlers[event] = handler
                        },
                    ),
                },
            }
            setupLifecycleHandlers(asParam<LifecyclePlayer>(player))
            const queue = {
                guild: { id: 'guild-offer', name: 'Guild Offer' },
            } as unknown as GuildQueue
            return { handlers, queue }
        }

        it('offers the resume button after saving a non-empty snapshot', async () => {
            watchdogIsIntentionalStopMock.mockReturnValue(false)
            isEmptyLeaveMock.mockReturnValueOnce(true)
            saveSnapshotMock.mockResolvedValueOnce({ guildId: 'guild-offer' })
            const { handlers, queue } = setup()

            await handlers.emptyChannel(queue)

            expect(offerSessionResumeMock).toHaveBeenCalledWith(queue)
        })

        it('keeps the panel controls when the bot stays in the call (24/7)', async () => {
            watchdogIsIntentionalStopMock.mockReturnValue(false)
            isEmptyLeaveMock.mockReturnValueOnce(false)
            saveSnapshotMock.mockResolvedValueOnce({ guildId: 'guild-offer' })
            const { handlers, queue } = setup()

            await handlers.emptyChannel(queue)

            expect(saveSnapshotMock).toHaveBeenCalledWith(queue)
            expect(offerSessionResumeMock).not.toHaveBeenCalled()
        })

        it('does not offer it when there was nothing to save', async () => {
            watchdogIsIntentionalStopMock.mockReturnValue(false)
            isEmptyLeaveMock.mockReturnValueOnce(true)
            saveSnapshotMock.mockResolvedValueOnce(null)
            const { handlers, queue } = setup()

            await handlers.emptyChannel(queue)

            expect(offerSessionResumeMock).not.toHaveBeenCalled()
        })
    })

    it('replenishes queue on emptyQueue when autoplay is enabled', async () => {
        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const track = { id: 'track-1', title: 'Test' }
        const queue = {
            guild: { id: 'guild-5', name: 'Guild 5' },
            repeatMode: 3,
            currentTrack: track,
        } as unknown as GuildQueue

        await handlers.emptyQueue(queue)

        expect(replenishQueueMock).toHaveBeenCalledWith(queue)
        expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
    })

    describe('emptyQueue with autoplay on and nothing playing', () => {
        function emptyQueueHandler() {
            const handlers: Record<string, PlayerEventHandler> = {}
            setupLifecycleHandlers({
                events: {
                    on: partial(
                        jest.fn(
                            (event: string, handler: PlayerEventHandler) => {
                                handlers[event] = handler
                            },
                        ),
                    ),
                },
            })
            return handlers.emptyQueue
        }

        it('waits for the in-flight refill and does not stop when it added tracks', async () => {
            const tracks = { size: 0 }
            waitForReplenishMock.mockImplementationOnce(
                partial(async () => {
                    tracks.size = 2
                }),
            )
            const play = jest.fn()
            const queue = {
                guild: { id: 'guild-7', name: 'Guild 7' },
                repeatMode: 3,
                currentTrack: null,
                tracks,
                node: { isPlaying: () => false, play },
            } as unknown as GuildQueue

            await emptyQueueHandler()(queue)

            expect(waitForReplenishMock).toHaveBeenCalledWith('guild-7')
            expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
            expect(play).toHaveBeenCalled()
        })

        it('logs instead of rejecting when restarting playback throws', async () => {
            const tracks = { size: 0 }
            waitForReplenishMock.mockImplementationOnce(
                partial(async () => {
                    tracks.size = 1
                }),
            )
            const queue = {
                guild: { id: 'guild-9', name: 'Guild 9' },
                repeatMode: 3,
                currentTrack: null,
                tracks,
                node: {
                    isPlaying: () => false,
                    play: jest.fn(() => Promise.reject(new Error('no voice'))),
                },
            } as unknown as GuildQueue

            await expect(emptyQueueHandler()(queue)).resolves.toBeUndefined()
            expect(errorLogMock).toHaveBeenCalled()
        })

        it('does not stop when the in-flight refill failed, so its retry can run', async () => {
            waitForReplenishMock.mockResolvedValueOnce(false)
            const queue = {
                guild: { id: 'guild-10', name: 'Guild 10' },
                repeatMode: 3,
                currentTrack: null,
                tracks: { size: 0 },
            } as unknown as GuildQueue

            await emptyQueueHandler()(queue)

            expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
        })

        // Skip burst: the skip handler's refill had not started when the
        // queue ended, so there was nothing to wait for and the stop mark
        // made that handler bail out. The session went silent.
        it('refills from the last song when no refill was in flight, then plays', async () => {
            const tracks = { size: 0 }
            const lastPlayed = { id: 'last', title: 'Last' }
            replenishQueueMock.mockImplementationOnce(async () => {
                tracks.size = 2
                return true
            })
            const play = jest.fn()
            const queue = {
                guild: { id: 'guild-burst', name: 'Guild Burst' },
                repeatMode: 3,
                currentTrack: null,
                tracks,
                history: { tracks: { toArray: () => [lastPlayed] } },
                node: { isPlaying: () => false, play },
            } as unknown as GuildQueue

            await emptyQueueHandler()(queue)

            expect(replenishQueueMock).toHaveBeenCalledWith(
                queue,
                lastPlayed,
                expect.any(Function),
                expect.objectContaining({
                    shouldEnqueue: expect.any(Function),
                }),
            )
            expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
            expect(play).toHaveBeenCalled()
        })

        it('passes the skip state like the other refill call sites', async () => {
            replenishQueueMock.mockResolvedValueOnce(true)
            const queue = {
                guild: { id: 'guild-skips', name: 'Guild Skips' },
                repeatMode: 3,
                currentTrack: null,
                tracks: { size: 0 },
                history: { tracks: { toArray: () => [{ id: 'last' }] } },
            } as unknown as GuildQueue

            await emptyQueueHandler()(queue)

            const skipState = replenishQueueMock.mock
                .calls[0][2] as () => number
            expect(skipState()).toBe(0)
        })

        it('tells the refill not to enqueue once a stop lands mid-search', async () => {
            replenishQueueMock.mockResolvedValueOnce(true)
            const queue = {
                guild: { id: 'guild-mid', name: 'Guild Mid' },
                repeatMode: 3,
                currentTrack: null,
                tracks: { size: 0 },
                history: { tracks: { toArray: () => [{ id: 'last' }] } },
            } as unknown as GuildQueue

            await emptyQueueHandler()(queue)

            const { shouldEnqueue } = replenishQueueMock.mock.calls[0][3] as {
                shouldEnqueue: () => boolean
            }
            expect(shouldEnqueue()).toBe(true)
            watchdogIsIntentionalStopMock.mockReturnValue(true)
            expect(shouldEnqueue()).toBe(false)
        })

        it('tells the refill not to enqueue once /repeat off lands mid-search', async () => {
            replenishQueueMock.mockResolvedValueOnce(true)
            const queue = {
                guild: { id: 'guild-repeat', name: 'Guild Repeat' },
                repeatMode: 3,
                currentTrack: null,
                tracks: { size: 0 },
                history: { tracks: { toArray: () => [{ id: 'last' }] } },
            } as unknown as GuildQueue & { repeatMode: number }

            await emptyQueueHandler()(queue)

            const { shouldEnqueue } = replenishQueueMock.mock.calls[0][3] as {
                shouldEnqueue: () => boolean
            }
            expect(shouldEnqueue()).toBe(true)
            queue.repeatMode = 0
            expect(shouldEnqueue()).toBe(false)
        })

        it('does not restart playback when a stop landed during the refill', async () => {
            const tracks = { size: 0 }
            replenishQueueMock.mockImplementationOnce(async () => {
                tracks.size = 1
                watchdogIsIntentionalStopMock.mockReturnValue(true)
                return true
            })
            const play = jest.fn()
            const queue = {
                guild: { id: 'guild-stop-mid', name: 'Guild Stop Mid' },
                repeatMode: 3,
                currentTrack: null,
                tracks,
                history: { tracks: { toArray: () => [{ id: 'last' }] } },
                node: { isPlaying: () => false, play },
            } as unknown as GuildQueue

            await emptyQueueHandler()(queue)

            expect(play).not.toHaveBeenCalled()
        })

        it('retries a failed refill once instead of marking a stop', async () => {
            jest.useFakeTimers()
            try {
                replenishQueueMock
                    .mockResolvedValueOnce(false)
                    .mockResolvedValueOnce(false)
                const queue = {
                    guild: { id: 'guild-fail', name: 'Guild Fail' },
                    repeatMode: 3,
                    currentTrack: null,
                    tracks: { size: 0 },
                    history: { tracks: { toArray: () => [{ id: 'last' }] } },
                } as unknown as GuildQueue

                await emptyQueueHandler()(queue)
                expect(replenishQueueMock).toHaveBeenCalledTimes(1)
                expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()

                await jest.advanceTimersByTimeAsync(EMPTY_QUEUE_REFILL_RETRY_MS)
                expect(replenishQueueMock).toHaveBeenCalledTimes(2)

                await jest.advanceTimersByTimeAsync(EMPTY_QUEUE_REFILL_RETRY_MS)
                expect(replenishQueueMock).toHaveBeenCalledTimes(2)
                expect(errorLogMock).toHaveBeenCalledWith(
                    expect.objectContaining({
                        data: { guildId: 'guild-fail' },
                    }),
                )
                expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
            } finally {
                jest.useRealTimers()
            }
        })

        it('marks intentional stop when its own refill also found nothing', async () => {
            replenishQueueMock.mockResolvedValueOnce(true)
            const queue = {
                guild: { id: 'guild-dry', name: 'Guild Dry' },
                repeatMode: 3,
                currentTrack: null,
                tracks: { size: 0 },
                history: { tracks: { toArray: () => [{ id: 'last' }] } },
            } as unknown as GuildQueue

            await emptyQueueHandler()(queue)

            expect(replenishQueueMock).toHaveBeenCalledTimes(1)
            expect(watchdogMarkIntentionalStopMock).toHaveBeenCalledWith(
                'guild-dry',
            )
        })

        it('does not refill after a stop or clear', async () => {
            watchdogIsIntentionalStopMock.mockReturnValue(true)
            const queue = {
                guild: { id: 'guild-stopped-3', name: 'Guild Stopped' },
                repeatMode: 3,
                currentTrack: null,
                tracks: { size: 0 },
                history: { tracks: { toArray: () => [{ id: 'last' }] } },
            } as unknown as GuildQueue

            await emptyQueueHandler()(queue)

            expect(replenishQueueMock).not.toHaveBeenCalled()
        })

        it('marks intentional stop when the refill added nothing', async () => {
            const queue = {
                guild: { id: 'guild-8', name: 'Guild 8' },
                repeatMode: 3,
                currentTrack: null,
                tracks: { size: 0 },
            } as unknown as GuildQueue

            await emptyQueueHandler()(queue)

            expect(watchdogMarkIntentionalStopMock).toHaveBeenCalledWith(
                'guild-8',
            )
        })
    })

    it('marks intentional stop on emptyQueue when autoplay is disabled', async () => {
        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const queue = {
            guild: { id: 'guild-5', name: 'Guild 5' },
            repeatMode: 2,
            currentTrack: null,
        } as unknown as GuildQueue

        await handlers.emptyQueue(queue)

        expect(watchdogMarkIntentionalStopMock).toHaveBeenCalledWith('guild-5')
        expect(replenishQueueMock).not.toHaveBeenCalled()
    })

    it('does NOT replenish on emptyQueue when replenish is suppressed (#1957)', async () => {
        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const track = { id: 'track-1', title: 'Test' }
        const queue = {
            guild: { id: 'guild-cleared', name: 'Guild Cleared' },
            repeatMode: 3,
            currentTrack: track,
        } as unknown as GuildQueue

        setReplenishSuppressed('guild-cleared', 30_000)
        try {
            await handlers.emptyQueue(queue)
        } finally {
            setReplenishSuppressed('guild-cleared', 0)
        }

        expect(replenishQueueMock).not.toHaveBeenCalled()
        // Suppressed (not "nothing to play") — must not force a full stop.
        expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
    })

    it('does NOT replenish on emptyQueue when intentional stop is set (#1957)', async () => {
        watchdogIsIntentionalStopMock.mockReturnValue(true)

        const handlers: Record<string, PlayerEventHandler> = {}
        const player = {
            events: {
                on: jest.fn((event: string, handler: PlayerEventHandler) => {
                    handlers[event] = handler
                }),
            },
        }

        setupLifecycleHandlers(asParam<LifecyclePlayer>(player))

        const track = { id: 'track-1', title: 'Test' }
        const queue = {
            guild: { id: 'guild-stopped-2', name: 'Guild Stopped' },
            repeatMode: 3,
            currentTrack: track,
        } as unknown as GuildQueue

        await handlers.emptyQueue(queue)

        expect(replenishQueueMock).not.toHaveBeenCalled()
        expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
    })
})

describe('setupVoiceKickDetection', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        deleteSnapshotMock.mockResolvedValue(undefined)
    })

    it('marks intentional stop and deletes the snapshot when bot is kicked from voice channel', async () => {
        const voiceStateUpdateListeners: Array<
            (oldState: any, newState: any) => Promise<void>
        > = []
        const client = {
            user: { id: 'bot-user-id' },
            on: jest.fn(
                (
                    event: string,
                    handler: (oldState: any, newState: any) => Promise<void>,
                ) => {
                    if (event === 'voiceStateUpdate') {
                        voiceStateUpdateListeners.push(handler)
                    }
                },
            ),
        }

        setupVoiceKickDetection(asClient(client))

        expect(voiceStateUpdateListeners.length).toBe(1)

        const oldState = {
            member: { id: 'bot-user-id' },
            channelId: 'voice-channel-1',
            guild: { id: 'guild-1', name: 'Test Guild' },
        }
        const newState = {
            member: { id: 'bot-user-id' },
            channelId: null,
        }

        await voiceStateUpdateListeners[0](oldState, newState)

        expect(watchdogMarkIntentionalStopMock).toHaveBeenCalledWith('guild-1')
        // Without this, the orphan-session monitor rejoins on a stale
        // snapshot once the intentional-stop flag auto-clears (see the
        // comment on setupVoiceKickDetection for the full failure mode).
        expect(deleteSnapshotMock).toHaveBeenCalledWith('guild-1')
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringMatching(/disconnected from voice/i),
            }),
        )
    })

    it('leaves a guild handed to the standby alone: no stop mark, no snapshot delete', async () => {
        const listeners: Array<(o: any, n: any) => Promise<void>> = []
        const client = {
            user: { id: 'bot-user-id' },
            on: jest.fn((event: string, handler: any) => {
                if (event === 'voiceStateUpdate') listeners.push(handler)
            }),
        }
        setupVoiceKickDetection(asClient(client))
        markGuildHandedOut('guild-1')
        try {
            await listeners[0](
                {
                    member: { id: 'bot-user-id' },
                    channelId: 'voice-channel-1',
                    guild: { id: 'guild-1', name: 'Test Guild' },
                },
                { member: { id: 'bot-user-id' }, channelId: null },
            )
        } finally {
            resetGuildHandoverStateForTests()
        }
        expect(deleteSnapshotMock).not.toHaveBeenCalled()
        expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
    })

    describe('on a standby receiving guilds', () => {
        const kickOn = async (guildId: string) => {
            const listeners: Array<(o: any, n: any) => Promise<void>> = []
            const client = {
                user: { id: 'bot-user-id' },
                player: { nodes: { get: jest.fn(() => null) } },
                on: jest.fn((event: string, handler: any) => {
                    if (event === 'voiceStateUpdate') listeners.push(handler)
                }),
            }
            setupVoiceKickDetection(asClient(client))
            await listeners[0](
                {
                    member: { id: 'bot-user-id' },
                    channelId: 'voice-channel-1',
                    guild: { id: guildId, name: 'Test Guild' },
                },
                { member: { id: 'bot-user-id' }, channelId: null },
            )
        }

        beforeEach(() => setStandby(true))
        afterEach(() => {
            setStandby(false)
            resetGuildHandoverStateForTests()
        })

        it('ignores the old bot leaving a guild it has not received', async () => {
            await kickOn('guild-old')
            expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
            expect(deleteSnapshotMock).not.toHaveBeenCalled()
        })

        it('ignores the old session leaving a guild it is still restoring', async () => {
            markGuildReceived('guild-1')
            setGuildReceiving('guild-1', new Promise<boolean>(() => {}))
            await kickOn('guild-1')
            expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
            expect(deleteSnapshotMock).not.toHaveBeenCalled()
        })

        it('ignores a leave just after receiving the guild', async () => {
            markGuildReceived('guild-1', Date.now() - 1000)
            await kickOn('guild-1')
            expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
        })

        it('treats a leave after the grace as a real kick', async () => {
            markGuildReceived(
                'guild-1',
                Date.now() - RECEIVE_LEAVE_GRACE_MS - 1000,
            )
            await kickOn('guild-1')
            expect(watchdogMarkIntentionalStopMock).toHaveBeenCalledWith(
                'guild-1',
            )
        })
    })

    it('deletes the queue when the bot is kicked, so a new /play starts clean (prod 2026-11-15)', async () => {
        // Kicked at 21:35:38; the next /play reused the old queue and its
        // earlier requests and autoplay picks kept playing.
        const listeners: Array<(o: any, n: any) => Promise<void>> = []
        const live = {
            guild: { id: 'guild-1' },
            deleted: false,
            delete: jest.fn(),
        }
        const gone = {
            guild: { id: 'guild-2' },
            deleted: true,
            delete: jest.fn(),
        }
        const queues = new Map<string, unknown>([
            ['guild-1', live],
            ['guild-2', gone],
        ])
        const client = {
            user: { id: 'bot-user-id' },
            player: { nodes: { get: (id: string) => queues.get(id) } },
            on: jest.fn((event: string, handler: any) => {
                if (event === 'voiceStateUpdate') listeners.push(handler)
            }),
        }
        setupVoiceKickDetection(client as any)

        for (const guildId of ['guild-1', 'guild-2', 'guild-3']) {
            await listeners[0](
                {
                    member: { id: 'bot-user-id' },
                    channelId: 'voice-channel-1',
                    guild: { id: guildId, name: 'Job' },
                },
                { member: { id: 'bot-user-id' }, channelId: null },
            )
        }

        expect(live.delete).toHaveBeenCalledTimes(1)
        expect(gone.delete).not.toHaveBeenCalled()
        // A kick past the 5 min mark must not read as the queue-end leave.
        expect(disarmEndLeaveNoticeMock.mock.calls).toEqual([
            ['guild-1'],
            ['guild-2'],
            ['guild-3'],
        ])
        expect(
            disarmEndLeaveNoticeMock.mock.invocationCallOrder[0],
        ).toBeLessThan(live.delete.mock.invocationCallOrder[0])
        // Collaborative-playlist state goes too, as on /leave.
        expect(clearCollabStateMock.mock.calls).toEqual([
            ['guild-1'],
            ['guild-2'],
            ['guild-3'],
        ])
    })

    it('ignores voiceStateUpdate for non-bot members', () => {
        const voiceStateUpdateListeners: Array<
            (oldState: any, newState: any) => void
        > = []
        const client = {
            user: { id: 'bot-user-id' },
            on: jest.fn(
                (
                    event: string,
                    handler: (oldState: any, newState: any) => void,
                ) => {
                    if (event === 'voiceStateUpdate') {
                        voiceStateUpdateListeners.push(handler)
                    }
                },
            ),
        }

        setupVoiceKickDetection(asClient(client))

        const oldState = {
            member: { id: 'other-user-id' },
            channelId: 'voice-channel-1',
            guild: { id: 'guild-1', name: 'Test Guild' },
        }
        const newState = {
            member: { id: 'other-user-id' },
            channelId: null,
        }

        voiceStateUpdateListeners[0](oldState, newState)

        expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
    })

    it('ignores bot moving between channels (not a disconnect)', () => {
        const voiceStateUpdateListeners: Array<
            (oldState: any, newState: any) => void
        > = []
        const client = {
            user: { id: 'bot-user-id' },
            on: jest.fn(
                (
                    event: string,
                    handler: (oldState: any, newState: any) => void,
                ) => {
                    if (event === 'voiceStateUpdate') {
                        voiceStateUpdateListeners.push(handler)
                    }
                },
            ),
        }

        setupVoiceKickDetection(asClient(client))

        const oldState = {
            member: { id: 'bot-user-id' },
            channelId: 'voice-channel-1',
            guild: { id: 'guild-1', name: 'Test Guild' },
        }
        const newState = {
            member: { id: 'bot-user-id' },
            channelId: 'voice-channel-2',
        }

        voiceStateUpdateListeners[0](oldState, newState)

        expect(watchdogMarkIntentionalStopMock).not.toHaveBeenCalled()
    })
})

const STAGE_CHANNEL_TYPE = 13
const VOICE_CHANNEL_TYPE = 2

describe('setupStageSpeaker', () => {
    const buildClient = (queue?: unknown) => {
        const listeners: Array<
            (oldState: any, newState: any) => Promise<void> | void
        > = []
        const client = {
            user: { id: 'bot-user-id' },
            player: { nodes: { get: jest.fn(() => queue ?? null) } },
            on: jest.fn(
                (
                    event: string,
                    handler: (oldState: any, newState: any) => Promise<void>,
                ) => {
                    if (event === 'voiceStateUpdate') listeners.push(handler)
                },
            ),
        }
        return { client, listeners }
    }

    const buildQueue = ({
        paused = false,
        playing = false,
        send = jest.fn<Promise<void>, []>(),
    } = {}) => ({
        guild: { id: 'guild-1' },
        metadata: { channel: { send } },
        node: {
            isPaused: () => paused,
            isPlaying: () => playing,
            pause: jest.fn(),
            resume: jest.fn(),
        },
        send,
    })

    const stageState = (over: Record<string, unknown> = {}) => ({
        member: { id: 'bot-user-id' },
        channel: { type: STAGE_CHANNEL_TYPE, id: 'stage-1' },
        channelId: 'stage-1',
        suppress: true,
        guild: { id: 'guild-1', name: 'Test Guild' },
        ...over,
    })

    beforeEach(() => {
        translatorForInteractionMock.mockResolvedValue(translatorFor('en'))
        jest.clearAllMocks()
        // Module state: without this the pause recorded by one test leaks into
        // the next and makes a resume assertion pass for the wrong reason.
        __resetStagePausedForTests()
        ensureStageSpeakerMock.mockResolvedValue('requested')
    })

    it('ignores voiceStateUpdate for other members', async () => {
        const { client, listeners } = buildClient()
        setupStageSpeaker(client as any)

        await listeners[0](
            { channelId: null, suppress: true },
            stageState({ member: { id: 'someone-else' } }),
        )

        expect(ensureStageSpeakerMock).not.toHaveBeenCalled()
    })

    it('leaves a guild handed to the deploy standby to the standby', async () => {
        const { client, listeners } = buildClient(buildQueue())
        setupStageSpeaker(client as any)
        markGuildHandedOut('guild-1')
        try {
            await listeners[0](
                { channelId: null, suppress: true },
                stageState(),
            )
        } finally {
            resetGuildHandoverStateForTests()
        }
        expect(ensureStageSpeakerMock).not.toHaveBeenCalled()
    })

    it('on a standby, acts only for a guild it received', async () => {
        const { client, listeners } = buildClient(buildQueue())
        setupStageSpeaker(client as any)
        setStandby(true)
        try {
            await listeners[0](
                { channelId: null, suppress: true },
                stageState(),
            )
            expect(ensureStageSpeakerMock).not.toHaveBeenCalled()
            markGuildReceived('guild-1')
            await listeners[0](
                { channelId: null, suppress: true },
                stageState(),
            )
        } finally {
            setStandby(false)
            resetGuildHandoverStateForTests()
        }
        expect(ensureStageSpeakerMock).toHaveBeenCalledTimes(1)
    })

    it('ignores normal voice channels', async () => {
        const { client, listeners } = buildClient()
        setupStageSpeaker(client as any)

        await listeners[0](
            { channelId: null, suppress: true },
            stageState({
                channel: { type: VOICE_CHANNEL_TYPE, id: 'voice-1' },
            }),
        )

        expect(ensureStageSpeakerMock).not.toHaveBeenCalled()
    })

    it('ignores the echo of its own request so it cannot loop', async () => {
        const { client, listeners } = buildClient()
        setupStageSpeaker(client as any)

        // Same channel, same suppress flag: this is the state update Discord
        // emits in response to our own setRequestToSpeak call.
        await listeners[0](
            stageState(),
            stageState({ requestToSpeakTimestamp: 12345 }),
        )

        expect(ensureStageSpeakerMock).not.toHaveBeenCalled()
    })

    it('requests to speak on joining a stage and warns the channel', async () => {
        const send = jest.fn<Promise<void>, []>()
        const queue = buildQueue({ send })
        const { client, listeners } = buildClient(queue)
        setupStageSpeaker(client as any)

        await listeners[0]({ channelId: null, suppress: false }, stageState())

        expect(ensureStageSpeakerMock).toHaveBeenCalled()
        expect(send).toHaveBeenCalledWith({
            embeds: [
                expect.objectContaining({
                    kind: 'warning',
                    title: expect.stringContaining('stage approval'),
                }),
            ],
        })
    })

    it.each([
        ['requested', 'Esperando permiso', 'invitarme a hablar'],
        ['blocked', 'No puedo hablar', '**Solicitar hablar**'],
        ['failed', 'No pude subir', 'canal de voz normal'],
    ])(
        'explains a stage outcome (%s) in the language of the server',
        async (outcome, title, body) => {
            translatorForInteractionMock.mockResolvedValue(translatorFor('es'))
            ensureStageSpeakerMock.mockResolvedValue(outcome)
            const send = jest.fn<Promise<void>, []>()
            const { client, listeners } = buildClient(buildQueue({ send }))
            setupStageSpeaker(client as any)

            await listeners[0](
                { channelId: null, suppress: false },
                stageState(),
            )

            expect(send).toHaveBeenCalledWith({
                embeds: [
                    expect.objectContaining({
                        title: expect.stringContaining(title),
                        body: expect.stringContaining(body),
                    }),
                ],
            })
        },
    )

    it('reports an error embed when it cannot speak at all', async () => {
        ensureStageSpeakerMock.mockResolvedValue('blocked')
        const send = jest.fn<Promise<void>, []>()
        const queue = buildQueue({ send })
        const { client, listeners } = buildClient(queue)
        setupStageSpeaker(client as any)

        await listeners[0]({ channelId: null, suppress: false }, stageState())

        expect(send).toHaveBeenCalledWith({
            embeds: [expect.objectContaining({ kind: 'error' })],
        })
    })

    it('warns rather than swallowing the outcome when there is no text channel', async () => {
        // Session restore builds queues with metadata.channel null. Dropping
        // the explanation there is the exact silent failure this handler ends.
        ensureStageSpeakerMock.mockResolvedValue('blocked')
        const queue = buildQueue()
        queue.metadata = { channel: null as never }
        const { client, listeners } = buildClient(queue)
        setupStageSpeaker(client as any)

        await listeners[0]({ channelId: null, suppress: false }, stageState())

        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringMatching(/no text channel/i),
            }),
        )
    })

    it('stays quiet when it takes the mic on its own', async () => {
        ensureStageSpeakerMock.mockResolvedValue('unsuppressed')
        const send = jest.fn<Promise<void>, []>()
        const queue = buildQueue({ send })
        const { client, listeners } = buildClient(queue)
        setupStageSpeaker(client as any)

        await listeners[0]({ channelId: null, suppress: false }, stageState())

        expect(send).not.toHaveBeenCalled()
    })

    it('holds playback on joining a stage, before the first track starts', async () => {
        // isPlaying() is false at join time. Gating the pause on it let the
        // first track drain into a muted channel while approval was pending.
        const queue = buildQueue({ playing: false })
        const { client, listeners } = buildClient(queue)
        setupStageSpeaker(client as any)

        await listeners[0]({ channelId: null, suppress: false }, stageState())

        expect(queue.node.pause).toHaveBeenCalled()
    })

    it('pauses when a moderator revokes speaker mid-session', async () => {
        const queue = buildQueue({ playing: true })
        const { client, listeners } = buildClient(queue)
        setupStageSpeaker(client as any)

        await listeners[0](
            stageState({ suppress: false }),
            stageState({ suppress: true }),
        )

        expect(queue.node.pause).toHaveBeenCalled()
    })

    it('resumes only the queue it paused itself', async () => {
        let paused = false
        const queue = buildQueue({ playing: true })
        queue.node.isPaused = () => paused
        queue.node.pause = jest.fn(() => {
            paused = true
        })
        const { client, listeners } = buildClient(queue)
        setupStageSpeaker(client as any)

        await listeners[0]({ channelId: null, suppress: false }, stageState())
        expect(queue.node.pause).toHaveBeenCalled()

        await listeners[0](
            stageState({ suppress: true }),
            stageState({ suppress: false }),
        )
        expect(queue.node.resume).toHaveBeenCalled()
    })

    it('does not resume a queue the user paused with /pause', async () => {
        // Approval must not restart playback somebody deliberately stopped.
        const queue = buildQueue({ paused: true })
        const { client, listeners } = buildClient(queue)
        setupStageSpeaker(client as any)

        await listeners[0](
            stageState({ suppress: true }),
            stageState({ suppress: false }),
        )

        expect(queue.node.resume).not.toHaveBeenCalled()
    })

    it('resumes held playback when the bot is moved off the stage', async () => {
        let paused = false
        const queue = buildQueue({ playing: true })
        queue.node.isPaused = () => paused
        queue.node.pause = jest.fn(() => {
            paused = true
        })
        const { client, listeners } = buildClient(queue)
        setupStageSpeaker(client as any)

        await listeners[0]({ channelId: null, suppress: false }, stageState())
        expect(queue.node.pause).toHaveBeenCalled()

        // A moderator drags the bot into an ordinary voice channel. Nothing
        // suppresses it there, so the hold must be released.
        await listeners[0](
            stageState(),
            stageState({
                channel: { type: VOICE_CHANNEL_TYPE, id: 'voice-1' },
                channelId: 'voice-1',
                suppress: false,
            }),
        )

        expect(queue.node.resume).toHaveBeenCalled()
    })

    it('leaves an untouched queue alone when moved off a stage', async () => {
        const queue = buildQueue({ paused: true })
        const { client, listeners } = buildClient(queue)
        setupStageSpeaker(client as any)

        await listeners[0](
            stageState(),
            stageState({
                channel: { type: VOICE_CHANNEL_TYPE, id: 'voice-1' },
                channelId: 'voice-1',
                suppress: false,
            }),
        )

        expect(queue.node.resume).not.toHaveBeenCalled()
    })
})
