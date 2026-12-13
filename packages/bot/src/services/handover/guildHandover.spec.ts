import { partial } from '../../../tests/utils/partial.js'
import type { GuildQueue } from 'discord-player'
const publishMock = jest.fn()
jest.mock('@lucky/shared/services', () => ({
    redisClient: {
        isHealthy: () => true,
        getClient: () => ({
            publish: (...a: unknown[]) => publishMock(...a),
        }),
    },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    errorLog: jest.fn(),
}))
let storedClient: unknown = null
jest.mock('../../bot/clientStore', () => ({
    getStoredClient: () => storedClient,
}))
const saveSnapshotMock = jest.fn()
const deleteSnapshotMock = jest.fn()
jest.mock('../musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        saveSnapshot: (...a: unknown[]) => saveSnapshotMock(...a),
        deleteSnapshot: (...a: unknown[]) => deleteSnapshotMock(...a),
    },
}))
const watchdogClearMock = jest.fn()
jest.mock('../musicManagement/watchdog', () => ({
    musicWatchdogService: {
        clear: (...a: unknown[]) => watchdogClearMock(...a),
    },
}))
const disarmMock = jest.fn()
jest.mock('../musicManagement/leaveNotice', () => ({
    disarmEndLeaveNotice: (...a: unknown[]) => disarmMock(...a),
}))
const heldMock = jest.fn((_g: string) => false)
jest.mock('../musicManagement/restartDrain', () => ({
    isHeldForRestart: (g: string) => heldMock(g),
}))
const restoreGuildSessionMock = jest.fn()
jest.mock('../musicManagement/sessionStartupRestore', () => ({
    restoreGuildSession: (...a: unknown[]) => restoreGuildSessionMock(...a),
}))
const presentMock = jest.fn()
jest.mock('./standbyPresence', () => ({
    isStandbyPresent: () => presentMock(),
}))

import { setStandby } from './handoverState'
import {
    markRefillSettled,
    markRefillStarted,
    resetRefillInFlight,
} from '../musicRecommendation/autoplay/refillInFlight'
import { resetOwnerAdminGuildsForTests } from '../musicManagement/ownerAdminGuilds'
import {
    GUILD_HANDOVER_CHANNEL,
    isGuildHandedOut,
    isGuildMigrationActive,
    isGuildHandoverInFlight,
    isGuildPausedForHandover,
    resetGuildHandoverStateForTests,
} from './guildHandoverState'
import {
    IDLE_SWEEP_MS,
    PUBLISH_ATTEMPTS,
    VOICE_LEAVE_WAIT_MS,
    handOverAtTrackStart,
    handOverGuild,
    resetGuildHandoverForTests,
    startGuildMigration,
    sweepIdleQueues,
} from './guildHandover'

type FakeQueue = ReturnType<typeof fakeQueue>

function fakeQueue(
    guildId: string,
    {
        playing = true,
        paused = false,
        track = true,
        upcoming = 0,
        humans = true,
        ownerId = '999999999999999999',
    } = {},
) {
    const queue = {
        guild: {
            id: guildId,
            ownerId,
            members: { me: { voice: { channelId: null as string | null } } },
        },
        deleted: false,
        currentTrack: track ? { title: 't' } : null,
        tracks: { size: upcoming },
        channel: {
            members: {
                some: (fn: (m: { user: { bot: boolean } }) => boolean) =>
                    fn({ user: { bot: !humans } }),
            },
        },
        node: {
            pausedFlag: paused,
            isPlaying: () => playing && !queue.node.pausedFlag,
            isPaused: () => queue.node.pausedFlag,
            pause: jest.fn(() => {
                queue.node.pausedFlag = true
                return true
            }),
            resume: jest.fn(() => {
                queue.node.pausedFlag = false
                return true
            }),
        },
        delete: jest.fn(() => {
            queue.deleted = true
        }),
    }
    return queue
}

function useQueues(...queues: FakeQueue[]) {
    storedClient = {
        player: {
            nodes: { cache: new Map(queues.map((q) => [q.guild.id, q])) },
        },
    }
}

const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
}

describe('guildHandover', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        presentMock.mockResolvedValue(true)
        saveSnapshotMock.mockResolvedValue({ sessionSnapshotId: 's' })
        publishMock.mockResolvedValue(1)
        heldMock.mockReturnValue(false)
        useQueues()
    })
    afterEach(() => {
        resetGuildHandoverForTests()
        resetGuildHandoverStateForTests()
        resetRefillInFlight()
        setStandby(false)
        jest.useRealTimers()
    })

    describe('startGuildMigration', () => {
        it('stays out of the migration without a standby (classic hold)', async () => {
            presentMock.mockResolvedValue(false)
            await expect(startGuildMigration()).resolves.toBe(false)
            expect(isGuildMigrationActive()).toBe(false)
        })

        it('a standby never migrates', async () => {
            setStandby(true)
            await expect(startGuildMigration()).resolves.toBe(false)
            expect(presentMock).not.toHaveBeenCalled()
        })

        it('enters the migration with a standby present, once', async () => {
            await expect(startGuildMigration()).resolves.toBe(true)
            expect(isGuildMigrationActive()).toBe(true)
            await expect(startGuildMigration()).resolves.toBe(true)
            expect(presentMock).toHaveBeenCalledTimes(1)
        })

        it('hands over a paused queue and an empty call at once, and leaves a playing one', async () => {
            const playing = fakeQueue('g-play')
            const paused = fakeQueue('g-paused', { paused: true })
            const alone = fakeQueue('g-alone', { humans: false })
            useQueues(playing, paused, alone)

            await startGuildMigration()
            await settle()

            expect(paused.delete).toHaveBeenCalled()
            expect(alone.delete).toHaveBeenCalled()
            expect(playing.delete).not.toHaveBeenCalled()
            expect(isGuildHandedOut('g-paused')).toBe(true)
            expect(isGuildHandedOut('g-play')).toBe(false)
            expect(publishMock).toHaveBeenCalledWith(
                GUILD_HANDOVER_CHANNEL,
                'g-paused',
            )
        })

        it('hands over a queue held by an earlier restart request at once', async () => {
            const held = fakeQueue('g-held')
            heldMock.mockImplementation((g) => g === 'g-held')
            useQueues(held)
            await startGuildMigration()
            await settle()
            expect(held.delete).toHaveBeenCalled()
        })

        describe("the owner's admin servers", () => {
            const OWNER = '222222222222222222'
            const saved = process.env.DEVELOPER_USER_IDS
            beforeEach(() => {
                process.env.DEVELOPER_USER_IDS = OWNER
                resetOwnerAdminGuildsForTests()
            })
            afterEach(() => {
                if (saved === undefined) delete process.env.DEVELOPER_USER_IDS
                else process.env.DEVELOPER_USER_IDS = saved
            })

            it('hands over a playing server the owner owns at once', async () => {
                const owned = fakeQueue('g-owned', { ownerId: OWNER })
                const other = fakeQueue('g-other')
                useQueues(owned, other)
                await startGuildMigration()
                await settle()
                expect(owned.delete).toHaveBeenCalled()
                expect(other.delete).not.toHaveBeenCalled()
            })

            it('fetches the owner member before the first sweep and hands over where admin', async () => {
                const admin = fakeQueue('g-admin')
                const notAdmin = fakeQueue('g-member')
                const has = (yes: boolean) => ({
                    permissions: { has: () => yes },
                })
                Object.assign(admin.guild.members, {
                    fetch: jest.fn().mockResolvedValue(has(true)),
                })
                Object.assign(notAdmin.guild.members, {
                    fetch: jest.fn().mockResolvedValue(has(false)),
                })
                useQueues(admin, notAdmin)
                await startGuildMigration()
                await settle()
                expect(admin.delete).toHaveBeenCalled()
                expect(notAdmin.delete).not.toHaveBeenCalled()
            })

            it('waits for the track when DEVELOPER_USER_IDS is unset', async () => {
                delete process.env.DEVELOPER_USER_IDS
                const owned = fakeQueue('g-owned', { ownerId: OWNER })
                useQueues(owned)
                await startGuildMigration()
                await settle()
                expect(owned.delete).not.toHaveBeenCalled()
            })
        })

        it('waits one more sweep before handing over a queue with nothing in it', async () => {
            jest.useFakeTimers()
            const empty = fakeQueue('g-empty', { track: false })
            useQueues(empty)
            await startGuildMigration()
            expect(empty.delete).not.toHaveBeenCalled()

            jest.advanceTimersByTime(IDLE_SWEEP_MS)
            jest.useRealTimers()
            await settle()
            expect(empty.delete).toHaveBeenCalled()
            // Nothing to save: still handed over, nobody needs it here.
            expect(isGuildHandedOut('g-empty')).toBe(true)
        })

        it('leaves an empty queue alone while its autoplay refill runs, then hands it over', async () => {
            jest.useFakeTimers()
            const between = fakeQueue('g-refill', { track: false })
            useQueues(between)
            markRefillStarted('g-refill')
            await startGuildMigration()

            jest.advanceTimersByTime(IDLE_SWEEP_MS * 3)
            await Promise.resolve()
            expect(between.delete).not.toHaveBeenCalled()
            expect(isGuildHandedOut('g-refill')).toBe(false)

            // The refill gave up and its retry grace ran out: the queue is
            // really empty now, so it moves after the usual extra sweep.
            markRefillSettled('g-refill', true)
            jest.advanceTimersByTime(IDLE_SWEEP_MS * 2)
            jest.useRealTimers()
            await settle()
            expect(between.delete).toHaveBeenCalled()
        })
    })

    describe('handOverAtTrackStart', () => {
        it('does nothing outside the migration', () => {
            const queue = fakeQueue('g1')
            expect(handOverAtTrackStart(partial<GuildQueue>(queue))).toBe(false)
            expect(queue.node.pause).not.toHaveBeenCalled()
        })

        it('pauses, saves as playing, marks, deletes, then publishes', async () => {
            await startGuildMigration()
            const queue = fakeQueue('g1')
            let pausedMarkAtSave: boolean | null = null
            let handedOutAtSave: boolean | null = null
            saveSnapshotMock.mockImplementation(async () => {
                pausedMarkAtSave = isGuildPausedForHandover('g1')
                handedOutAtSave = isGuildHandedOut('g1')
                return { sessionSnapshotId: 's' }
            })
            let handedOutAtDelete: boolean | null = null
            queue.delete.mockImplementation(() => {
                handedOutAtDelete = isGuildHandedOut('g1')
                queue.deleted = true
            })

            expect(handOverAtTrackStart(partial<GuildQueue>(queue))).toBe(true)
            expect(queue.node.pause).toHaveBeenCalled()
            await settle()

            // The snapshot must say playing, and be written before the mark
            // that makes this process ignore later saves.
            expect(pausedMarkAtSave).toBe(true)
            expect(handedOutAtSave).toBe(false)
            expect(handedOutAtDelete).toBe(true)
            expect(disarmMock).toHaveBeenCalledWith('g1')
            expect(watchdogClearMock).toHaveBeenCalledWith('g1')
            expect(publishMock).toHaveBeenCalledWith(
                GUILD_HANDOVER_CHANNEL,
                'g1',
            )
            const deletedAt = queue.delete.mock.invocationCallOrder[0]
            const publishedAt = publishMock.mock.invocationCallOrder[0]
            expect(publishedAt).toBeGreaterThan(deletedAt)
            expect(isGuildPausedForHandover('g1')).toBe(false)
            // A second track start of the same guild is not handed again.
            expect(handOverAtTrackStart(partial<GuildQueue>(queue))).toBe(false)
        })

        it('keeps the guild and resumes it when the save fails', async () => {
            await startGuildMigration()
            const queue = fakeQueue('g1')
            saveSnapshotMock.mockResolvedValue(null)

            handOverAtTrackStart(partial<GuildQueue>(queue))
            await settle()

            expect(queue.delete).not.toHaveBeenCalled()
            expect(queue.node.resume).toHaveBeenCalled()
            expect(isGuildHandedOut('g1')).toBe(false)
            expect(publishMock).not.toHaveBeenCalled()
        })
    })

    describe('handOverGuild', () => {
        it('takes the guild back and leaves the migration when no standby got it', async () => {
            await startGuildMigration()
            publishMock.mockResolvedValue(0)
            storedClient = { player: { nodes: { cache: new Map() } } }
            const queue = fakeQueue('g1')

            await expect(
                handOverGuild(partial<GuildQueue>(queue), true),
            ).resolves.toBe(false)

            expect(isGuildHandedOut('g1')).toBe(false)
            expect(isGuildMigrationActive()).toBe(false)
            expect(publishMock).toHaveBeenCalledTimes(PUBLISH_ATTEMPTS)
            expect(restoreGuildSessionMock).toHaveBeenCalledWith(
                storedClient,
                'g1',
            )
        })

        it('retries a publish that reached nobody before giving up', async () => {
            await startGuildMigration()
            publishMock.mockResolvedValueOnce(0).mockResolvedValueOnce(1)
            const queue = fakeQueue('g1')

            await expect(
                handOverGuild(partial<GuildQueue>(queue), true),
            ).resolves.toBe(true)

            expect(publishMock).toHaveBeenCalledTimes(2)
            expect(isGuildHandedOut('g1')).toBe(true)
            expect(isGuildMigrationActive()).toBe(true)
            expect(restoreGuildSessionMock).not.toHaveBeenCalled()
        })

        it('counts as in flight until the id is published', async () => {
            await startGuildMigration()
            const queue = fakeQueue('g1')
            let inFlightAtPublish: boolean | null = null
            publishMock.mockImplementation(async () => {
                inFlightAtPublish = isGuildHandoverInFlight('g1')
                return 1
            })

            await handOverGuild(partial<GuildQueue>(queue), true)

            expect(inFlightAtPublish).toBe(true)
            expect(isGuildHandoverInFlight('g1')).toBe(false)
        })

        it('keeps the guild when the old session is still in the call, and skips its next start', async () => {
            jest.useFakeTimers()
            await startGuildMigration()
            storedClient = { player: { nodes: { cache: new Map() } } }
            const queue = fakeQueue('g1')
            queue.guild.members.me.voice.channelId = 'vc-1'

            const done = handOverGuild(partial<GuildQueue>(queue), true)
            await jest.advanceTimersByTimeAsync(VOICE_LEAVE_WAIT_MS + 500)
            await expect(done).resolves.toBe(false)

            expect(publishMock).not.toHaveBeenCalled()
            expect(isGuildHandedOut('g1')).toBe(false)
            expect(isGuildMigrationActive()).toBe(true)
            expect(restoreGuildSessionMock).toHaveBeenCalledWith(
                storedClient,
                'g1',
            )
            // The restore starts its track here: that start is not moved,
            // the one after it is.
            const restored = fakeQueue('g1')
            expect(handOverAtTrackStart(partial(restored))).toBe(false)
            expect(restored.node.pause).not.toHaveBeenCalled()
            expect(handOverAtTrackStart(partial(restored))).toBe(true)
        })

        it('drops the snapshot it saved when the queue was stopped meanwhile', async () => {
            await startGuildMigration()
            const queue = fakeQueue('g1')
            saveSnapshotMock.mockImplementation(async () => {
                queue.deleted = true
                return { sessionSnapshotId: 's' }
            })
            await expect(
                handOverGuild(partial<GuildQueue>(queue), true),
            ).resolves.toBe(false)
            expect(deleteSnapshotMock).toHaveBeenCalledWith('g1')
            expect(publishMock).not.toHaveBeenCalled()
            expect(isGuildHandedOut('g1')).toBe(false)
        })
    })

    it('sweepIdleQueues does nothing outside the migration', () => {
        const paused = fakeQueue('g1', { paused: true })
        useQueues(paused)
        sweepIdleQueues()
        expect(paused.delete).not.toHaveBeenCalled()
    })
})
