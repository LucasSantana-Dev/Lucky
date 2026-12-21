import { randomUUID } from 'node:crypto'
import type { GuildQueue } from 'discord-player'
import { partial } from '../../../tests/utils/partial.js'
import { noteSessionTrackStart, takeSession } from './activeSessions'
import { carrySessionTally, exportSessionTally } from './sessionTally'
import {
    takeSessionSources,
    takeSkipStreak,
} from '../../handlers/player/autoplayOutcomeTracking'
import type { CustomClient } from '../../types'

const registerNowPlayingMessageMock = jest.fn()
jest.mock('../../handlers/player/nowPlayingDisplay', () => ({
    registerNowPlayingMessage: (...a: unknown[]) =>
        registerNowPlayingMessageMock(...a),
}))

jest.mock('@lucky/shared/config', () => ({
    ENVIRONMENT_CONFIG: {
        MUSIC: { SESSION_RESTORE_ENABLED: true },
        SESSIONS: { QUEUE_SESSION_TTL: 7200 },
    },
}))

jest.mock('@lucky/shared/utils', () => ({
    runWithLogContext: (_ctx: unknown, fn: () => unknown) => fn(),
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))

const listGuildIdsMock = jest.fn()
const getSnapshotMock = jest.fn()
const deleteSnapshotMock = jest.fn()
const restoreSnapshotMock = jest.fn()
const restoresSettledMock = jest.fn(async (_guildId: string) => undefined)

jest.mock('../musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        listGuildIds: (...a: unknown[]) => listGuildIdsMock(...a),
        getSnapshot: (...a: unknown[]) => getSnapshotMock(...a),
        deleteSnapshot: (...a: unknown[]) => deleteSnapshotMock(...a),
        restoreSnapshot: (...a: unknown[]) => restoreSnapshotMock(...a),
        restoresSettled: (guildId: string) => restoresSettledMock(guildId),
    },
}))

const recordSessionEndMock = jest.fn().mockResolvedValue('inserted')
const lastSessionEndAtMock = jest.fn(
    (_guildId: string): number | undefined => undefined,
)
jest.mock('./sessionEndReason', () => ({
    recordSessionEnd: (...a: unknown[]) => recordSessionEndMock(...a),
    lastSessionEndAt: (guildId: string) => lastSessionEndAtMock(guildId),
}))

const releaseRecoveryMock = jest.fn()
const isIntentionalStopMock = jest.fn((_guildId: string) => false)
const recoveryController = { current: new AbortController() }
jest.mock('./watchdog', () => ({
    musicWatchdogService: {
        registerRecoveryController: jest.fn(() => ({
            controller: recoveryController.current,
            release: releaseRecoveryMock,
        })),
        isIntentionalStop: (guildId: string) => isIntentionalStopMock(guildId),
    },
}))

const applyAutoplayPreferenceMock = jest.fn(async () => undefined)
jest.mock(
    '../../functions/music/commands/play/handlers/autoplayPreference',
    () => ({
        applyStoredAutoplayPreference: (
            ...a: Parameters<typeof applyAutoplayPreferenceMock>
        ) => applyAutoplayPreferenceMock(...a),
    }),
)

const settleRestartNoticeMock = jest.fn(async (..._a: unknown[]) => undefined)
jest.mock('./restartNotice', () => ({
    ...jest.requireActual<object>('./restartNotice'),
    settleRestartNotice: (...a: unknown[]) => settleRestartNoticeMock(...a),
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(),
}))
jest.mock('../../bot/clientStore', () => ({ getStoredClient: () => null }))

import {
    restoreGuildSession,
    restoreSessionsOnStartup,
} from './sessionStartupRestore'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { warnLog } from '@lucky/shared/utils'
import {
    markGuildReceived,
    resetGuildHandoverStateForTests,
    setGuildReceiving,
} from '../handover/guildHandoverState'

// The restart note and the late re-hold settle off the sweep's own await.
const flushPromises = () => new Promise((resolve) => setImmediate(resolve))

// The real module reads guild settings from Postgres.
const isStayConnectedMock = jest.fn(async (_guildId: string) => false)
const pauseInEmptyChannelMock = jest.fn((_queue: unknown) => false)
jest.mock('./queueLeaveOptions', () => {
    const options = {
        leaveOnEmpty: true,
        leaveOnEmptyCooldown: 30_000,
        leaveOnEnd: true,
        leaveOnEndCooldown: 300_000,
    }
    const stayOptions = { ...options, leaveOnEmpty: false, leaveOnEnd: false }
    return {
        QUEUE_LEAVE_OPTIONS: options,
        isStayConnected: (guildId: string) => isStayConnectedMock(guildId),
        leaveOptionsForStayConnected: (stay: boolean) =>
            stay ? stayOptions : options,
        pauseInEmptyChannel: (queue: unknown) => pauseInEmptyChannelMock(queue),
    }
})

function clientWith(
    guildId: string,
    channelVoice = true,
    humanCount = 1,
): CustomClient {
    const members = {
        filter: (predicate: (m: { user: { bot: boolean } }) => boolean) => {
            const humans = Array.from({ length: humanCount }, () => ({
                user: { bot: false },
            })).filter(predicate)
            return { size: humans.length }
        },
    }
    const channel = {
        id: 'vc-1',
        isVoiceBased: () => channelVoice,
        isTextBased: () => true,
        members,
    }
    const textChannel = { id: 'text-1', isTextBased: () => true }
    const guild = {
        channels: {
            cache: {
                get: (id: string) => (id === 'text-1' ? textChannel : channel),
            },
        },
    }
    const queue = { connection: null, connect: jest.fn(async () => undefined) }
    return {
        guilds: {
            cache: {
                get: (id: string) => (id === guildId ? guild : undefined),
            },
        },
        player: { nodes: { create: jest.fn(() => queue) } },
    } as unknown as CustomClient
}

import { trackExtractorRegistration } from '../../handlers/player/extractorReadiness'

describe('restoreSessionsOnStartup', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        recoveryController.current = new AbortController()
        listGuildIdsMock.mockResolvedValue([])
        getSnapshotMock.mockResolvedValue(null)
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 0,
            sessionSnapshotId: null,
        })
        isStayConnectedMock.mockResolvedValue(false)
        pauseInEmptyChannelMock.mockReturnValue(false)
        restoresSettledMock.mockResolvedValue(undefined)
    })

    it('discovers guilds via Postgres listGuildIds, not Redis', async () => {
        await restoreSessionsOnStartup(clientWith('g1'))
        expect(listGuildIdsMock).toHaveBeenCalledTimes(1)
    })

    it('no-ops when there are no snapshots', async () => {
        listGuildIdsMock.mockResolvedValue([])
        await restoreSessionsOnStartup(clientWith('g1'))
        expect(getSnapshotMock).not.toHaveBeenCalled()
    })

    it('restores a fresh snapshot for a cached guild', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
        })
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 2,
            sessionSnapshotId: 's1',
        })

        await restoreSessionsOnStartup(clientWith('g1'))
        expect(restoreSnapshotMock).toHaveBeenCalledTimes(1)
    })

    it('rejoins several guilds at once instead of one after another', async () => {
        listGuildIdsMock.mockResolvedValue(['g1', 'g2'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
        })
        const one = clientWith('g1')
        const guild = one.guilds.cache.get('g1')
        const client = {
            ...one,
            guilds: { cache: { get: () => guild } },
        } as unknown as CustomClient
        // Each restore waits until both started: a serial sweep never
        // reaches the second one and stays stuck.
        let release: () => void = () => undefined
        const bothStarted = new Promise<void>((resolve) => {
            release = resolve
        })
        restoreSnapshotMock.mockImplementation(async () => {
            if (restoreSnapshotMock.mock.calls.length === 2) release()
            await bothStarted
            return { restoredCount: 1, sessionSnapshotId: 's' }
        })

        await restoreSessionsOnStartup(client)

        expect(restoreSnapshotMock).toHaveBeenCalledTimes(2)
    })

    it('skips a guild a user stopped while the sweep waited for the extractors', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
        })
        const client = clientWith('g1')
        let finishRegistration: () => void = () => undefined
        trackExtractorRegistration(
            client.player,
            new Promise<void>((resolve) => {
                finishRegistration = resolve
            }),
        )

        const sweep = restoreSessionsOnStartup(client)
        await flushPromises()
        expect(getSnapshotMock).not.toHaveBeenCalled()
        // The /stop lands while the sweep is still waiting.
        isIntentionalStopMock.mockImplementation((id) => id === 'g1')
        try {
            finishRegistration()
            await sweep
        } finally {
            isIntentionalStopMock.mockImplementation(() => false)
        }

        expect(client.player.nodes.create).not.toHaveBeenCalled()
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    it('does not connect when a /stop lands while the autoplay preference is read', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
        })
        const connect = jest.fn(async () => undefined)
        const client = clientWith('g1')
        ;(client.player.nodes.create as jest.Mock).mockReturnValueOnce({
            connection: null,
            connect,
        })
        applyAutoplayPreferenceMock.mockImplementationOnce(async () => {
            recoveryController.current.abort()
        })

        await restoreSessionsOnStartup(client)

        expect(connect).not.toHaveBeenCalled()
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    it('does not restore when a /stop lands during the rejoin', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
        })
        recoveryController.current = new AbortController()
        const client = clientWith('g1')
        ;(client.player.nodes.create as jest.Mock).mockReturnValueOnce({
            connection: null,
            connect: jest.fn(async () => {
                recoveryController.current.abort()
            }),
        })

        await restoreSessionsOnStartup(client)

        expect(restoreSnapshotMock).not.toHaveBeenCalled()
        expect(releaseRecoveryMock).toHaveBeenCalled()
    })

    // A restored queue with no text channel played on without a panel while
    // the panel from before the restart stayed frozen on the old song.
    it('brings the panel back to its old chat and takes over the old message', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
            currentTrack: {
                panelChannelId: 'text-1',
                panelMessageId: 'msg-1',
            },
        })
        const client = clientWith('g1')

        await restoreSessionsOnStartup(client)

        const create = client.player.nodes.create as jest.Mock
        expect(create.mock.calls[0][1].metadata.channel.id).toBe('text-1')
        expect(registerNowPlayingMessageMock).toHaveBeenCalledWith(
            'g1',
            'msg-1',
            'text-1',
        )
    })

    it("falls back to the voice channel's chat for older snapshots", async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
        })
        const client = clientWith('g1')

        await restoreSessionsOnStartup(client)

        const create = client.player.nodes.create as jest.Mock
        expect(create.mock.calls[0][1].metadata.channel.id).toBe('vc-1')
        expect(registerNowPlayingMessageMock).not.toHaveBeenCalled()
    })

    // #3061: the restored queue kept repeat mode OFF, so autoplay never ran
    // after the restored track ended.
    it('applies the stored autoplay preference before restoring', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
        })
        const order: string[] = []
        applyAutoplayPreferenceMock.mockImplementation(async () => {
            order.push('preference')
        })
        restoreSnapshotMock.mockImplementation(async () => {
            order.push('restore')
            return { restoredCount: 1, sessionSnapshotId: 's1' }
        })
        const client = clientWith('g1')

        await restoreSessionsOnStartup(client)

        const queue = (client.player.nodes.create as jest.Mock).mock.results[0]
            .value
        expect(applyAutoplayPreferenceMock).toHaveBeenCalledWith(queue, 'g1')
        expect(order).toEqual(['preference', 'restore'])
    })

    it('passes a watchdog-registered signal so a stop aborts the restore', async () => {
        recoveryController.current = new AbortController()
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
        })
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 0,
            sessionSnapshotId: null,
        })

        await restoreSessionsOnStartup(clientWith('g1'))

        const options = restoreSnapshotMock.mock.calls[0][2] as {
            signal: AbortSignal
        }
        expect(options.signal).toBe(recoveryController.current.signal)
        expect(releaseRecoveryMock).toHaveBeenCalledTimes(1)
    })

    it('skips restore when no humans are in the saved channel', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60_000,
            voiceChannelId: 'vc-1',
        })

        await restoreSessionsOnStartup(clientWith('g1', true, 0))
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
        expect(pauseInEmptyChannelMock).not.toHaveBeenCalled()
    })

    describe('a session the restart did not bring back', () => {
        const flush = () => new Promise((resolve) => setImmediate(resolve))
        const sessionKey = randomUUID()
        const publicId = randomUUID()
        const playing = {
            sessionTally: {
                sessionEndKey: sessionKey,
            },
            title: 'Song',
            author: 'Artist',
            url: 'https://x',
        }

        async function rejectRestoredPlay(
            guildId: string,
            retryHandover = false,
        ) {
            const { musicSessionSnapshotService: service } = jest.requireActual<
                typeof import('../musicRecommendation/sessionSnapshots')
            >('../musicRecommendation/sessionSnapshots')
            const snapshot = {
                guildId,
                savedAt: Date.now(),
                sessionSnapshotId: publicId,
                voiceChannelId: 'vc-1',
                upcomingTracks: [],
                currentTrack: {
                    ...playing,
                    duration: '5:00',
                    source: 'spotify',
                    sessionTally: {
                        bootId: 'previous-boot',
                        sessionEndKey: sessionKey,
                        startedAt: Date.now() - 900_000,
                        tracks: 3,
                        autoplayTracks: 1,
                        skips: 1,
                        errors: 0,
                        peakListeners: 5,
                        sourceTracks: 3,
                        youtubeTracks: 2,
                        streakSkips: 1,
                        streakAutoplaySkips: 0,
                        currentTrackCounted: true,
                    },
                },
            }
            getSnapshotMock.mockResolvedValue(snapshot)
            jest.spyOn(service, 'getSnapshot').mockResolvedValue(snapshot)
            const play = jest.fn().mockRejectedValue(new Error('no stream'))
            const track = { id: 'old', setMetadata: jest.fn() }
            const restore = (queue: GuildQueue) => {
                Object.assign(queue, {
                    guild: { id: guildId },
                    connection: {},
                    tracks: { size: 0 },
                    player: { search: async () => ({ tracks: [track] }) },
                    addTrack: jest.fn(),
                    node: { isPlaying: () => false, play, remove: jest.fn() },
                })
                return service.restoreSnapshot(queue)
            }

            const client = clientWith(guildId)
            restoreSnapshotMock.mockImplementationOnce(restore)
            await restoreGuildSession(client, guildId)
            await flush()
            if (retryHandover) {
                restoreSnapshotMock.mockImplementationOnce(restore)
                await restoreGuildSession(client, guildId, {
                    recordLoss: false,
                })
                await flush()
            }
            expect(play).toHaveBeenCalledTimes(retryHandover ? 2 : 1)
            return snapshot.currentTrack.sessionTally
        }

        it('starts a fresh session after play rejects on a connected queue', async () => {
            const guildId = 'rejected-play'
            await rejectRestoredPlay(guildId)
            expect(recordSessionEndMock).toHaveBeenCalledWith(
                guildId,
                'restart',
                'not_restored',
                sessionKey,
            )
            const later = Date.now() + 240_000
            noteSessionTrackStart(guildId, partial({ id: 'new' }), 1, later)
            const next = exportSessionTally(guildId)
            expect(next?.sessionEndKey).not.toBe(sessionKey)
            expect(next).toMatchObject({
                sessionEndKey: expect.any(String),
                startedAt: later,
                tracks: 1,
                peakListeners: 1,
                sourceTracks: 0,
                streakSkips: 0,
            })
            takeSession(guildId)
        })

        it('drops the tally again after a failed handover retry without a second restart', async () => {
            const guildId = 'rejected-handover-retry'
            await rejectRestoredPlay(guildId, true)
            expect(recordSessionEndMock.mock.calls).toEqual([
                [guildId, 'restart', 'not_restored', sessionKey],
            ])
            noteSessionTrackStart(guildId, partial({ id: 'new' }), 1)
            const next = exportSessionTally(guildId)
            expect(next?.sessionEndKey).not.toBe(sessionKey)
            expect(next).toMatchObject({
                sessionEndKey: expect.any(String),
                tracks: 1,
                sourceTracks: 0,
                streakSkips: 0,
            })
            takeSession(guildId)
        })

        it('can carry the lost tally once if the same snapshot is retried', async () => {
            const guildId = 'retried-play'
            const tally = await rejectRestoredPlay(guildId)
            expect(carrySessionTally(guildId, tally)).toBe(true)
            expect(carrySessionTally(guildId, tally)).toBe(false)
            expect(exportSessionTally(guildId)).toMatchObject({
                sessionEndKey: sessionKey,
                tracks: 3,
                sourceTracks: 3,
                streakSkips: 1,
            })
            takeSession(guildId)
            takeSessionSources(guildId)
            takeSkipStreak(guildId)
        })

        it('keeps the carried tally if a concurrent restore already started the track', async () => {
            const guildId = 'concurrent-play'
            restoresSettledMock.mockImplementationOnce(async () => {
                noteSessionTrackStart(
                    guildId,
                    partial({ id: 'restored' }),
                    2,
                    Date.now(),
                    true,
                )
                return undefined
            })
            await rejectRestoredPlay(guildId)
            expect(recordSessionEndMock).not.toHaveBeenCalled()
            expect(exportSessionTally(guildId)).toMatchObject({
                sessionEndKey: sessionKey,
                tracks: 3,
                sourceTracks: 3,
                streakSkips: 1,
            })
            takeSession(guildId)
            takeSessionSources(guildId)
            takeSkipStreak(guildId)
        })

        it('is not recorded for a queue that never started playing', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 60_000,
                voiceChannelId: 'vc-1',
            })

            await restoreSessionsOnStartup(clientWith('g1', true, 0))
            await flush()

            expect(recordSessionEndMock).not.toHaveBeenCalled()
        })

        it('is not recorded when a /stop ended the session meanwhile', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 60_000,
                voiceChannelId: 'vc-1',
                currentTrack: playing,
            })
            isIntentionalStopMock.mockReturnValueOnce(true)

            await restoreSessionsOnStartup(clientWith('g1', true, 0))
            await flush()

            expect(recordSessionEndMock).not.toHaveBeenCalled()
        })

        it('keeps the cause recorded while it waited', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 60_000,
                voiceChannelId: 'vc-1',
                currentTrack: playing,
            })
            restoreSnapshotMock.mockResolvedValue({ restoredCount: 0 })
            let settle: () => void = () => undefined
            restoresSettledMock.mockReturnValueOnce(
                new Promise<undefined>((resolve) => {
                    settle = () => resolve(undefined)
                }),
            )

            await restoreSessionsOnStartup(clientWith('g1', true, 2))
            await flush()
            expect(restoresSettledMock).toHaveBeenCalledWith('g1')
            expect(recordSessionEndMock).not.toHaveBeenCalled()

            // A /stop lands while the restores settle.
            lastSessionEndAtMock.mockReturnValue(Date.now() + 1_000)
            settle()
            await flush()

            expect(recordSessionEndMock).not.toHaveBeenCalled()
            lastSessionEndAtMock.mockReturnValue(undefined)
        })

        it('is recorded as a restart end with the cause (nobody in the call)', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 60_000,
                voiceChannelId: 'vc-1',
                currentTrack: playing,
            })

            await restoreSessionsOnStartup(clientWith('g1', true, 0))
            await flush()

            expect(recordSessionEndMock).toHaveBeenCalledWith(
                'g1',
                'restart',
                'no_humans',
                sessionKey,
            )
        })

        it('does not count a restart for a snapshot with only failed attempts', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                sessionSnapshotId: 'legacy-snapshot',
                savedAt: Date.now(),
                voiceChannelId: 'vc-1',
                currentTrack: {
                    ...playing,
                    sessionTally: {
                        ...playing.sessionTally,
                        tracks: 0,
                        errors: 1,
                    },
                },
            })
            await restoreSessionsOnStartup(clientWith('g1', true, 0))
            await flush()
            expect(recordSessionEndMock).not.toHaveBeenCalled()
        })

        it.each([undefined, 'invalid', publicId])(
            'derives a stable private key for repeated legacy losses (%#)',
            async (sessionEndKey) => {
                listGuildIdsMock.mockResolvedValue(['g1'])
                getSnapshotMock.mockResolvedValue({
                    sessionSnapshotId: publicId,
                    savedAt: Date.now(),
                    voiceChannelId: 'vc-1',
                    currentTrack: {
                        title: 'Song',
                        sessionTally: sessionEndKey
                            ? { sessionEndKey, tracks: 1 }
                            : undefined,
                    },
                })
                await restoreSessionsOnStartup(clientWith('g1', true, 0))
                await flush()
                await restoreSessionsOnStartup(clientWith('g1', true, 0))
                await flush()
                const key = recordSessionEndMock.mock.calls[0][3]
                expect(key).toMatch(/^[0-9a-f-]{36}$/)
                expect(key).not.toBe(publicId)
                expect(recordSessionEndMock.mock.calls).toEqual([
                    ['g1', 'restart', 'no_humans', key],
                    ['g1', 'restart', 'no_humans', key],
                ])
            },
        )

        it('is recorded when the restore brought nothing back', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 60_000,
                voiceChannelId: 'vc-1',
                currentTrack: playing,
            })
            restoreSnapshotMock.mockResolvedValue({ restoredCount: 0 })

            await restoreSessionsOnStartup(clientWith('g1', true, 2))
            await flush()

            expect(recordSessionEndMock).toHaveBeenCalledWith(
                'g1',
                'restart',
                'not_restored',
                sessionKey,
            )
        })

        it('is not recorded when the session came back', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 60_000,
                voiceChannelId: 'vc-1',
                currentTrack: playing,
            })
            restoreSnapshotMock.mockResolvedValue({
                restoredCount: 2,
                sessionSnapshotId: 's1',
            })

            await restoreSessionsOnStartup(clientWith('g1', true, 2))
            await flush()

            expect(recordSessionEndMock).not.toHaveBeenCalled()
        })

        it('is not recorded for a guild with no snapshot', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue(null)

            await restoreSessionsOnStartup(clientWith('g1', true, 2))
            await flush()

            expect(recordSessionEndMock).not.toHaveBeenCalled()
        })
    })

    describe('a 24/7 guild', () => {
        beforeEach(() => {
            isStayConnectedMock.mockResolvedValue(true)
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 60_000,
                voiceChannelId: 'vc-1',
            })
            restoreSnapshotMock.mockResolvedValue({
                restoredCount: 2,
                sessionSnapshotId: 's1',
            })
        })

        // Prod: a deploy found the 24/7 channel empty and the bot never came back.
        it('rejoins and restores even when the channel is empty', async () => {
            const client = clientWith('g1', true, 0)

            await restoreSessionsOnStartup(client)

            const create = client.player.nodes.create as jest.Mock
            const queue = create.mock.results[0].value
            expect(queue.connect).toHaveBeenCalledTimes(1)
            expect(restoreSnapshotMock).toHaveBeenCalledWith(
                queue,
                undefined,
                expect.anything(),
            )
            expect(create.mock.calls[0][1]).toMatchObject({
                leaveOnEmpty: false,
                leaveOnEnd: false,
            })
        })

        it('holds the restored session paused like an emptied channel', async () => {
            const client = clientWith('g1', true, 0)
            const order: string[] = []
            restoreSnapshotMock.mockImplementation(async () => {
                order.push('restore')
                return { restoredCount: 2, sessionSnapshotId: 's1' }
            })
            pauseInEmptyChannelMock.mockImplementation(() => {
                order.push('pause')
                return true
            })

            await restoreSessionsOnStartup(client)

            const queue = (client.player.nodes.create as jest.Mock).mock
                .results[0].value
            await flushPromises()

            expect(pauseInEmptyChannelMock).toHaveBeenCalledWith(queue)
            // Once after this restore, once after every restore settled.
            expect(order).toEqual(['restore', 'pause', 'pause'])
        })

        it('settles the restart note as back, posting nothing new', async () => {
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 60_000,
                voiceChannelId: 'vc-1',
                currentTrack: {
                    restartNoticeMessageId: 'note-1',
                    restartNoticeChannelId: 'text-1',
                },
            })

            await restoreSessionsOnStartup(clientWith('g1', true, 0))

            await flushPromises()
            expect(settleRestartNoticeMock).toHaveBeenCalledTimes(1)
            expect(settleRestartNoticeMock.mock.calls[0][2]).toBe(true)
        })

        // The connection handler's restore can call play() after this sweep
        // stopped waiting for it.
        it('holds the channel again once a late restore finishes', async () => {
            let finishLateRestore = () => {}
            restoresSettledMock.mockReturnValue(
                new Promise<undefined>((resolve) => {
                    finishLateRestore = () => resolve(undefined)
                }),
            )
            const client = clientWith('g1', true, 0)

            await restoreSessionsOnStartup(client)
            await flushPromises()
            expect(pauseInEmptyChannelMock).toHaveBeenCalledTimes(1)

            finishLateRestore()
            await flushPromises()

            const queue = (client.player.nodes.create as jest.Mock).mock
                .results[0].value
            expect(restoresSettledMock).toHaveBeenCalledWith('g1')
            expect(pauseInEmptyChannelMock).toHaveBeenCalledTimes(2)
            expect(pauseInEmptyChannelMock).toHaveBeenLastCalledWith(queue)
        })

        it('settles the restart note as back when the connection handler restored it', async () => {
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 60_000,
                voiceChannelId: 'vc-1',
                currentTrack: {
                    restartNoticeMessageId: 'note-1',
                    restartNoticeChannelId: 'text-1',
                },
            })
            // This sweep's own restore found the queue already filled.
            restoreSnapshotMock.mockResolvedValue({
                restoredCount: 0,
                sessionSnapshotId: null,
            })
            const client = clientWith('g1', true, 0)
            const create = client.player.nodes.create as jest.Mock
            const queue = create.getMockImplementation()!()
            queue.currentTrack = { title: 'restored' }

            await restoreSessionsOnStartup(client)
            await flushPromises()

            expect(settleRestartNoticeMock).toHaveBeenCalledTimes(1)
            expect(settleRestartNoticeMock.mock.calls[0][2]).toBe(true)
        })
    })

    it('deletes a stale snapshot instead of restoring', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            savedAt: Date.now() - 60 * 60 * 1000,
            voiceChannelId: 'vc-1',
        })

        await restoreSessionsOnStartup(clientWith('g1'))
        expect(deleteSnapshotMock).toHaveBeenCalledWith('g1')
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    describe('the back-after-outage note', () => {
        function clientWithChat(send: jest.Mock): CustomClient {
            const client = clientWith('g1')
            const chat = { id: 'text-1', isTextBased: () => true, send }
            const guild = client.guilds.cache.get('g1') as unknown as {
                channels: { cache: { get: (id: string) => unknown } }
            }
            const original = guild.channels.cache.get
            guild.channels.cache.get = (id: string) =>
                id === 'text-1' ? chat : original(id)
            return client
        }

        beforeEach(() => {
            ;(translatorForInteraction as jest.Mock).mockResolvedValue(
                (key: string) => key,
            )
        })

        it('is posted where the panel lived when an outage lost the session', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 2 * 60 * 60 * 1000,
                voiceChannelId: 'vc-1',
                currentTrack: { title: 't', panelChannelId: 'text-1' },
            })
            const send = jest.fn(async () => ({ id: 'm' }))

            await restoreSessionsOnStartup(clientWithChat(send))

            expect(send).toHaveBeenCalledWith({
                content: 'music.restartNotice.backAfterOutage',
            })
        })

        it('is not posted for a session from days ago or with nothing playing', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            const send = jest.fn(async () => ({ id: 'm' }))
            getSnapshotMock.mockResolvedValueOnce({
                savedAt: Date.now() - 3 * 24 * 60 * 60 * 1000,
                voiceChannelId: 'vc-1',
                currentTrack: { title: 't', panelChannelId: 'text-1' },
            })
            await restoreSessionsOnStartup(clientWithChat(send))
            getSnapshotMock.mockResolvedValueOnce({
                savedAt: Date.now() - 2 * 60 * 60 * 1000,
                voiceChannelId: 'vc-1',
                currentTrack: null,
            })
            await restoreSessionsOnStartup(clientWithChat(send))

            expect(send).not.toHaveBeenCalled()
        })

        it('falls back to the voice channel chat and survives a failed send', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 2 * 60 * 60 * 1000,
                voiceChannelId: 'vc-1',
                currentTrack: { title: 't' },
            })
            const send = jest.fn(async () => {
                throw new Error('Missing Permissions')
            })
            const client = clientWith('g1')
            const guild = client.guilds.cache.get('g1') as unknown as {
                channels: { cache: { get: (id: string) => unknown } }
            }
            const original = guild.channels.cache.get
            guild.channels.cache.get = (id: string) => {
                const channel = original(id) as Record<string, unknown>
                return id === 'vc-1'
                    ? { ...channel, isTextBased: () => true, send }
                    : channel
            }

            await expect(
                restoreSessionsOnStartup(client),
            ).resolves.not.toThrow()

            expect(send).toHaveBeenCalledTimes(1)
            expect(warnLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message:
                        'Startup session sweep: could not post back-after-outage note',
                }),
            )
        })
    })

    describe('the "new version rolling out" note', () => {
        const notice = {
            restartNoticeChannelId: 'text-1',
            restartNoticeMessageId: 'm1',
        }
        const snapshotWith = (savedAgoMs: number) => ({
            savedAt: Date.now() - savedAgoMs,
            voiceChannelId: 'vc-1',
            currentTrack: { title: 't', ...notice },
        })

        it('is settled as back once the session is restored', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue(snapshotWith(60_000))
            restoreSnapshotMock.mockResolvedValue({
                restoredCount: 1,
                sessionSnapshotId: 's1',
            })

            await restoreSessionsOnStartup(clientWith('g1'))

            await flushPromises()
            expect(settleRestartNoticeMock).toHaveBeenCalledWith(
                expect.anything(),
                notice,
                true,
            )
        })

        it('is settled as not back when nobody is in the room', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue(snapshotWith(60_000))

            await restoreSessionsOnStartup(clientWith('g1', true, 0))

            await flushPromises()
            expect(settleRestartNoticeMock).toHaveBeenCalledWith(
                expect.anything(),
                notice,
                false,
            )
        })

        it('is left alone when the snapshot has none', async () => {
            listGuildIdsMock.mockResolvedValue(['g1'])
            getSnapshotMock.mockResolvedValue({
                savedAt: Date.now() - 60_000,
                voiceChannelId: 'vc-1',
            })

            await restoreSessionsOnStartup(clientWith('g1'))

            await flushPromises()
            expect(settleRestartNoticeMock).not.toHaveBeenCalled()
        })
    })
})

describe('restoreSessionsOnStartup after a per-guild handover', () => {
    const fresh = { savedAt: Date.now() - 1_000, voiceChannelId: 'vc-1' }

    beforeEach(() => {
        jest.clearAllMocks()
        recoveryController.current = new AbortController()
        isStayConnectedMock.mockResolvedValue(false)
        restoresSettledMock.mockResolvedValue(undefined)
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 1,
            sessionSnapshotId: 's1',
        })
    })
    afterEach(() => resetGuildHandoverStateForTests())

    function withLiveQueue(client: CustomClient, live: boolean): CustomClient {
        const nodes = (client.player as unknown as { nodes: object }).nodes
        Object.assign(nodes, {
            get: () =>
                live
                    ? {
                          deleted: false,
                          currentTrack: { title: 't' },
                          tracks: { size: 0 },
                      }
                    : undefined,
        })
        return client
    }

    it('does not restore again a received guild that already plays here', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue(fresh)
        markGuildReceived('g1')

        await restoreSessionsOnStartup(withLiveQueue(clientWith('g1'), true))

        expect(getSnapshotMock).not.toHaveBeenCalled()
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    it('retries a received guild whose restore did not bring it back', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue(fresh)
        markGuildReceived('g1')

        await restoreSessionsOnStartup(withLiveQueue(clientWith('g1'), false))

        expect(restoreSnapshotMock).toHaveBeenCalledTimes(1)
    })

    it('waits for a received guild still restoring, then leaves it alone', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue(fresh)
        markGuildReceived('g1')
        let live = false
        const client = clientWith('g1')
        Object.assign((client.player as unknown as { nodes: object }).nodes, {
            get: () =>
                live
                    ? {
                          deleted: false,
                          currentTrack: { title: 't' },
                          tracks: { size: 0 },
                      }
                    : undefined,
        })
        let finish: (v: boolean) => void = () => undefined
        setGuildReceiving(
            'g1',
            new Promise<boolean>((resolve) => (finish = resolve)),
        )

        const sweep = restoreSessionsOnStartup(client)
        await flushPromises()
        expect(getSnapshotMock).not.toHaveBeenCalled()
        live = true
        finish(true)
        await sweep

        expect(restoreSnapshotMock).not.toHaveBeenCalled()
    })

    it('a retry of a received guild records no second loss', async () => {
        listGuildIdsMock.mockResolvedValue(['g1'])
        getSnapshotMock.mockResolvedValue({
            ...fresh,
            currentTrack: { title: 'Song', author: 'Artist', url: 'https://x' },
        })
        restoreSnapshotMock.mockResolvedValue({
            restoredCount: 0,
            sessionSnapshotId: null,
        })
        markGuildReceived('g1')

        await restoreSessionsOnStartup(
            withLiveQueue(clientWith('g1', true, 2), false),
        )
        await flushPromises()

        expect(restoreSnapshotMock).toHaveBeenCalledTimes(1)
        expect(recordSessionEndMock).not.toHaveBeenCalled()
    })

    it('restoreGuildSession restores one guild and says so', async () => {
        getSnapshotMock.mockResolvedValue(fresh)
        await expect(restoreGuildSession(clientWith('g1'), 'g1')).resolves.toBe(
            true,
        )
        getSnapshotMock.mockResolvedValue(null)
        await expect(restoreGuildSession(clientWith('g1'), 'g1')).resolves.toBe(
            false,
        )
    })
})
