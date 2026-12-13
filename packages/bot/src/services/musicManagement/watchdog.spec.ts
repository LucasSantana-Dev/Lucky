import type { GuildQueue, Player } from 'discord-player'
import { ChannelType } from 'discord.js'
import { setReplenishSuppressed } from './replenishSuppressionStore'
import { MusicWatchdogService } from './watchdog'
import { runBridgeStreamOnce } from '../../handlers/player/bridgeStreamsInFlight'
import {
    markGuildHandedOut,
    markGuildReceived,
    resetGuildHandoverStateForTests,
} from '../handover/guildHandoverState'
import { setStandby } from '../handover/handoverState'
import {
    markRefillStarted,
    resetRefillInFlight,
} from '../musicRecommendation/autoplay/refillInFlight'

// The real module reads guild settings from Postgres.
jest.mock('./queueLeaveOptions', () => {
    const options = {
        leaveOnEmpty: true,
        leaveOnEmptyCooldown: 30_000,
        leaveOnEnd: true,
        leaveOnEndCooldown: 300_000,
    }
    return {
        QUEUE_LEAVE_OPTIONS: options,
        queueLeaveOptionsFor: async () => options,
    }
})

// --- mocks ---

const listGuildIdsMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    infoLog: jest.fn(),
}))

const getSnapshotMock = jest.fn()
const restoreSnapshotMock = jest.fn()
const deleteSnapshotMock = jest.fn()

jest.mock('../../services/musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        listGuildIds: (...args: unknown[]) => listGuildIdsMock(...args),
        getSnapshot: (...args: unknown[]) => getSnapshotMock(...args),
        restoreSnapshot: (...args: unknown[]) => restoreSnapshotMock(...args),
        deleteSnapshot: (...args: unknown[]) => deleteSnapshotMock(...args),
    },
}))

describe('MusicWatchdogService', () => {
    beforeEach(() => {
        jest.useFakeTimers()
    })

    it('attempts recovery when queue is stalled', async () => {
        const connection = {
            state: { status: 'disconnected' },
            rejoin: jest.fn(() => {
                connection.state.status = 'ready'
            }),
        }
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({ timeoutMs: 1_000 })
        const queue = {
            guild: { id: 'guild-1' },
            currentTrack: { title: 'Song', url: 'https://example.com/song' },
            connection,
            node: {
                isPlaying: () => false,
                isPaused: () => false,
                play,
            },
            tracks: { size: 0 },
        } as unknown as GuildQueue

        service.arm(queue)
        await jest.advanceTimersByTimeAsync(1_100)

        expect(connection.rejoin).toHaveBeenCalledTimes(1)
        expect(play).toHaveBeenCalledTimes(1)
        expect(play).toHaveBeenCalledWith(queue.currentTrack, { queue: false })
        expect(service.getGuildState('guild-1')).toEqual(
            expect.objectContaining({
                lastRecoveryAction: 'requeue_current',
            }),
        )
    })

    it('does not recover when queue is healthy and playing', async () => {
        const rejoin = jest.fn()
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({ timeoutMs: 1_000 })
        const queue = {
            guild: { id: 'guild-2' },
            currentTrack: { title: 'Song', url: 'https://example.com/song' },
            connection: { state: { status: 'ready' }, rejoin },
            node: {
                isPlaying: () => true,
                play,
            },
            tracks: { size: 3 },
        } as unknown as GuildQueue

        service.arm(queue)
        await jest.advanceTimersByTimeAsync(1_100)

        expect(rejoin).not.toHaveBeenCalled()
        expect(play).not.toHaveBeenCalled()
    })

    it('clearIntentionalStop clears a flag set by markIntentionalStop (#2246)', () => {
        const service = new MusicWatchdogService()

        service.markIntentionalStop('guild-3')
        expect(service.isIntentionalStop('guild-3')).toBe(true)

        service.clearIntentionalStop('guild-3')
        expect(service.isIntentionalStop('guild-3')).toBe(false)
    })

    it('clearIntentionalStop is a no-op when no flag is set', () => {
        const service = new MusicWatchdogService()

        expect(() => service.clearIntentionalStop('guild-4')).not.toThrow()
        expect(service.isIntentionalStop('guild-4')).toBe(false)
    })
})

describe('MusicWatchdogService — orphan session monitor', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        listGuildIdsMock.mockResolvedValue([])
        getSnapshotMock.mockResolvedValue(null)
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 1,
            sessionSnapshotId: 'snapshot-1',
        })
        deleteSnapshotMock.mockResolvedValue(undefined)
    })

    it('startOrphanSessionMonitor starts interval and calls scanOrphanSessions', async () => {
        const service = new MusicWatchdogService()
        const scanSpy = jest
            .spyOn(service, 'scanOrphanSessions')
            .mockResolvedValue(undefined)

        const player = {} as unknown as Player
        service.startOrphanSessionMonitor(player, 60_000)

        await jest.advanceTimersByTimeAsync(60_000)
        expect(scanSpy).toHaveBeenCalledTimes(1)

        await jest.advanceTimersByTimeAsync(60_000)
        expect(scanSpy).toHaveBeenCalledTimes(2)

        service.stopOrphanSessionMonitor()
    })

    it('skips an orphan scan tick while the previous scan is still running (#2986)', async () => {
        const service = new MusicWatchdogService()
        let finish: () => void = () => {}
        const scanSpy = jest
            .spyOn(service, 'scanOrphanSessions')
            .mockReturnValue(
                new Promise<void>((resolve) => {
                    finish = resolve
                }),
            )

        service.startOrphanSessionMonitor({} as unknown as Player, 60_000)
        await jest.advanceTimersByTimeAsync(180_000)
        expect(scanSpy).toHaveBeenCalledTimes(1)

        finish()
        await jest.advanceTimersByTimeAsync(60_000)
        expect(scanSpy).toHaveBeenCalledTimes(2)

        service.stopOrphanSessionMonitor()
    })

    it('skips a periodic scan tick while the previous scan is still running (#2986)', async () => {
        const service = new MusicWatchdogService()
        let finish: () => void = () => {}
        const scanSpy = jest
            .spyOn(service, 'scanOrphanedSessions')
            .mockReturnValue(
                new Promise<string[]>((resolve) => {
                    finish = () => resolve([])
                }),
            )

        service.startPeriodicScan(() => null)
        await jest.advanceTimersByTimeAsync(10 * 60_000)
        expect(scanSpy).toHaveBeenCalledTimes(1)

        finish()
        await jest.advanceTimersByTimeAsync(10 * 60_000)
        expect(scanSpy.mock.calls.length).toBeGreaterThanOrEqual(2)

        service.stopPeriodicScan()
    })

    it('scanOrphanSessions skips guild when snapshot is missing', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-99'])
        getSnapshotMock.mockResolvedValue(null)

        const nodes = { get: jest.fn().mockReturnValue(null) }
        const player = { nodes } as unknown as Player

        const service = new MusicWatchdogService()
        await service.scanOrphanSessions(player)

        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    it('scanOrphanSessions skips guild when snapshot is stale (>30 min)', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-stale'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 31 * 60 * 1_000,
            voiceChannelId: 'vc-1',
            tracks: [],
        })

        const nodes = { get: jest.fn().mockReturnValue(null) }
        const player = { nodes } as unknown as Player

        const service = new MusicWatchdogService()
        await service.scanOrphanSessions(player)

        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    it('scanOrphanSessions skips guild when queue is already playing', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-playing'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })

        const existingQueue = { node: { isPlaying: () => true } }
        const nodes = { get: jest.fn().mockReturnValue(existingQueue) }
        const player = { nodes } as unknown as Player

        const service = new MusicWatchdogService()
        await service.scanOrphanSessions(player)

        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    // #3071: between two tracks isPlaying() is false while the next stream
    // resolves; the scan must not restore into, or clear, a live session.
    it.each([
        ['a current track', { title: 'Next' }, 0],
        ['queued tracks', null, 2],
    ])(
        'scanOrphanSessions leaves a connected queue with %s alone',
        async (_label, currentTrack, queued) => {
            listGuildIdsMock.mockResolvedValue(['guild-gap'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 4_000,
                voiceChannelId: 'vc-1',
                tracks: [{ title: 'Song', url: 'https://example.com/song' }],
            })

            const existingQueue = {
                node: { isPlaying: () => false },
                connection: {},
                currentTrack,
                tracks: { size: queued },
            }
            const voiceChannel = {
                type: ChannelType.GuildVoice,
                members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
            }
            const guild = {
                channels: {
                    cache: { get: jest.fn().mockReturnValue(voiceChannel) },
                },
            }
            const nodes = {
                get: jest.fn().mockReturnValue(existingQueue),
                create: jest.fn(),
            }
            const client = {
                guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
            }
            const player = { nodes, client } as unknown as Player

            const service = new MusicWatchdogService()
            await service.scanOrphanSessions(player)

            expect(restoreSnapshotMock).not.toHaveBeenCalled()
            expect(deleteSnapshotMock).not.toHaveBeenCalled()
        },
    )

    // NININI, 8/12: between autoplay tracks the queue is empty while the
    // refill searches. Restoring into it found nothing and cleared the
    // snapshot, and the session ended.
    it('scanOrphanSessions leaves an empty queue alone while its autoplay refill runs', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-refill'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 4_000,
            voiceChannelId: 'vc-1',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })
        const existingQueue = {
            node: { isPlaying: () => false },
            connection: {},
            currentTrack: null,
            tracks: { size: 0 },
        }
        const nodes = {
            get: jest.fn().mockReturnValue(existingQueue),
            create: jest.fn(),
        }
        const player = { nodes, client: {} } as unknown as Player
        markRefillStarted('guild-refill')
        try {
            const service = new MusicWatchdogService()
            await service.scanOrphanSessions(player)
        } finally {
            resetRefillInFlight()
        }

        expect(getSnapshotMock).not.toHaveBeenCalled()
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
        expect(deleteSnapshotMock).not.toHaveBeenCalled()
    })

    it('scanOrphanSessions skips guild when voice channel has no non-bot members', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-empty'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-empty',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })

        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 0 }) },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const nodes = { get: jest.fn().mockReturnValue(null) }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        const service = new MusicWatchdogService()
        await service.scanOrphanSessions(player)

        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    it('scanOrphanSessions recovers orphan session when all conditions met', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-recover'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-active',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 1,
            sessionSnapshotId: 'snapshot-recover',
        })

        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const queue = {
            setRepeatMode: jest.fn(),
            connect: jest.fn().mockResolvedValue(undefined),
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const nodes = {
            get: jest.fn().mockReturnValue(null),
            create: jest.fn().mockReturnValue(queue),
        }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        const service = new MusicWatchdogService()
        await service.scanOrphanSessions(player)

        expect(nodes.create).toHaveBeenCalledWith(
            guild,
            expect.objectContaining({ leaveOnEndCooldown: 300_000 }),
        )
        expect(queue.connect).toHaveBeenCalledWith(voiceChannel)
        // A queue created here has no current track of its own: the
        // snapshot's is where the session was cut, so it is restored.
        expect(restoreSnapshotMock).toHaveBeenCalledWith(queue, undefined, {
            skipCurrentTrack: false,
            keepAutoplay: false,
            signal: expect.any(AbortSignal),
        })
        expect(service.getGuildState('guild-recover')).toEqual(
            expect.objectContaining({ lastRecoveryAction: 'rejoin' }),
        )
    })

    it('reuses existing queue during orphan recovery and avoids creating a new queue', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-existing'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-existing',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 1,
            sessionSnapshotId: 'snapshot-existing',
        })

        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const existingQueue = {
            node: { isPlaying: () => false },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const nodes = {
            get: jest.fn().mockReturnValue(existingQueue),
            create: jest.fn(),
        }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        const service = new MusicWatchdogService()
        await service.scanOrphanSessions(player)

        expect(nodes.create).not.toHaveBeenCalled()
        expect(restoreSnapshotMock).toHaveBeenCalledWith(
            existingQueue,
            undefined,
            {
                skipCurrentTrack: true,
                keepAutoplay: true,
                signal: expect.any(AbortSignal),
            },
        )
    })

    it('clears snapshot and marks failed when restore yields no tracks', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-empty-restore'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-active',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 0,
            sessionSnapshotId: null,
        })

        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const queue = {
            setRepeatMode: jest.fn(),
            connect: jest.fn().mockResolvedValue(undefined),
            delete: jest.fn(),
            connection: {},
            currentTrack: null,
            tracks: { size: 0 },
            node: { isPlaying: () => false },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const nodes = {
            get: jest.fn().mockReturnValue(null),
            create: jest.fn().mockReturnValue(queue),
        }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        const service = new MusicWatchdogService()
        await service.scanOrphanSessions(player)

        expect(deleteSnapshotMock).toHaveBeenCalledWith('guild-empty-restore')
        // The queue this scan connected has nothing to play: it leaves
        // instead of sitting silent in the channel.
        expect(queue.delete).toHaveBeenCalled()
        expect(service.getGuildState('guild-empty-restore')).toEqual(
            expect.objectContaining({
                lastRecoveryAction: 'failed',
                lastRecoveryDetail: 'snapshot_restore_empty',
            }),
        )
    })

    it('keeps a created queue that /play filled while the snapshot was deleted', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-play-race'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-active',
        })
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 0,
            sessionSnapshotId: null,
        })
        const queue = {
            setRepeatMode: jest.fn(),
            connect: jest.fn().mockResolvedValue(undefined),
            delete: jest.fn(),
            connection: {},
            currentTrack: null as unknown,
            tracks: { size: 0 },
            node: { isPlaying: () => false },
        }
        deleteSnapshotMock.mockImplementationOnce(async () => {
            queue.currentTrack = { title: 'Requested meanwhile' }
        })
        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const nodes = {
            get: jest.fn().mockReturnValue(null),
            create: jest.fn().mockReturnValue(queue),
        }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        await new MusicWatchdogService().scanOrphanSessions(player)

        expect(deleteSnapshotMock).toHaveBeenCalledWith('guild-play-race')
        expect(queue.delete).not.toHaveBeenCalled()
    })

    it('keeps the snapshot when the connection handler restored the session first', async () => {
        // connect() fires the connection handler's own restore. When it fills
        // the queue first, this scan's restore finds tracks and returns 0:
        // that is a recovered session, not an empty snapshot.
        listGuildIdsMock.mockResolvedValue(['guild-raced'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-active',
        })
        const queue = {
            setRepeatMode: jest.fn(),
            connect: jest.fn(async () => {
                // The connection handler's restore fills the queue first.
                queue.currentTrack = { title: 'Restored by the handler' }
            }),
            delete: jest.fn(),
            connection: {},
            currentTrack: null as unknown,
            tracks: { size: 0 },
            node: { isPlaying: () => false },
        }
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 0,
            sessionSnapshotId: null,
        })
        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const nodes = {
            get: jest.fn().mockReturnValue(null),
            create: jest.fn().mockReturnValue(queue),
        }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        const service = new MusicWatchdogService()
        try {
            await service.scanOrphanSessions(player)
        } finally {
            restoreSnapshotMock.mockReset()
        }

        expect(deleteSnapshotMock).not.toHaveBeenCalledWith('guild-raced')
        expect(queue.delete).not.toHaveBeenCalled()
        expect(service.getGuildState('guild-raced')).toEqual(
            expect.objectContaining({ lastRecoveryAction: 'rejoin' }),
        )
    })

    it('scanOrphanSessions isolates errors per guild', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-err', 'guild-ok'])
        getSnapshotMock
            .mockRejectedValueOnce(new Error('Redis read error'))
            .mockResolvedValueOnce(null)

        const nodes = { get: jest.fn().mockReturnValue(null) }
        const player = { nodes } as unknown as Player

        const service = new MusicWatchdogService()
        // Should not throw even though first guild errors
        await expect(
            service.scanOrphanSessions(player),
        ).resolves.toBeUndefined()
    })

    it('scanOrphanSessions skips guild when intentional stop is set (#1949)', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-stopped'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })

        const nodes = { get: jest.fn().mockReturnValue(null) }
        const player = { nodes } as unknown as Player

        const service = new MusicWatchdogService()
        service.markIntentionalStop('guild-stopped')
        await service.scanOrphanSessions(player)

        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    it('scanOrphanSessions skips guild when replenish is suppressed (#1957/#1998)', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-suppressed'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })

        const nodes = { get: jest.fn().mockReturnValue(null) }
        const player = { nodes } as unknown as Player

        setReplenishSuppressed('guild-suppressed', 30_000)
        try {
            const service = new MusicWatchdogService()
            await service.scanOrphanSessions(player)

            expect(restoreSnapshotMock).not.toHaveBeenCalled()
        } finally {
            setReplenishSuppressed('guild-suppressed', 0)
        }
    })

    it('scanOrphanSessions skips guild when channel type is not GuildVoice', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-stage'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'stage-vc',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })

        const stageChannel = {
            type: ChannelType.GuildStageVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(stageChannel) },
            },
        }
        const nodes = { get: jest.fn().mockReturnValue(null) }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        const service = new MusicWatchdogService()
        await service.scanOrphanSessions(player)

        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    it('recoverOrphanSession aborts if intentional stop is set mid-flight before restore (#2311)', async () => {
        const guildId = 'guild-orphan-race'
        const service = new MusicWatchdogService()

        listGuildIdsMock.mockResolvedValue([guildId])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-orphan',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })

        // queue.connect marks the stop mid-flight, simulating a voice kick or
        // /stop command happening after the entry check but during connection
        // setup. That way the flag can only be caught by the re-check just
        // before restoreSnapshot, never by the entry check at the top of
        // recoverOrphanSession.
        const queue = {
            setRepeatMode: jest.fn(),
            delete: jest.fn(),
            connect: jest.fn().mockImplementation(async () => {
                // Mark the stop DURING connect, after entry check but before restore
                service.markIntentionalStop(guildId)
            }),
        }

        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const nodes = {
            get: jest.fn().mockReturnValue(null),
            create: jest.fn().mockReturnValue(queue),
        }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        // Start recovery WITHOUT flag set (so entry check passes)
        await service.scanOrphanSessions(player)

        // With the fix: connect() IS called (flag not set yet), but
        // restoreSnapshot IS NOT called (caught by the re-check before restore)
        expect(queue.connect).toHaveBeenCalled()
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
        // And the queue this scan created is torn down rather than left
        // registered for the guild, where the next scan would read it as live.
        expect(queue.delete).toHaveBeenCalled()
    })

    it('recoverOrphanSession aborts before connect and deletes the queue it made (#2311)', async () => {
        const guildId = 'guild-orphan-race-preconnect'
        const service = new MusicWatchdogService()

        listGuildIdsMock.mockResolvedValue([guildId])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-orphan',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })

        // setRepeatMode runs immediately after the queue is created and before
        // the pre-connect re-check, so marking the stop there exercises the
        // earlier of the two bail-outs — the one the mid-flight test above
        // never reaches, because that one only fires once connect is underway.
        const queue = {
            setRepeatMode: jest.fn().mockImplementation(() => {
                service.markIntentionalStop(guildId)
            }),
            delete: jest.fn(),
            connect: jest.fn(),
        }

        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const nodes = {
            get: jest.fn().mockReturnValue(null),
            create: jest.fn().mockReturnValue(queue),
        }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        await service.scanOrphanSessions(player)

        // Bailed out before connecting, and did not leave the created queue behind.
        expect(queue.connect).not.toHaveBeenCalled()
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
        expect(queue.delete).toHaveBeenCalled()
    })

    it('aborts the in-flight restoreSnapshot() signal when the stop lands during restoreSnapshot itself (#2335)', async () => {
        const guildId = 'guild-restore-own-async-race'
        const service = new MusicWatchdogService()

        listGuildIdsMock.mockResolvedValue([guildId])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-restore-race',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })

        // restoreSnapshot marks the stop from INSIDE its own mocked async
        // work, after both watchdog re-checks (before connect, before
        // restore) already passed. This is the exact gap #2335 reports: the
        // entry check and both #2311 re-checks all run before restoreSnapshot
        // is even called, so none of them can observe a stop that lands once
        // restoreSnapshot's own async work has started.
        let observedSignal: AbortSignal | undefined
        restoreSnapshotMock.mockImplementation(
            async (
                _queue: unknown,
                _user: unknown,
                options: { signal?: AbortSignal },
            ) => {
                observedSignal = options.signal
                service.markIntentionalStop(guildId)
                return { restoredCount: 0, sessionSnapshotId: null }
            },
        )

        const queue = {
            setRepeatMode: jest.fn(),
            delete: jest.fn(),
            connect: jest.fn().mockResolvedValue(undefined),
        }

        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const nodes = {
            get: jest.fn().mockReturnValue(null),
            create: jest.fn().mockReturnValue(queue),
        }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        await service.scanOrphanSessions(player)

        // markIntentionalStop() aborted the signal watchdog handed to
        // restoreSnapshot, so restoreSnapshot's own internal checks (tested
        // separately in sessionSnapshots.spec.ts) can observe the stop.
        expect(observedSignal?.aborted).toBe(true)
        // And watchdog tells the abort apart from a genuinely empty snapshot:
        // it tears the queue it created back down instead of marking this a
        // failed recovery.
        expect(queue.delete).toHaveBeenCalled()
    })

    it('markIntentionalStop aborts every controller registered for a guild, not just the most recently registered one (stale-lock overwrite regression)', async () => {
        const guildId = 'guild-controller-overwrite'
        const service = new MusicWatchdogService()

        listGuildIdsMock.mockResolvedValue([guildId])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-overwrite',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })

        // A restore that outlives the 30s stale-lock window while still in
        // flight can overlap with a second one for the same guild — the
        // first call's restoreSnapshot() hangs forever, the second resolves
        // immediately once it starts.
        const observedSignals: AbortSignal[] = []
        restoreSnapshotMock.mockImplementation(
            (
                _queue: unknown,
                _user: unknown,
                options: { signal?: AbortSignal },
            ) => {
                if (options.signal) observedSignals.push(options.signal)
                if (observedSignals.length === 1) {
                    return new Promise(() => {})
                }
                return Promise.resolve({
                    restoredCount: 1,
                    sessionSnapshotId: 'snap',
                })
            },
        )

        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const makeQueue = () => ({
            setRepeatMode: jest.fn(),
            delete: jest.fn(),
            connect: jest.fn().mockResolvedValue(undefined),
        })
        const queues = [makeQueue(), makeQueue()]
        let createCalls = 0
        const nodes = {
            get: jest.fn().mockReturnValue(null),
            create: jest.fn().mockImplementation(() => queues[createCalls++]),
        }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        // First recovery: its restoreSnapshot() call hangs.
        void service.scanOrphanSessions(player)
        // Let its stale-lock window fully elapse while still in flight.
        await jest.advanceTimersByTimeAsync(30_001)

        // Second recovery for the same guild now proceeds (lock went stale)
        // and registers its own controller for the same guildId.
        await service.scanOrphanSessions(player)

        expect(observedSignals).toHaveLength(2)
        // The second recovery already resolved and released its own
        // controller, so it is no longer registered — that is expected and
        // fine, it is not the one this test is protecting.
        expect(observedSignals[1].aborted).toBe(false)

        service.markIntentionalStop(guildId)

        // The FIRST controller — still pending, from the recovery whose lock
        // went stale — must still abort. With a single-controller-per-guild
        // map, registering the second controller would have silently
        // evicted the first one's entry, so this stop would never reach it.
        expect(observedSignals[0].aborted).toBe(true)
    })

    it('discards the created queue on an aborted restore even after the intentional-stop flag has auto-cleared (flag-vs-signal regression)', async () => {
        const guildId = 'guild-flag-autoclear'
        const service = new MusicWatchdogService({ timeoutMs: 100 })

        listGuildIdsMock.mockResolvedValue([guildId])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-autoclear',
            tracks: [{ title: 'Song', url: 'https://example.com/song' }],
        })

        let resolveRestore: (value: unknown) => void = () => {}
        restoreSnapshotMock.mockImplementation(() => {
            // Mark the stop from INSIDE restoreSnapshot's own mocked async
            // work, same as the mid-restore test above — never before entry.
            service.markIntentionalStop(guildId)
            return new Promise((resolve) => {
                resolveRestore = resolve
            })
        })

        const voiceChannel = {
            type: ChannelType.GuildVoice,
            members: { filter: jest.fn().mockReturnValue({ size: 2 }) },
        }
        const guild = {
            channels: {
                cache: { get: jest.fn().mockReturnValue(voiceChannel) },
            },
        }
        const queue = {
            setRepeatMode: jest.fn(),
            delete: jest.fn(),
            connect: jest.fn().mockResolvedValue(undefined),
        }
        const nodes = {
            get: jest.fn().mockReturnValue(null),
            create: jest.fn().mockReturnValue(queue),
        }
        const client = {
            guilds: { cache: { get: jest.fn().mockReturnValue(guild) } },
        }
        const player = { nodes, client } as unknown as Player

        const scanPromise = service.scanOrphanSessions(player)

        // Let the stop's auto-clear timer (timeoutMs + 10s = 10.1s) fully
        // elapse while restoreSnapshot is still pending, so the
        // intentional-stop flag is gone by the time the restore result
        // comes back.
        await jest.advanceTimersByTimeAsync(10_101)
        expect(service.isIntentionalStop(guildId)).toBe(false)

        resolveRestore({ restoredCount: 0, sessionSnapshotId: null })
        await scanPromise

        // Even with the flag gone, the aborted signal is still the source of
        // truth: the created queue must still be torn down, not treated as a
        // normal failed/empty recovery.
        expect(queue.delete).toHaveBeenCalled()
    })

    it('registerRecoveryController lets any caller register a controller that markIntentionalStop aborts, not just recoverOrphanSession (shared-registry regression)', async () => {
        const guildId = 'guild-shared-registry'
        const service = new MusicWatchdogService()

        // Simulates a caller OTHER than recoverOrphanSession — e.g. the
        // player's connection-lifecycle restore in lifecycleHandlers.ts —
        // registering its own restore attempt through the same public
        // registry recoverOrphanSession uses internally.
        const { controller, release } =
            service.registerRecoveryController(guildId)
        expect(controller.signal.aborted).toBe(false)

        // Mark the stop mid-flight, from inside the caller's own async work,
        // not before any entry guard.
        await Promise.resolve().then(() => {
            service.markIntentionalStop(guildId)
        })

        expect(controller.signal.aborted).toBe(true)
        release()
    })
})

describe('MusicWatchdogService — constructor env var parsing', () => {
    const originalEnv = process.env

    beforeEach(() => {
        process.env = { ...originalEnv }
    })

    afterEach(() => {
        process.env = originalEnv
    })

    it('uses default values when env vars are not set', () => {
        delete process.env.MUSIC_WATCHDOG_TIMEOUT_MS
        delete process.env.MUSIC_WATCHDOG_RECOVERY_WAIT_MS
        delete process.env.MUSIC_WATCHDOG_RECOVERY_POLL_MS
        delete process.env.MUSIC_WATCHDOG_SCAN_INTERVAL_MS

        const service = new MusicWatchdogService()
        const state = service.getGuildState('test')
        expect(state.timeoutMs).toBe(25_000)
    })

    it('reads timeout from env var when set', () => {
        process.env.MUSIC_WATCHDOG_TIMEOUT_MS = '10000'

        const service = new MusicWatchdogService()
        const state = service.getGuildState('test')
        expect(state.timeoutMs).toBe(10_000)
    })

    it('option overrides env var', () => {
        process.env.MUSIC_WATCHDOG_TIMEOUT_MS = '99999'

        const service = new MusicWatchdogService({ timeoutMs: 5_000 })
        const state = service.getGuildState('test')
        expect(state.timeoutMs).toBe(5_000)
    })
})

describe('MusicWatchdogService — checkAndRecover edge cases', () => {
    beforeEach(() => {
        jest.useFakeTimers()
    })

    it('returns failed when connection is not ready after second rejoin', async () => {
        const connection = {
            state: { status: 'disconnected' },
            rejoin: jest.fn(),
        }
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({
            timeoutMs: 100,
            recoveryWaitTimeoutMs: 50,
            recoveryPollIntervalMs: 10,
        })
        const queue = {
            guild: { id: 'guild-fail-rejoin' },
            currentTrack: { title: 'Song', url: 'https://example.com/song' },
            connection,
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 0 },
        } as unknown as GuildQueue

        const recoveryPromise = service.checkAndRecover(queue)
        await jest.runAllTimersAsync()
        const action = await recoveryPromise

        expect(action).toBe('failed')
        expect(connection.rejoin).toHaveBeenCalledTimes(2)
        expect(play).not.toHaveBeenCalled()
        expect(service.getGuildState('guild-fail-rejoin')).toMatchObject({
            lastRecoveryAction: 'failed',
            lastRecoveryDetail: 'connection_not_ready_after_rejoin_retry',
        })
    })

    it('does not call play() when there is no voice connection (#2976)', async () => {
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({
            timeoutMs: 100,
            recoveryWaitTimeoutMs: 50,
            recoveryPollIntervalMs: 10,
        })
        const queue = {
            guild: { id: 'guild-no-conn' },
            currentTrack: { title: 'Song', url: 'https://example.com/song' },
            connection: null,
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 0 },
        } as unknown as GuildQueue

        const pending = service.checkAndRecover(queue)
        await jest.advanceTimersByTimeAsync(500)
        const result = await pending

        expect(result).toBe('failed')
        expect(play).not.toHaveBeenCalled()
    })

    it('does not call play() when nothing is current and the queue is empty (#2976)', async () => {
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const queue = {
            guild: { id: 'guild-empty' },
            currentTrack: null,
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 0 },
        } as unknown as GuildQueue

        const result = await service.checkAndRecover(queue)

        expect(result).toBe('none')
        expect(play).not.toHaveBeenCalled()
    })

    it('replays the stalled track, not the next queued one (#2976)', async () => {
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const current = { title: 'Stalled', url: 'https://example.com/s' }
        const queue = {
            guild: { id: 'guild-replay' },
            currentTrack: current,
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 3 },
        } as unknown as GuildQueue

        await service.checkAndRecover(queue)

        expect(play).toHaveBeenCalledWith(current, { queue: false })
    })

    it('gives up on a track that keeps stalling instead of replaying it forever', async () => {
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const current = { title: 'Dead', url: 'https://example.com/dead' }
        const queue = {
            guild: { id: 'guild-dead-track' },
            currentTrack: current,
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 2 },
        } as unknown as GuildQueue

        expect(await service.checkAndRecover(queue)).toBe('requeue_current')
        expect(await service.checkAndRecover(queue)).toBe('requeue_current')
        expect(await service.checkAndRecover(queue)).toBe('play_next')

        expect(play).toHaveBeenCalledTimes(3)
        expect(play).toHaveBeenLastCalledWith()
        expect(service.getGuildState('guild-dead-track')).toMatchObject({
            lastRecoveryDetail: 'gave_up_on_current_track',
        })
    })

    it('ends the session when the dead track is all that is left', async () => {
        const play = jest.fn().mockResolvedValue(undefined)
        const del = jest.fn()
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const queue = {
            guild: { id: 'guild-dead-alone' },
            currentTrack: { title: 'Dead', url: 'https://example.com/dead' },
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 0 },
            deleted: false,
            delete: del,
        } as unknown as GuildQueue

        await service.checkAndRecover(queue)
        await service.checkAndRecover(queue)
        const third = await service.checkAndRecover(queue)

        expect(third).toBe('failed')
        expect(play).toHaveBeenCalledTimes(2)
        expect(del).toHaveBeenCalledTimes(1)
    })

    it('forgets earlier replays once the track is playing again', async () => {
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        let playing = false
        const queue = {
            guild: { id: 'guild-transient' },
            currentTrack: { title: 'Ok', url: 'https://example.com/ok' },
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => playing, isPaused: () => false, play },
            tracks: { size: 1 },
        } as unknown as GuildQueue

        await service.checkAndRecover(queue)
        await service.checkAndRecover(queue)
        playing = true
        await service.checkAndRecover(queue)
        playing = false
        expect(await service.checkAndRecover(queue)).toBe('requeue_current')
    })

    it('treats replays far apart as separate stalls', async () => {
        jest.setSystemTime(new Date('2026-12-08T00:00:00Z'))
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const queue = {
            guild: { id: 'guild-far-apart' },
            currentTrack: { title: 'Long', url: 'https://example.com/long' },
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 1 },
        } as unknown as GuildQueue

        await service.checkAndRecover(queue)
        await service.checkAndRecover(queue)
        jest.setSystemTime(new Date('2026-12-08T00:10:00Z'))
        expect(await service.checkAndRecover(queue)).toBe('requeue_current')
    })

    it('counts replays per track, so a new stalled track gets its own', async () => {
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const queue = {
            guild: { id: 'guild-two-tracks' },
            currentTrack: { title: 'A', url: 'https://example.com/a' },
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 1 },
        } as unknown as { currentTrack: unknown } & GuildQueue

        await service.checkAndRecover(queue)
        await service.checkAndRecover(queue)
        ;(queue as { currentTrack: unknown }).currentTrack = {
            title: 'B',
            url: 'https://example.com/b',
        }
        expect(await service.checkAndRecover(queue)).toBe('requeue_current')
    })

    it('returns failed when play() throws during recovery', async () => {
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const queue = {
            guild: { id: 'guild-play-throw' },
            currentTrack: { title: 'Song', url: 'https://example.com/song' },
            connection: { state: { status: 'ready' } },
            node: {
                isPlaying: () => false,
                isPaused: () => false,
                play: jest.fn().mockRejectedValue(new Error('player dead')),
            },
            tracks: { size: 0 },
        } as unknown as GuildQueue

        const action = await service.checkAndRecover(queue)

        expect(action).toBe('failed')
        expect(service.getGuildState('guild-play-throw')).toMatchObject({
            lastRecoveryAction: 'failed',
            lastRecoveryDetail: expect.stringContaining('player dead'),
        })
    })

    it('does not act on an intentionally paused track', async () => {
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const queue = {
            guild: { id: 'guild-paused' },
            currentTrack: { title: 'Song', url: 'https://example.com/song' },
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => true, play },
            tracks: { size: 3 },
        } as unknown as GuildQueue

        const action = await service.checkAndRecover(queue)

        expect(action).toBe('none')
        expect(play).not.toHaveBeenCalled()
    })

    it('returns none without playing when intentional stop is set', async () => {
        const play = jest.fn().mockResolvedValue(undefined)
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const queue = {
            guild: { id: 'guild-intentional' },
            currentTrack: { title: 'Song', url: 'https://example.com/song' },
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 3 },
        } as unknown as GuildQueue

        service.markIntentionalStop('guild-intentional')
        const action = await service.checkAndRecover(queue)

        expect(action).toBe('none')
        expect(play).not.toHaveBeenCalled()
    })

    it('does not replay the current track while its bridge stream is still resolving (#3064)', async () => {
        const play = jest.fn(async () => undefined)
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const currentTrack = { title: 'Human Nature', url: 'https://x/hn' }
        const queue = {
            guild: { id: 'guild-resolving' },
            currentTrack,
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 0 },
        } as unknown as GuildQueue
        let finishResolve: (value: string) => void = () => {}
        const resolving = runBridgeStreamOnce(
            currentTrack,
            () =>
                new Promise<string>((resolve) => {
                    finishResolve = resolve
                }),
            jest.fn(),
        )

        const action = await service.checkAndRecover(queue)

        expect(action).toBe('none')
        expect(play).not.toHaveBeenCalled()
        expect(service.getGuildState('guild-resolving')).toMatchObject({
            lastRecoveryDetail: 'stream_resolving',
        })

        // Re-armed: once the resolve settled and the track still is not
        // playing, the next check replays it.
        finishResolve('stream')
        await resolving
        await jest.advanceTimersByTimeAsync(100)
        expect(play).toHaveBeenCalledWith(currentTrack, { queue: false })
    })

    it('a concurrent checkAndRecover call for the same guild is a no-op (#1949 lock)', async () => {
        let resolvePlay: () => void = () => {}
        const play = jest.fn(
            () =>
                new Promise<void>((resolve) => {
                    resolvePlay = resolve
                }),
        )
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const queue = {
            guild: { id: 'guild-concurrent' },
            currentTrack: { title: 'Song', url: 'https://example.com/song' },
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 0 },
        } as unknown as GuildQueue

        const first = service.checkAndRecover(queue)
        // First call is mid-flight (play() hasn't resolved yet) — a second
        // call for the same guild must not also attempt recovery.
        const second = await service.checkAndRecover(queue)

        expect(second).toBe('none')
        expect(service.getGuildState('guild-concurrent')).toMatchObject({
            lastRecoveryDetail: 'recovery_already_in_progress',
        })

        resolvePlay()
        const firstResult = await first
        expect(firstResult).toBe('requeue_current')
        expect(play).toHaveBeenCalledTimes(1)
    })

    it('a stale recovery lock (hung play()) expires and does not block a later attempt (#1998)', async () => {
        const guildId = 'guild-stale-lock'
        const hungPlay = jest.fn(() => new Promise<void>(() => {}))
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const hungQueue = {
            guild: { id: guildId },
            currentTrack: { title: 'Song', url: 'https://example.com/song' },
            connection: { state: { status: 'ready' } },
            node: {
                isPlaying: () => false,
                isPaused: () => false,
                play: hungPlay,
            },
            tracks: { size: 0 },
        } as unknown as GuildQueue

        // Fire-and-forget: this attempt's play() never settles, simulating
        // a hung recovery that would otherwise wedge the lock forever.
        void service.checkAndRecover(hungQueue)

        await jest.advanceTimersByTimeAsync(30_001)

        const workingPlay = jest.fn().mockResolvedValue(undefined)
        const recoveredQueue = {
            ...hungQueue,
            node: {
                isPlaying: () => false,
                isPaused: () => false,
                play: workingPlay,
            },
        } as unknown as GuildQueue

        const second = await service.checkAndRecover(recoveredQueue)

        expect(second).toBe('requeue_current')
        expect(workingPlay).toHaveBeenCalledTimes(1)
    })

    it('a slow-but-legit recovery cannot clear a newer recovery lock (#1998)', async () => {
        const guildId = 'guild-aba'
        let resolveFirstPlay: () => void = () => {}
        const firstPlay = jest.fn(
            () =>
                new Promise<void>((resolve) => {
                    resolveFirstPlay = resolve
                }),
        )
        const service = new MusicWatchdogService({ timeoutMs: 100 })
        const firstQueue = {
            guild: { id: guildId },
            currentTrack: { title: 'Song A', url: 'https://example.com/a' },
            connection: { state: { status: 'ready' } },
            node: {
                isPlaying: () => false,
                isPaused: () => false,
                play: firstPlay,
            },
            tracks: { size: 0 },
        } as unknown as GuildQueue

        // Recovery A starts and stalls mid-flight — legitimately slow, not
        // hung; it WILL settle eventually.
        const firstRecovery = service.checkAndRecover(firstQueue)

        // A's lock goes stale from the staleness check's perspective; a
        // second recovery acquires a fresh lock for the same guild.
        await jest.advanceTimersByTimeAsync(30_001)

        let resolveSecondPlay: () => void = () => {}
        const secondPlay = jest.fn(
            () =>
                new Promise<void>((resolve) => {
                    resolveSecondPlay = resolve
                }),
        )
        const secondQueue = {
            ...firstQueue,
            node: {
                isPlaying: () => false,
                isPaused: () => false,
                play: secondPlay,
            },
        } as unknown as GuildQueue
        const secondRecovery = service.checkAndRecover(secondQueue)

        // A finally settles late. Its release must not clear B's lock.
        resolveFirstPlay()
        await firstRecovery

        const third = await service.checkAndRecover(firstQueue)
        expect(third).toBe('none')
        expect(service.getGuildState(guildId)).toMatchObject({
            lastRecoveryDetail: 'recovery_already_in_progress',
        })

        resolveSecondPlay()
        await secondRecovery
    })

    it('checkAndRecover aborts if intentional stop is set mid-flight before play (#2311)', async () => {
        const guildId = 'guild-race-2311'
        const service = new MusicWatchdogService({
            timeoutMs: 100,
            recoveryWaitTimeoutMs: 50,
            recoveryPollIntervalMs: 10,
        })

        // The race condition: rejoin needs to happen and connection needs to wait
        // to become ready, during which we mark intentional stop
        const connection = {
            state: { status: 'disconnected' },
            rejoin: jest.fn(() => {
                // Schedule connection to become ready after a delay
                // This gives us a window to mark intentional stop
                setTimeout(() => {
                    connection.state.status = 'ready'
                }, 15)
            }),
        }

        const play = jest.fn().mockResolvedValue(undefined)
        const queue = {
            guild: { id: guildId },
            currentTrack: { title: 'Song', url: 'https://example.com/song' },
            connection,
            node: { isPlaying: () => false, isPaused: () => false, play },
            tracks: { size: 0 },
        } as unknown as GuildQueue

        // Fire off recovery
        const recoveryPromise = service.checkAndRecover(queue)

        // The recovery will:
        // 1. See connection is not ready, call rejoin()
        // 2. Enter waitForConnectionReady which loops checking every 10ms
        // At this point we mark the stop while recovery is mid-flight

        // Advance 5ms so rejoin has been called and loop has started
        await jest.advanceTimersByTimeAsync(5)
        service.markIntentionalStop(guildId)

        // Advance the rest of the time for recovery to complete
        await jest.advanceTimersByTimeAsync(100)
        const action = await recoveryPromise

        // With the fix, play() should never be called because we re-check
        // the intentional stop flag before attempting play()
        expect(play).not.toHaveBeenCalled()
        expect(action).toBe('none')
        expect(service.getGuildState(guildId)).toMatchObject({
            lastRecoveryAction: 'none',
            lastRecoveryDetail: 'intentional_stop',
        })
    })
})

describe('MusicWatchdogService — startPeriodicScan', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        listGuildIdsMock.mockResolvedValue([])
    })

    it('scanOrphanedSessions arms orphaned queues that are not playing', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-orphan'])

        const queue = {
            guild: { id: 'guild-orphan' },
            currentTrack: null,
            connection: { state: { status: 'ready' } },
            node: {
                isPlaying: () => false,
                isPaused: () => false,
                play: jest.fn().mockResolvedValue(undefined),
            },
            tracks: { size: 1 },
        } as unknown as GuildQueue

        const service = new MusicWatchdogService({ scanIntervalMs: 60_000 })
        const getQueue = jest.fn().mockReturnValue(queue)

        const recovered = await service.scanOrphanedSessions(getQueue)

        expect(recovered).toContain('guild-orphan')
    })

    it('can arm a guild again once its watchdog timer has fired', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-stalled'])
        const queue = {
            guild: { id: 'guild-stalled' },
            currentTrack: { title: 'Song' },
            connection: { state: { status: 'ready' } },
            node: {
                isPlaying: () => true,
                isPaused: () => false,
                play: jest.fn().mockResolvedValue(undefined),
            },
            tracks: { size: 0 },
        }
        const service = new MusicWatchdogService({ timeoutMs: 1_000 })
        service.arm(queue as unknown as GuildQueue)
        // Playing when the timer fires: nothing to do, no re-arm.
        await jest.advanceTimersByTimeAsync(1_000)

        queue.node.isPlaying = () => false
        const recovered = await service.scanOrphanedSessions(
            () => queue as unknown as GuildQueue,
        )

        expect(recovered).toEqual(['guild-stalled'])
        service.clear('guild-stalled')
    })

    it('stops arming queues once the scan is stopped', async () => {
        listGuildIdsMock.mockResolvedValue(['guild-late'])
        const queue = {
            guild: { id: 'guild-late' },
            currentTrack: { title: 'Song' },
            connection: { state: { status: 'ready' } },
            node: { isPlaying: () => false, isPaused: () => false },
            tracks: { size: 0 },
        }
        const service = new MusicWatchdogService()
        service.stopPeriodicScan()

        const recovered = await service.scanOrphanedSessions(
            () => queue as unknown as GuildQueue,
        )

        expect(recovered).toEqual([])
    })

    it('leaves a queue that ran dry, a paused one and a deleted one alone', async () => {
        listGuildIdsMock.mockResolvedValue(['dry', 'paused', 'gone'])
        const base = {
            currentTrack: null,
            connection: { state: { status: 'ready' } },
            node: {
                isPlaying: () => false,
                isPaused: () => false,
                play: jest.fn(),
            },
            tracks: { size: 0 },
        }
        const queues: Record<string, unknown> = {
            dry: { ...base, guild: { id: 'dry' } },
            paused: {
                ...base,
                guild: { id: 'paused' },
                tracks: { size: 2 },
                node: { ...base.node, isPaused: () => true },
            },
            gone: {
                ...base,
                guild: { id: 'gone' },
                tracks: { size: 2 },
                deleted: true,
            },
        }

        const service = new MusicWatchdogService({ scanIntervalMs: 60_000 })
        const recovered = await service.scanOrphanedSessions(
            (guildId) => queues[guildId] as GuildQueue,
        )

        expect(recovered).toEqual([])
    })
})

describe('MusicWatchdogService: guild handed to the deploy standby', () => {
    afterEach(() => resetGuildHandoverStateForTests())

    it('checkAndRecover leaves it alone', async () => {
        const rejoin = jest.fn()
        const queue = {
            guild: { id: 'g-moved' },
            node: { isPlaying: () => false, isPaused: () => false },
            connection: { state: { status: 'disconnected' }, rejoin },
        } as unknown as GuildQueue
        markGuildHandedOut('g-moved')
        const service = new MusicWatchdogService()

        await expect(service.checkAndRecover(queue)).resolves.toBe('none')

        expect(rejoin).not.toHaveBeenCalled()
        expect(service.getGuildState('g-moved')).toMatchObject({
            lastRecoveryDetail: 'handed_over',
        })
    })

    it('the orphan monitor does not rejoin it from its snapshot', async () => {
        listGuildIdsMock.mockResolvedValue(['g-moved'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now(),
            voiceChannelId: 'vc-1',
        })
        markGuildHandedOut('g-moved')
        const player = {
            nodes: { get: jest.fn().mockReturnValue(null) },
        } as unknown as Player

        await new MusicWatchdogService().scanOrphanSessions(player)

        expect(getSnapshotMock).not.toHaveBeenCalled()
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    it('the periodic scan does not arm it', async () => {
        listGuildIdsMock.mockResolvedValue(['g-moved'])
        markGuildHandedOut('g-moved')
        const queue = {
            guild: { id: 'g-moved' },
            deleted: false,
            currentTrack: { title: 't' },
            tracks: { size: 0 },
            node: { isPlaying: () => false, isPaused: () => false },
        } as unknown as GuildQueue

        const recovered = await new MusicWatchdogService().scanOrphanedSessions(
            () => queue,
        )

        expect(recovered).toEqual([])
    })
})

describe('MusicWatchdogService: on a standby', () => {
    afterEach(() => {
        setStandby(false)
        resetGuildHandoverStateForTests()
    })

    it('the orphan monitor only restores guilds it received', async () => {
        listGuildIdsMock.mockResolvedValue(['g-old', 'g-moved'])
        getSnapshotMock.mockResolvedValue(null)
        setStandby(true)
        markGuildReceived('g-moved')
        const player = {
            nodes: { get: jest.fn().mockReturnValue(null) },
        } as unknown as Player

        await new MusicWatchdogService().scanOrphanSessions(player)

        expect(getSnapshotMock).toHaveBeenCalledTimes(1)
        expect(getSnapshotMock).toHaveBeenCalledWith('g-moved')
    })
})
