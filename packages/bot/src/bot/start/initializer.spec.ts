import { BotInitializer } from './initializer'
import type { CustomClient } from '../../types'
import { supportSessionScheduler } from '../../utils/general/supportSessionScheduler'
import { reminderScheduler } from '../../utils/general/reminderScheduler'
import { giveawayScheduler } from '../../utils/general/giveawayScheduler'
import { topggStatsScheduler } from '../../utils/general/topggStatsScheduler'
import { channelPurgeScheduler } from '../../utils/general/channelPurgeScheduler'
import { dataRetentionScheduler } from '../../utils/general/dataRetentionScheduler'

const errorLogMock = jest.fn()
const infoLogMock = jest.fn()
const warnLogMock = jest.fn()
const createClientMock = jest.fn()
const startClientMock = jest.fn()
const createPlayerMock = jest.fn()
const getCommandsMock = jest.fn()
const setCommandsMock = jest.fn()
const getContextMenusMock = jest.fn()
const setContextMenusMock = jest.fn()
const handleEventsMock = jest.fn()
const initProviderHealthMock = jest.fn()
const redisClientConnectMock = jest.fn()
const redisClientDisconnectMock = jest.fn()
const musicWatchdogStartMock = jest.fn()
const musicWatchdogStartPeriodicScanMock = jest.fn()
const musicWatchdogStopMock = jest.fn()
const musicWatchdogStopPeriodicScanMock = jest.fn()
const startMetricsServerMock = jest.fn()
const stopMetricsServerMock = jest.fn().mockResolvedValue(undefined)
const setupWebMusicHandlerMock = jest.fn().mockResolvedValue(undefined)
const stopWebMusicHandlerMock = jest.fn()
const birthdaySchedulerStopMock = jest.fn()
const recapSchedulerStopMock = jest.fn()
const playProbeStopMock = jest.fn()
const modDigestSchedulerStopMock = jest.fn()
const aiDevToolkitStopMock = jest.fn()
const dependencyCheckStopMock = jest.fn()
const weeklyDigestStartMock = jest.fn()
const weeklyDigestStopMock = jest.fn()
const heartbeatServiceStartMock = jest.fn()
const heartbeatServiceStopMock = jest.fn()
const criativariaLiveNotifStopMock = jest.fn()
const stopTwitchServiceMock = jest.fn()
const stopPresenceRotationMock = jest.fn()
const stopBatchJobWorkerMock = jest.fn()
const stopRssBridgeServiceMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    errorLog: (...args: unknown[]) => errorLogMock(...args),
    infoLog: (...args: unknown[]) => infoLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
    startHeartbeat: (...args: unknown[]) => heartbeatServiceStartMock(...args),
    stopHeartbeat: (...args: unknown[]) => heartbeatServiceStopMock(...args),
}))

jest.mock('../../handlers/clientHandler/service', () => ({
    createClient: (...args: unknown[]) => createClientMock(...args),
    startClient: (...args: unknown[]) => startClientMock(...args),
    stopPresenceRotation: (...args: unknown[]) =>
        stopPresenceRotationMock(...args),
}))

jest.mock('../../utils/monitoring/commandEventBuffer', () => ({
    startCommandEventBuffer: jest.fn(),
    stopCommandEventBuffer: jest.fn().mockResolvedValue(undefined),
}))

const saveSnapshotMock = jest.fn()
const startAutosaveMock = jest.fn()
const stopAutosaveMock = jest.fn()
const freezeSnapshotsMock = jest.fn()
jest.mock('../../services/musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        saveSnapshot: (...args: unknown[]) => saveSnapshotMock(...args),
        startAutosave: (...args: unknown[]) => startAutosaveMock(...args),
        stopAutosave: (...args: unknown[]) => stopAutosaveMock(...args),
        freeze: (...args: unknown[]) => freezeSnapshotsMock(...args),
    },
}))

jest.mock('../../services/musicManagement/startupStreamPrewarm', () => ({
    prewarmSnapshotStreams: jest.fn().mockResolvedValue(0),
}))

const setupClientVoiceHandlersMock = jest.fn()
jest.mock('../../handlers/player', () => ({
    createPlayerWithHandlers: (...args: unknown[]) => createPlayerMock(...args),
    setupClientVoiceHandlers: (...args: unknown[]) =>
        setupClientVoiceHandlersMock(...args),
}))

const claimActiveLeaseMock = jest.fn()
const releaseActiveLeaseMock = jest.fn().mockResolvedValue(undefined)
let activationHooks: Array<() => void> = []
let activate: () => void = () => undefined
let activePromise: Promise<void> = Promise.resolve()
jest.mock('../../services/handover/activeLease', () => ({
    claimActiveLease: () => claimActiveLeaseMock(),
    releaseActiveLease: () => releaseActiveLeaseMock(),
    onActivation: (hook: () => void) => activationHooks.push(hook),
    whenActive: () => activePromise,
    activeLeaseHolderId: () => 'holder-1',
}))

const startGuildReceiverMock = jest.fn()
const stopGuildReceiverMock = jest.fn()
jest.mock('../../services/handover/guildReceiver', () => ({
    startGuildReceiver: (...args: unknown[]) => startGuildReceiverMock(...args),
    stopGuildReceiver: () => stopGuildReceiverMock(),
}))

jest.mock('../../handlers/commandsHandler', () => ({
    setCommands: (...args: unknown[]) => setCommandsMock(...args),
    setContextMenus: (...args: unknown[]) => setContextMenusMock(...args),
}))

jest.mock('../../register', () => ({
    getCommands: (...args: unknown[]) => getCommandsMock(...args),
    getContextMenus: (...args: unknown[]) => getContextMenusMock(...args),
}))

// Mock the batch worker — its real module pulls in BatchJobService → prismaClient
// (which uses import.meta) and is irrelevant to initializer lifecycle.
jest.mock('../../workers/batchJobWorker', () => ({
    // Plain functions (not jest.fn) so resetMocks doesn't wipe the Promise return.
    startBatchJobWorker: () => Promise.resolve(),
    stopBatchJobWorker: () => {
        stopBatchJobWorkerMock()
        return Promise.resolve()
    },
}))

const registerInteractionHandlerMock = jest.fn()
jest.mock('../../handlers/eventHandler', () => ({
    __esModule: true,
    default: (...args: unknown[]) => handleEventsMock(...args),
    registerInteractionHandler: (...args: unknown[]) =>
        registerInteractionHandlerMock(...args),
}))

jest.mock('../../services/musicManagement/search/providerHealth', () => ({
    initProviderHealth: (...args: unknown[]) => initProviderHealthMock(...args),
}))

const startActiveSessionsReportMock = jest.fn()
const startLiveSessionsPublisherMock = jest.fn()
jest.mock('../../services/musicManagement/activeSessions', () => ({
    startActiveSessionsReport: (...args: unknown[]) =>
        startActiveSessionsReportMock(...args),
    stopActiveSessionsReport: jest.fn(),
}))
jest.mock('../../services/musicManagement/liveSessionsPublisher', () => ({
    startLiveSessionsPublisher: (...args: unknown[]) =>
        startLiveSessionsPublisherMock(...args),
    stopLiveSessionsPublisher: jest.fn(),
}))

jest.mock('../../services/musicManagement/watchdog', () => ({
    musicWatchdogService: {
        startOrphanSessionMonitor: (...args: unknown[]) =>
            musicWatchdogStartMock(...args),
        stopOrphanSessionMonitor: (...args: unknown[]) =>
            musicWatchdogStopMock(...args),
        startPeriodicScan: (...args: unknown[]) =>
            musicWatchdogStartPeriodicScanMock(...args),
        stopPeriodicScan: (...args: unknown[]) =>
            musicWatchdogStopPeriodicScanMock(...args),
    },
}))

jest.mock('../../handlers/webMusic', () => ({
    setupWebMusicHandler: (...args: unknown[]) =>
        setupWebMusicHandlerMock(...args),
    stopWebMusicHandler: (...args: unknown[]) =>
        stopWebMusicHandlerMock(...args),
}))

jest.mock('../../utils/general/birthdayScheduler', () => ({
    birthdayScheduler: {
        stop: (...args: unknown[]) => birthdaySchedulerStopMock(...args),
    },
}))

jest.mock('../../services/playProbe/playProbe', () => ({
    playProbeScheduler: {
        stop: (...args: unknown[]) => playProbeStopMock(...args),
    },
}))

jest.mock('../../services/recap/recapScheduler', () => ({
    recapScheduler: {
        stop: (...args: unknown[]) => recapSchedulerStopMock(...args),
    },
}))

jest.mock('../../utils/moderation/modDigestScheduler', () => ({
    modDigestSchedulerService: {
        stop: (...args: unknown[]) => modDigestSchedulerStopMock(...args),
    },
}))

jest.mock('../../services/AiDevToolkitService', () => ({
    aiDevToolkitService: {
        stop: (...args: unknown[]) => aiDevToolkitStopMock(...args),
    },
}))

jest.mock('../../services/DependencyCheckService', () => ({
    dependencyCheckService: {
        stop: (...args: unknown[]) => dependencyCheckStopMock(...args),
    },
}))

jest.mock('../../services/WeeklyDigestService', () => ({
    weeklyDigestService: {
        start: (...args: unknown[]) => weeklyDigestStartMock(...args),
        stop: (...args: unknown[]) => weeklyDigestStopMock(...args),
    },
}))

jest.mock('../../services/CriativariaLiveNotificationService', () => ({
    criativariaLiveNotificationService: {
        start: jest.fn(),
        stop: (...args: unknown[]) => criativariaLiveNotifStopMock(...args),
    },
}))

jest.mock('../../services/RssBridgeService', () => ({
    ...jest.requireActual('../../services/RssBridgeService'),
    stopRssBridgeService: (...args: unknown[]) =>
        stopRssBridgeServiceMock(...args),
}))

jest.mock('../../twitch', () => ({
    stopTwitchService: (...args: unknown[]) => stopTwitchServiceMock(...args),
}))

jest.mock('@lucky/shared/services', () => ({
    redisClient: {
        connect: (...args: unknown[]) => redisClientConnectMock(...args),
        disconnect: (...args: unknown[]) => redisClientDisconnectMock(...args),
    },
    // dataRetentionScheduler constructs one of these at module load.
    DatabaseService: jest.fn().mockImplementation(() => ({
        cleanupOldData: jest.fn(),
    })),
}))

jest.mock('../../utils/monitoring/metricsServer', () => ({
    startMetricsServer: (...args: unknown[]) => startMetricsServerMock(...args),
    stopMetricsServer: (...args: unknown[]) => stopMetricsServerMock(...args),
}))

describe('BotInitializer', () => {
    let initializer: BotInitializer

    beforeEach(() => {
        jest.clearAllMocks()
        initializer = new BotInitializer()
        redisClientConnectMock.mockResolvedValue(true)
        createClientMock.mockResolvedValue({
            removeAllListeners: jest.fn(),
            destroy: jest.fn().mockResolvedValue(undefined),
            player: undefined,
        } as unknown as CustomClient)
        createPlayerMock.mockResolvedValue({})
        getCommandsMock.mockResolvedValue([])
        setCommandsMock.mockResolvedValue(undefined)
        getContextMenusMock.mockResolvedValue([])
        setContextMenusMock.mockResolvedValue(undefined)
        handleEventsMock.mockReturnValue(undefined)
        initProviderHealthMock.mockResolvedValue(undefined)
        startClientMock.mockResolvedValue(undefined)
        claimActiveLeaseMock.mockResolvedValue('active')
        startGuildReceiverMock.mockResolvedValue(true)
        stopGuildReceiverMock.mockResolvedValue(undefined)
        activationHooks = []
        activePromise = Promise.resolve()
    })

    describe('deploy handover standby', () => {
        beforeEach(() => {
            claimActiveLeaseMock.mockResolvedValue('standby')
            activePromise = new Promise<void>((resolve) => {
                activate = () => {
                    for (const hook of activationHooks.splice(0)) hook()
                    resolve()
                }
            })
        })

        it('logs in and serves metrics but registers nothing that acts until it takes over', async () => {
            // Without the per-guild receiver (no Redis) nothing comes early.
            startGuildReceiverMock.mockResolvedValue(false)
            const init = initializer.initializeBot()
            await new Promise((resolve) => setImmediate(resolve))

            expect(createPlayerMock).toHaveBeenCalledWith(
                expect.objectContaining({ clientVoiceHandlers: false }),
            )
            expect(startClientMock).toHaveBeenCalled()
            expect(startMetricsServerMock).toHaveBeenCalled()
            expect(handleEventsMock).not.toHaveBeenCalled()
            expect(setupClientVoiceHandlersMock).not.toHaveBeenCalled()
            expect(musicWatchdogStartMock).not.toHaveBeenCalled()
            expect(setupWebMusicHandlerMock).not.toHaveBeenCalled()
            expect(heartbeatServiceStartMock).not.toHaveBeenCalled()
            const { prewarmSnapshotStreams } = jest.requireMock(
                '../../services/musicManagement/startupStreamPrewarm',
            ) as { prewarmSnapshotStreams: jest.Mock }
            // The saved sessions are stale until the old bot stops.
            expect(prewarmSnapshotStreams).not.toHaveBeenCalled()

            activate()
            const result = await init
            expect(prewarmSnapshotStreams).toHaveBeenCalled()

            expect(result.success).toBe(true)
            expect(handleEventsMock).toHaveBeenCalled()
            expect(setupClientVoiceHandlersMock).toHaveBeenCalled()
            expect(musicWatchdogStartMock).toHaveBeenCalled()
            expect(setupWebMusicHandlerMock).toHaveBeenCalled()
            expect(heartbeatServiceStartMock).toHaveBeenCalled()
        })

        it('answers handed-over guilds and takes them one by one before it takes over', async () => {
            const init = initializer.initializeBot()
            await new Promise((resolve) => setImmediate(resolve))

            const client = initializer.getClient()
            expect(registerInteractionHandlerMock).toHaveBeenCalledWith(client)
            expect(startGuildReceiverMock).toHaveBeenCalledWith(
                client,
                'holder-1',
                undefined,
                expect.any(Function),
            )
            // Web dashboard commands for the guilds it receives.
            expect(setupWebMusicHandlerMock).toHaveBeenCalledWith(client)
            expect(stopGuildReceiverMock).not.toHaveBeenCalled()
            // Nothing that reacts to voice or recovers before a guild comes.
            expect(setupClientVoiceHandlersMock).not.toHaveBeenCalled()
            expect(musicWatchdogStartMock).not.toHaveBeenCalled()

            // The first guild received: keep it safe before the activation.
            const firstGuild = startGuildReceiverMock.mock
                .calls[0][3] as () => void
            firstGuild()
            expect(setupClientVoiceHandlersMock).toHaveBeenCalledWith(client)
            expect(musicWatchdogStartMock).toHaveBeenCalled()
            expect(startAutosaveMock).toHaveBeenCalled()

            activate()
            await init
            // Active now: the old bot is gone, nothing comes one by one.
            expect(stopGuildReceiverMock).toHaveBeenCalledTimes(1)
        })

        it('a standby shut down by the deploy stops announcing itself', async () => {
            const init = initializer.initializeBot()
            await new Promise((resolve) => setImmediate(resolve))
            await initializer.shutdown()
            expect(stopGuildReceiverMock).toHaveBeenCalled()
            activate()
            await init
        })

        it('an active bot never starts the guild receiver', async () => {
            claimActiveLeaseMock.mockResolvedValue('active')
            await initializer.initializeBot()
            expect(startGuildReceiverMock).not.toHaveBeenCalled()
            expect(registerInteractionHandlerMock).not.toHaveBeenCalled()
        })
    })

    describe('initializeBot', () => {
        it('lets the lease go when the boot fails before the client exists', async () => {
            createClientMock.mockRejectedValueOnce(new Error('no token'))

            const result = await initializer.initializeBot()

            expect(result.success).toBe(false)
            expect(releaseActiveLeaseMock).toHaveBeenCalled()
        })

        it('initializes bot successfully with default options', async () => {
            const result = await initializer.initializeBot()

            expect(result.success).toBe(true)
            expect(result.client).toBeDefined()
            expect(setupWebMusicHandlerMock).toHaveBeenCalledWith(result.client)
            expect(infoLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Bot initialization completed successfully',
                }),
            )
            expect(heartbeatServiceStartMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    serviceName: 'bot',
                    isReady: expect.any(Function),
                }),
            )
        })

        it('isReady callback passed to startHeartbeat reflects the client gateway state', async () => {
            const isReadyMock = jest.fn().mockReturnValue(true)
            createClientMock.mockResolvedValue({
                removeAllListeners: jest.fn(),
                destroy: jest.fn().mockResolvedValue(undefined),
                player: undefined,
                isReady: isReadyMock,
            } as unknown as CustomClient)

            await initializer.initializeBot()

            const options = heartbeatServiceStartMock.mock.calls[0][0] as {
                isReady: () => boolean
            }
            expect(options.isReady()).toBe(true)
            expect(isReadyMock).toHaveBeenCalled()

            isReadyMock.mockReturnValue(false)
            expect(options.isReady()).toBe(false)
        })

        it('starts the watchdog scan that re-arms a session stalled mid-track', async () => {
            const queueA = { guild: { id: 'a' } }
            createPlayerMock.mockResolvedValue({
                nodes: {
                    get: (guildId: string) =>
                        guildId === 'a' ? queueA : undefined,
                },
            })
            await initializer.initializeBot()

            expect(musicWatchdogStartPeriodicScanMock).toHaveBeenCalledTimes(1)
            const getQueue = musicWatchdogStartPeriodicScanMock.mock
                .calls[0][0] as (guildId: string) => unknown
            expect(getQueue('a')).toBe(queueA)
            expect(getQueue('b')).toBeNull()
        })

        it('starts the live sessions log and the panel snapshot with the same sources', async () => {
            await initializer.initializeBot()

            expect(startActiveSessionsReportMock).toHaveBeenCalledTimes(1)
            const sources = startActiveSessionsReportMock.mock.calls[0][0]
            expect(typeof sources.guilds).toBe('function')
            expect(typeof sources.queues).toBe('function')
            expect(startLiveSessionsPublisherMock).toHaveBeenCalledWith(sources)
        })

        it('returns cached client if already initialized', async () => {
            const firstResult = await initializer.initializeBot()
            jest.clearAllMocks()

            const secondResult = await initializer.initializeBot()

            expect(firstResult.client).toBe(secondResult.client)
            expect(createClientMock).not.toHaveBeenCalled()
            expect(infoLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('already initialized'),
                }),
            )
        })

        it('continues startup in degraded mode when redis connection fails', async () => {
            redisClientConnectMock.mockResolvedValue(false)

            const result = await initializer.initializeBot()

            expect(result.success).toBe(true)
            expect(result.client).toBeDefined()
            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining(
                        'Redis unavailable at startup',
                    ),
                }),
            )
            expect(infoLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Bot initialization completed successfully',
                }),
            )
        })

        it('returns error result when client creation fails', async () => {
            createClientMock.mockRejectedValue(
                new Error('Client creation failed'),
            )

            const result = await initializer.initializeBot()

            expect(result.success).toBe(false)
            expect(result.error).toBe('Failed to create Discord client')
        })

        it('returns error result when provider health init fails', async () => {
            initProviderHealthMock.mockRejectedValue(
                new Error('Provider health failed'),
            )

            const result = await initializer.initializeBot()

            expect(result.success).toBe(false)
            expect(result.error).toBeDefined()
        })

        it('tears down client when initialization fails after client creation', async () => {
            const mockClientInstance = {
                removeAllListeners: jest.fn(),
                destroy: jest.fn().mockResolvedValue(undefined),
                player: undefined,
            } as unknown as CustomClient
            createClientMock.mockResolvedValue(mockClientInstance)
            setCommandsMock.mockRejectedValue(
                new Error('Commands setup failed'),
            )

            const result = await initializer.initializeBot()

            expect(result.success).toBe(false)
            expect(result.error).toBeDefined()

            // Verify the client was destroyed
            expect(mockClientInstance.removeAllListeners).toHaveBeenCalled()
            expect(mockClientInstance.destroy).toHaveBeenCalled()

            // Verify state was reset after shutdown
            expect(initializer.isBotInitialized()).toBe(false)
            expect(initializer.getClient()).toBeNull()
        })

        it('tears down metrics server when initialization fails after client creation', async () => {
            setCommandsMock.mockRejectedValue(
                new Error('Commands setup failed'),
            )

            const result = await initializer.initializeBot()

            expect(result.success).toBe(false)

            // Verify stopMetricsServer was called during cleanup
            expect(stopMetricsServerMock).toHaveBeenCalled()
        })

        it('stops music watchdog when initialization fails after client creation', async () => {
            const mockClientInstance = {
                removeAllListeners: jest.fn(),
                destroy: jest.fn().mockResolvedValue(undefined),
                player: undefined,
            } as unknown as CustomClient
            createClientMock.mockResolvedValue(mockClientInstance)
            setCommandsMock.mockRejectedValue(
                new Error('Commands setup failed'),
            )

            const result = await initializer.initializeBot()

            expect(result.success).toBe(false)

            // Verify music watchdog monitor was stopped during cleanup
            expect(musicWatchdogStopMock).toHaveBeenCalled()
            // Verify client was destroyed after stopping watchdog
            expect(mockClientInstance.removeAllListeners).toHaveBeenCalled()
            expect(mockClientInstance.destroy).toHaveBeenCalled()
        })

        it('does not tear down if initialization fails before client creation', async () => {
            initProviderHealthMock.mockRejectedValue(
                new Error('Provider health failed'),
            )

            const result = await initializer.initializeBot()

            expect(result.success).toBe(false)

            // Verify client teardown was not called (no client was created yet)
            expect(createClientMock).not.toHaveBeenCalled()
            expect(initializer.getClient()).toBeNull()
        })

        it('initializes bot state with correct flags', async () => {
            const result = await initializer.initializeBot()
            expect(result.success).toBe(true)

            const state = initializer.getState()
            expect(state.isInitialized).toBe(true)
            expect(state.isConnected).toBe(true)
            expect(state.isReady).toBe(true)
            expect(state.startTime).toBeDefined()
        })

        it('sets isInitialized flag correctly', async () => {
            expect(initializer.isBotInitialized()).toBe(false)

            const result = await initializer.initializeBot()
            expect(result.success).toBe(true)

            expect(initializer.isBotInitialized()).toBe(true)
        })

        it('returns client from getClient after initialization', async () => {
            expect(initializer.getClient()).toBeNull()

            const result = await initializer.initializeBot()
            expect(result.success).toBe(true)

            expect(initializer.getClient()).toBeDefined()
        })
    })

    describe('command event buffer lifecycle', () => {
        it('re-arms the buffer on init and flushes it after client.destroy on shutdown', async () => {
            const buffer = jest.requireMock(
                '../../utils/monitoring/commandEventBuffer',
            ) as {
                startCommandEventBuffer: jest.Mock
                stopCommandEventBuffer: jest.Mock
            }
            buffer.startCommandEventBuffer.mockClear()
            buffer.stopCommandEventBuffer.mockClear()

            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)
            expect(buffer.startCommandEventBuffer).toHaveBeenCalledTimes(1)

            const client = initializer.getClient()
            await initializer.shutdown()

            const destroyOrder = (client?.destroy as jest.Mock).mock
                .invocationCallOrder[0]
            const stopOrder =
                buffer.stopCommandEventBuffer.mock.invocationCallOrder[0]
            expect(destroyOrder).toBeLessThan(stopOrder)
        })
    })

    describe('shutdown', () => {
        it('cleans up client and resets state', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)

            const client = initializer.getClient()

            await initializer.shutdown()

            expect(client?.removeAllListeners).toHaveBeenCalled()
            expect(client?.destroy).toHaveBeenCalled()
            expect(initializer.getClient()).toBeNull()
            expect(initializer.isBotInitialized()).toBe(false)
        })

        it('starts snapshot autosave over the player queues (#3151)', async () => {
            const queueA = { guild: { id: 'a' } }
            createPlayerMock.mockResolvedValue({
                nodes: { cache: new Map([['a', queueA]]) },
            })
            await initializer.initializeBot()

            expect(startAutosaveMock).toHaveBeenCalledTimes(1)
            const listQueues = startAutosaveMock.mock
                .calls[0][0] as () => Iterable<unknown>
            expect(Array.from(listQueues())).toEqual([queueA])
        })

        it('lists no queues for autosave when the player has no node cache', async () => {
            createPlayerMock.mockResolvedValue({})
            await initializer.initializeBot()

            const listQueues = startAutosaveMock.mock
                .calls[0][0] as () => Iterable<unknown>
            expect(Array.from(listQueues())).toEqual([])
        })

        it('awaits a snapshot save for every queue before client.destroy()', async () => {
            const queueA = { guild: { id: 'a' } }
            const queueB = { guild: { id: 'b' } }
            let resolveB: () => void = () => {}
            saveSnapshotMock.mockImplementation((q: unknown) =>
                q === queueB
                    ? new Promise<void>((r) => {
                          resolveB = r
                      })
                    : Promise.resolve(),
            )
            createPlayerMock.mockResolvedValue({
                nodes: {
                    cache: new Map([
                        ['a', queueA],
                        ['b', queueB],
                    ]),
                },
            })
            await initializer.initializeBot()
            const client = initializer.getClient()
            const done = initializer.shutdown()
            await new Promise((r) => setImmediate(r))
            expect(saveSnapshotMock).toHaveBeenCalledTimes(2)
            expect(client?.destroy).not.toHaveBeenCalled()
            expect(freezeSnapshotsMock).not.toHaveBeenCalled()
            resolveB()
            await done
            expect(client?.destroy).toHaveBeenCalled()
            // Frozen before the voice teardown, whose handlers would save
            // every queue again at position 0.
            expect(
                freezeSnapshotsMock.mock.invocationCallOrder[0],
            ).toBeLessThan(
                (client?.destroy as jest.Mock).mock.invocationCallOrder[0],
            )
        })

        it('does not hang shutdown when a snapshot save never settles', async () => {
            jest.useFakeTimers()
            try {
                saveSnapshotMock.mockReturnValue(new Promise(() => {}))
                createPlayerMock.mockResolvedValue({
                    nodes: { cache: new Map([['a', { guild: { id: 'a' } }]]) },
                })
                await initializer.initializeBot()
                const client = initializer.getClient()
                const done = initializer.shutdown()
                await jest.advanceTimersByTimeAsync(10_000)
                await done
                expect(client?.destroy).toHaveBeenCalled()
            } finally {
                jest.useRealTimers()
            }
        })

        it('resets bot state after shutdown', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)

            let state = initializer.getState()
            expect(state.isInitialized).toBe(true)

            await initializer.shutdown()

            state = initializer.getState()
            expect(state.isInitialized).toBe(false)
            expect(state.isConnected).toBe(false)
            expect(state.isReady).toBe(false)
        })

        it('still clears client and state when destroy() throws', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)

            const client = initializer.getClient()
            ;(client?.destroy as jest.Mock).mockRejectedValueOnce(
                new Error('destroy failed'),
            )

            await initializer.shutdown()

            // A failed destroy must not leave stale state that blocks re-init.
            expect(initializer.getClient()).toBeNull()
            expect(initializer.isBotInitialized()).toBe(false)
            expect(initializer.getState().isInitialized).toBe(false)
        })

        it('silently succeeds when shutdown called with no client', async () => {
            expect(() => initializer.shutdown()).not.toThrow()
        })

        it('calls removeAllListeners before destroy', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)

            const client = initializer.getClient()
            const removeAllListenersMock =
                client?.removeAllListeners as jest.Mock
            const destroyMock = client?.destroy as jest.Mock

            await initializer.shutdown()

            expect(
                removeAllListenersMock.mock.invocationCallOrder[0],
            ).toBeLessThan(destroyMock.mock.invocationCallOrder[0])
        })

        it('sets client to null after destroy', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)

            expect(initializer.getClient()).not.toBeNull()

            await initializer.shutdown()

            expect(initializer.getClient()).toBeNull()
        })

        it('allows multiple shutdown calls safely', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)

            await initializer.shutdown()
            await initializer.shutdown()

            expect(initializer.getClient()).toBeNull()
        })
    })

    describe('shutdown — timer & scheduler cleanup', () => {
        it('stops every long-lived timer and scheduler', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)

            await initializer.shutdown()

            expect(stopWebMusicHandlerMock).toHaveBeenCalled()
            expect(birthdaySchedulerStopMock).toHaveBeenCalled()
            expect(recapSchedulerStopMock).toHaveBeenCalled()
            expect(playProbeStopMock).toHaveBeenCalled()
            expect(modDigestSchedulerStopMock).toHaveBeenCalled()
            expect(aiDevToolkitStopMock).toHaveBeenCalled()
            expect(dependencyCheckStopMock).toHaveBeenCalled()
            expect(weeklyDigestStopMock).toHaveBeenCalled()
            expect(heartbeatServiceStopMock).toHaveBeenCalled()
            expect(stopTwitchServiceMock).toHaveBeenCalled()
            expect(musicWatchdogStopMock).toHaveBeenCalled()
            expect(musicWatchdogStopPeriodicScanMock).toHaveBeenCalled()
            expect(stopMetricsServerMock).toHaveBeenCalled()
        })

        // Each stop is wrapped in its own try/catch so a single failure can't abort
        // the rest of teardown. Drive each throw and assert: error is logged AND the
        // client is still torn down (shutdown ran to completion).
        const failingStops: Array<[string, jest.Mock]> = [
            ['stopWebMusicHandler', stopWebMusicHandlerMock],
            ['birthdayScheduler.stop', birthdaySchedulerStopMock],
            ['recapScheduler.stop', recapSchedulerStopMock],
            ['modDigestSchedulerService.stop', modDigestSchedulerStopMock],
            ['aiDevToolkitService.stop', aiDevToolkitStopMock],
            ['dependencyCheckService.stop', dependencyCheckStopMock],
            ['weeklyDigestService.stop', weeklyDigestStopMock],
            ['heartbeatService.stop', heartbeatServiceStopMock],
            ['stopTwitchService', stopTwitchServiceMock],
            ['stopOrphanSessionMonitor', musicWatchdogStopMock],
            ['stopPeriodicScan', musicWatchdogStopPeriodicScanMock],
            ['stopAutosave', stopAutosaveMock],
        ]

        it.each(failingStops)(
            'continues shutdown when %s throws',
            async (_label, mockFn) => {
                const initResult = await initializer.initializeBot()
                expect(initResult.success).toBe(true)

                const client = initializer.getClient()
                mockFn.mockImplementationOnce(() => {
                    throw new Error('stop failed')
                })

                await initializer.shutdown()

                // The failure was caught and logged...
                expect(errorLogMock).toHaveBeenCalled()
                // ...and teardown still completed.
                expect(client?.destroy).toHaveBeenCalled()
                expect(initializer.getClient()).toBeNull()
                expect(initializer.isBotInitialized()).toBe(false)
            },
        )

        it('runs the stop steps in the original order', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)
            const client = initializer.getClient()

            const stopCommandEventBufferMock = (
                jest.requireMock(
                    '../../utils/monitoring/commandEventBuffer',
                ) as { stopCommandEventBuffer: jest.Mock }
            ).stopCommandEventBuffer
            stopCommandEventBufferMock.mockClear()

            const stop = (m: object) =>
                jest.spyOn(m as { stop: () => void }, 'stop') as jest.Mock
            const supportStop = stop(supportSessionScheduler)
            const reminderStop = stop(reminderScheduler)
            const giveawayStop = stop(giveawayScheduler)
            const topggStop = stop(topggStatsScheduler)
            const channelPurgeStop = stop(channelPurgeScheduler)
            const dataRetentionStop = stop(dataRetentionScheduler)

            await initializer.shutdown()

            const order = (m: jest.Mock) => m.mock.invocationCallOrder[0]
            const expectedOrder: Array<[string, jest.Mock]> = [
                ['presence rotation', stopPresenceRotationMock],
                ['web music handler', stopWebMusicHandlerMock],
                ['birthday scheduler', birthdaySchedulerStopMock],
                ['recap scheduler', recapSchedulerStopMock],
                ['support session scheduler', supportStop],
                ['reminder scheduler', reminderStop],
                ['giveaway scheduler', giveawayStop],
                ['top.gg stats scheduler', topggStop],
                ['mod digest scheduler', modDigestSchedulerStopMock],
                ['channel purge scheduler', channelPurgeStop],
                ['data retention scheduler', dataRetentionStop],
                ['ai dev toolkit', aiDevToolkitStopMock],
                ['dependency check', dependencyCheckStopMock],
                [
                    'criativaria live notifications',
                    criativariaLiveNotifStopMock,
                ],
                ['weekly digest', weeklyDigestStopMock],
                ['heartbeat', heartbeatServiceStopMock],
                ['twitch', stopTwitchServiceMock],
                ['batch job worker', stopBatchJobWorkerMock],
                ['rss bridge', stopRssBridgeServiceMock],
                ['watchdog orphan monitor', musicWatchdogStopMock],
                ['watchdog periodic scan', musicWatchdogStopPeriodicScanMock],
                ['snapshot autosave', stopAutosaveMock],
                ['client destroy', client?.destroy as jest.Mock],
                ['command event buffer', stopCommandEventBufferMock],
                ['metrics server', stopMetricsServerMock],
            ]
            for (const [label, mock] of expectedOrder) {
                expect({ label, calls: mock.mock.calls.length }).toEqual({
                    label,
                    calls: 1,
                })
            }
            const labelsByCallOrder = [...expectedOrder]
                .sort((x, y) => order(x[1]) - order(y[1]))
                .map(([label]) => label)
            expect(labelsByCallOrder).toEqual(expectedOrder.map(([l]) => l))
        })

        it('still stops metrics server when a scheduler throws', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)

            birthdaySchedulerStopMock.mockImplementationOnce(() => {
                throw new Error('boom')
            })

            await initializer.shutdown()

            expect(stopMetricsServerMock).toHaveBeenCalled()
        })
    })

    describe('getClient', () => {
        it('returns null before initialization', () => {
            expect(initializer.getClient()).toBeNull()
        })

        it('returns client after initialization', async () => {
            const result = await initializer.initializeBot()
            expect(result.success).toBe(true)

            const client = initializer.getClient()

            expect(client).not.toBeNull()
            expect(client?.destroy).toBeDefined()
        })
    })

    describe('getState', () => {
        it('returns default state before initialization', () => {
            const state = initializer.getState()

            expect(state.isInitialized).toBe(false)
            expect(state.isConnected).toBe(false)
            expect(state.isReady).toBe(false)
        })

        it('returns copy of state not reference', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)

            const state1 = initializer.getState()
            const state2 = initializer.getState()

            expect(state1).toEqual(state2)
            expect(state1).not.toBe(state2)
        })
    })

    describe('isBotInitialized', () => {
        it('returns false before initialization', () => {
            expect(initializer.isBotInitialized()).toBe(false)
        })

        it('returns true after successful initialization', async () => {
            const result = await initializer.initializeBot()
            expect(result.success).toBe(true)

            expect(initializer.isBotInitialized()).toBe(true)
        })

        it('returns false after shutdown', async () => {
            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)

            await initializer.shutdown()

            expect(initializer.isBotInitialized()).toBe(false)
        })
    })

    describe('integration: player startup', () => {
        it('initializes bot with player successfully', async () => {
            const mockPlayer = { type: 'player' }
            createPlayerMock.mockResolvedValue(mockPlayer)

            const result = await initializer.initializeBot()
            expect(result.success).toBe(true)
            expect(result.client).toBeDefined()
        })
    })

    describe('integration: full lifecycle', () => {
        it('completes full init-shutdown cycle', async () => {
            expect(initializer.isBotInitialized()).toBe(false)

            const initResult = await initializer.initializeBot()
            expect(initResult.success).toBe(true)
            expect(initializer.isBotInitialized()).toBe(true)

            await initializer.shutdown()
            expect(initializer.isBotInitialized()).toBe(false)
            expect(initializer.getClient()).toBeNull()
        })
    })
})
