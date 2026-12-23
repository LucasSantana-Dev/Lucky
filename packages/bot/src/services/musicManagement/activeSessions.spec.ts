import { partial } from '../../../tests/utils/partial.js'
const infoLog = jest.fn()
const errorLog = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => infoLog(...args),
    errorLog: (...args: unknown[]) => errorLog(...args),
    debugLog: jest.fn(),
    runWithLogContext: (_ctx: unknown, fn: () => unknown) => fn(),
}))
const redisSet = jest.fn()
const redisLpush = jest.fn()
const redisLtrim = jest.fn()
const redisExpire = jest.fn()
jest.mock('@lucky/shared/services', () => ({
    redisClient: {
        set: (...args: unknown[]) => redisSet(...args),
        lpush: (...args: unknown[]) => redisLpush(...args),
        ltrim: (...args: unknown[]) => redisLtrim(...args),
        expire: (...args: unknown[]) => redisExpire(...args),
    },
}))

import type { Track } from 'discord-player'
import {
    buildActiveSessionsReport,
    getActiveSessionsReportIntervalMs,
    getInternalGuildIds,
    logActiveSessionsReport,
    noteSessionError,
    noteSessionSkip,
    noteSessionTrackStart,
    resetActiveSessionsForTests,
    takeSession,
} from './activeSessions'
import {
    buildLiveSessionsSnapshot,
    publishLiveSessionsSnapshot,
} from './liveSessionsPublisher'
import { markPausedOnEmpty } from './pausedOnEmpty'

const INTERNAL = '1091067952599674980'
const EXTERNAL = '1288739680602427445'
const T0 = 1_000_000_000

type QueueOptions = {
    playing?: boolean
    paused?: boolean
    connected?: boolean
    track?: string | null
    humans?: number
    bots?: number
    queued?: number
    deaf?: number
}

function makeQueue(id: string, name: string, options: QueueOptions = {}) {
    const {
        playing = true,
        paused = false,
        connected = true,
        track = 'Song',
        humans = 2,
        bots = 1,
        queued = 3,
        deaf = 0,
    } = options
    const members = new Map<
        string,
        { user: { bot: boolean }; voice?: { deaf: boolean } }
    >()
    for (let i = 0; i < humans; i++)
        members.set(`h${i}`, { user: { bot: false } })
    for (let i = 0; i < deaf; i++)
        members.set(`d${i}`, { user: { bot: false }, voice: { deaf: true } })
    for (let i = 0; i < bots; i++) members.set(`b${i}`, { user: { bot: true } })
    return partial({
        guild: { id, name },
        currentTrack: track === null ? null : { title: track },
        channel: { members },
        connection: connected ? {} : undefined,
        node: { isPlaying: () => playing, isPaused: () => paused },
        tracks: { size: queued },
    })
}

const track = (autoplay = false) =>
    ({ metadata: autoplay ? { isAutoplay: true } : {} }) as unknown as Track

function sources(queues: unknown[], guildIds: string[]) {
    return {
        guilds: () => guildIds.map((id) => ({ id, name: id })),
        queues: () => partial(queues),
    }
}

describe('activeSessions', () => {
    const env = process.env

    beforeEach(() => {
        jest.clearAllMocks()
        resetActiveSessionsForTests()
        process.env = { ...env }
        delete process.env.INTERNAL_GUILD_IDS
        delete process.env.ACTIVE_SESSIONS_REPORT_INTERVAL_MS
    })

    afterAll(() => {
        process.env = env
    })

    it('treats the owner servers as internal by default and honours INTERNAL_GUILD_IDS', () => {
        expect(getInternalGuildIds().has(INTERNAL)).toBe(true)
        process.env.INTERNAL_GUILD_IDS = ` ${EXTERNAL} , not-an-id`
        const ids = getInternalGuildIds()
        expect([...ids]).toEqual([EXTERNAL])
    })

    it('reads the interval from the env with a floor of one minute', () => {
        expect(getActiveSessionsReportIntervalMs()).toBe(600_000)
        process.env.ACTIVE_SESSIONS_REPORT_INTERVAL_MS = '1000'
        expect(getActiveSessionsReportIntervalMs()).toBe(60_000)
        process.env.ACTIVE_SESSIONS_REPORT_INTERVAL_MS = 'abc'
        expect(getActiveSessionsReportIntervalMs()).toBe(600_000)
    })

    it('reports totals and per-session numbers, external servers first', () => {
        noteSessionTrackStart(INTERNAL, track(), 3, T0)
        noteSessionTrackStart(EXTERNAL, track(), 2, T0 + 60_000)
        noteSessionTrackStart(EXTERNAL, track(true), 4, T0 + 120_000)
        noteSessionTrackStart(EXTERNAL, track(true), 1, T0 + 180_000)
        noteSessionTrackStart(EXTERNAL, track(), 1, T0 + 240_000)
        noteSessionSkip(EXTERNAL)
        noteSessionError(EXTERNAL)

        const report = buildActiveSessionsReport(
            sources(
                [
                    makeQueue(INTERNAL, 'Job'),
                    makeQueue(EXTERNAL, 'Game Room', { humans: 3 }),
                    // Not live: no voice connection and nothing playing.
                    makeQueue('3', 'Gone', {
                        playing: false,
                        connected: false,
                    }),
                ],
                [INTERNAL, EXTERNAL, '3', '4'],
            ),
            new Set([INTERNAL]),
            T0 + 81 * 60_000,
        )

        expect(report).toMatchObject({
            totalGuilds: 4,
            externalGuilds: 3,
            activeSessions: 2,
            externalSessions: 1,
            internalSessions: 1,
            listeners: 5,
            externalListeners: 3,
            externalGuildNames: 'Game Room',
        })
        expect(report.lines[0]).toEqual({
            guildId: EXTERNAL,
            guildName: 'Game Room',
            external: true,
            status: 'playing',
            minutesActive: 80,
            listeners: 3,
            peakListeners: 4,
            tracks: 4,
            autoplayPct: 50,
            skips: 1,
            errors: 1,
            queued: 3,
            currentTrack: 'Song',
        })
        expect(report.lines[1]).toMatchObject({
            guildName: 'Job',
            external: false,
            minutesActive: 81,
        })
        expect(report.summary).toBe(
            '2 active sessions (1 external) in 4 guilds (3 external). ' +
                'Game Room, 1h20, 3 listening, 4 tracks, 50% autoplay, 1 skips, 1 errors | ' +
                'Job (internal), 1h21, 2 listening, 1 tracks, 0% autoplay',
        )
    })

    it('marks a paused session and one connected with nothing playing', () => {
        const report = buildActiveSessionsReport(
            sources(
                [
                    makeQueue('1', 'A', { playing: false, paused: true }),
                    makeQueue('2', 'B', { playing: false }),
                ],
                ['1', '2'],
            ),
            new Set(),
            T0,
        )
        expect(report.lines.map((line) => line.status).sort()).toEqual([
            'idle',
            'paused',
        ])
        expect(report.lines[0]).toMatchObject({ tracks: 0, autoplayPct: 0 })
    })

    it('counts only sessions with listeners and lists the rest apart', () => {
        const waiting = makeQueue(EXTERNAL, 'Friends', {
            playing: false,
            paused: true,
            humans: 0,
        })
        markPausedOnEmpty(waiting)
        const report = buildActiveSessionsReport(
            sources(
                [
                    waiting,
                    // Still playing, but nobody or only deafened people there.
                    makeQueue('3', 'Empty', { humans: 0 }),
                    makeQueue('4', 'Deaf', { humans: 0, deaf: 2 }),
                    makeQueue('2', 'B', { playing: false, paused: true }),
                ],
                [EXTERNAL, '2', '3', '4'],
            ),
            new Set(),
            T0,
        )
        expect(report.lines.map((line) => line.status).sort()).toEqual([
            'paused',
            'playing',
            'playing',
            'waiting',
        ])
        expect(report).toMatchObject({
            activeSessions: 1,
            externalSessions: 1,
            internalSessions: 0,
            listeners: 2,
            externalGuildNames: 'B',
        })
        expect(report.summary).toMatch(
            /^1 active sessions .*\. B, paused, .*\. No listeners: .*Friends, waiting/,
        )
    })

    it('counts a connected session between tracks and sees listeners who joined mid-track', () => {
        noteSessionTrackStart(EXTERNAL, track(), 1, T0)
        const report = buildActiveSessionsReport(
            sources(
                [
                    makeQueue(EXTERNAL, 'Game Room', {
                        playing: false,
                        track: null,
                        queued: 2,
                        humans: 6,
                    }),
                ],
                [EXTERNAL],
            ),
            new Set(),
            T0,
        )
        expect(report.lines).toHaveLength(1)
        expect(report.lines[0]).toMatchObject({
            status: 'idle',
            listeners: 6,
            peakListeners: 6,
        })
        expect(takeSession(EXTERNAL, T0)?.peakListeners).toBe(6)
    })

    it('does not count deafened people as listening', () => {
        const report = buildActiveSessionsReport(
            sources(
                [makeQueue(EXTERNAL, 'Game Room', { humans: 1, deaf: 2 })],
                [EXTERNAL],
            ),
        )
        expect(report.lines[0].listeners).toBe(1)
    })

    it('summarises an empty bot with just the server count', () => {
        const report = buildActiveSessionsReport(
            sources([], [INTERNAL, EXTERNAL]),
            new Set([INTERNAL]),
        )
        expect(report.summary).toBe(
            '0 active sessions (0 external) in 2 guilds (1 external)',
        )
    })

    it('ignores a skip for a guild with no session', () => {
        noteSessionSkip('nope')
        expect(takeSession('nope')).toBeUndefined()
    })

    it('hands the session over once when it ends', () => {
        noteSessionTrackStart(EXTERNAL, track(true), 2, T0)
        noteSessionTrackStart(EXTERNAL, track(), 5, T0)
        expect(takeSession(EXTERNAL, T0 + 30 * 60_000)).toEqual({
            minutesActive: 30,
            peakListeners: 5,
            autoplayTracks: 1,
            external: true,
        })
        expect(takeSession(EXTERNAL)).toBeUndefined()
    })

    it('logs one totals line and one line per session', () => {
        noteSessionTrackStart(EXTERNAL, track(), 1)
        logActiveSessionsReport(
            sources([makeQueue(EXTERNAL, 'Game Room')], [EXTERNAL]),
        )
        expect(infoLog).toHaveBeenCalledTimes(2)
        expect(infoLog.mock.calls[0][0].message).toBe('Active music sessions')
        expect(infoLog.mock.calls[0][0].data).not.toHaveProperty('lines')
        expect(infoLog.mock.calls[0][0].data.activeSessions).toBe(1)
        expect(infoLog.mock.calls[1][0]).toMatchObject({
            message: 'Active music session',
            data: { guildName: 'Game Room', external: true },
        })
    })

    it('logs an error instead of throwing when a source fails', () => {
        logActiveSessionsReport({
            guilds: () => {
                throw new Error('boom')
            },
            queues: () => [],
        })
        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Active music sessions report failed',
            }),
        )
    })

    it('publishes a snapshot of now to Redis with a short TTL', async () => {
        noteSessionTrackStart(EXTERNAL, track(true), 2, T0)
        const src = sources([makeQueue(EXTERNAL, 'Game Room')], [EXTERNAL])
        const snapshot = buildLiveSessionsSnapshot(src, T0 + 5 * 60_000)
        expect(snapshot).toMatchObject({
            generatedAt: new Date(T0 + 5 * 60_000).toISOString(),
            totalGuilds: 1,
            activeSessions: 1,
            externalSessions: 1,
            sessions: [{ guildName: 'Game Room', minutesActive: 5 }],
        })
        expect(snapshot).not.toHaveProperty('summary')

        redisSet.mockResolvedValueOnce(true)
        await publishLiveSessionsSnapshot(src)
        expect(redisSet).toHaveBeenCalledWith(
            'bot:ops:liveSessions',
            expect.stringContaining('"guildName":"Game Room"'),
            180,
        )
        expect(redisLpush).not.toHaveBeenCalled()
    })

    it('adds a public sample with counts only when asked', async () => {
        noteSessionTrackStart(EXTERNAL, track(true), 2, T0)
        const src = sources([makeQueue(EXTERNAL, 'Game Room')], [EXTERNAL])
        redisSet.mockResolvedValueOnce(true)
        await publishLiveSessionsSnapshot(src, true)

        expect(redisLpush).toHaveBeenCalledTimes(1)
        const [key, raw] = redisLpush.mock.calls[0] as [string, string]
        expect(key).toBe('bot:public:liveHistory')
        const sample = JSON.parse(raw)
        expect(Object.keys(sample).sort()).toEqual([
            'listeners',
            'sessions',
            't',
        ])
        expect(sample.sessions).toBe(1)
        expect(raw).not.toContain('Game Room')
        expect(raw).not.toContain(EXTERNAL)
        expect(redisLtrim).toHaveBeenCalledWith(
            'bot:public:liveHistory',
            0,
            287,
        )
        expect(redisExpire).toHaveBeenCalledWith(
            'bot:public:liveHistory',
            26 * 60 * 60,
        )
    })

    it('swallows a Redis failure when publishing', async () => {
        redisSet.mockRejectedValueOnce(new Error('down'))
        await expect(
            publishLiveSessionsSnapshot(sources([], [])),
        ).resolves.toBeUndefined()
    })
})
