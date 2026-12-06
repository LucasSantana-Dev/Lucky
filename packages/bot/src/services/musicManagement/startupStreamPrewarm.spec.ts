const listGuildIds = jest.fn()
const getSnapshot = jest.fn()
const prewarmTrackStream = jest.fn()
const restoreEnabled = { value: true }

jest.mock('@lucky/shared/config', () => ({
    ENVIRONMENT_CONFIG: {
        MUSIC: {
            get SESSION_RESTORE_ENABLED() {
                return restoreEnabled.value
            },
        },
    },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))
jest.mock('../musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        listGuildIds: (...args: unknown[]) => listGuildIds(...args),
        getSnapshot: (...args: unknown[]) => getSnapshot(...args),
    },
}))
jest.mock('../../handlers/player/nextTrackPrewarm', () => ({
    prewarmTrackStream: (...args: unknown[]) => prewarmTrackStream(...args),
}))

import { warnLog } from '@lucky/shared/utils'
import {
    prewarmGuildSnapshotStream,
    prewarmSnapshotStreams,
    STARTUP_PREWARM_MAX_READS,
    STARTUP_PREWARM_MAX_SESSIONS,
} from './startupStreamPrewarm'

const NOW = 1_800_000_000_000
const track = (extra: Record<string, unknown> = {}) => ({
    title: 'Song',
    author: 'Artist',
    url: 'https://www.youtube.com/watch?v=abc',
    duration: '3:00',
    source: 'youtube',
    ...extra,
})
const snapshot = (guildId: string, extra: Record<string, unknown> = {}) => ({
    sessionSnapshotId: `s-${guildId}`,
    guildId,
    savedAt: NOW - 5_000,
    currentTrack: track(),
    upcomingTracks: [],
    voiceChannelId: 'vc',
    ...extra,
})

describe('prewarmSnapshotStreams', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        restoreEnabled.value = true
        prewarmTrackStream.mockResolvedValue(true)
    })

    it('starts the current track of each fresh saved session', async () => {
        listGuildIds.mockResolvedValue(['g1', 'g2'])
        getSnapshot.mockImplementation(async (id: string) => snapshot(id))

        await expect(prewarmSnapshotStreams(NOW)).resolves.toBe(2)

        expect(prewarmTrackStream).toHaveBeenCalledWith('g1', track())
        expect(prewarmTrackStream).toHaveBeenCalledWith('g2', track())
    })

    it('skips sessions with no current track, a paused track or an old snapshot', async () => {
        listGuildIds.mockResolvedValue(['empty', 'paused', 'old', 'ok'])
        getSnapshot.mockImplementation(async (id: string) => {
            if (id === 'empty') return snapshot(id, { currentTrack: null })
            if (id === 'paused')
                return snapshot(id, { currentTrack: track({ paused: true }) })
            if (id === 'old')
                return snapshot(id, { savedAt: NOW - 31 * 60 * 1_000 })
            return snapshot(id)
        })

        await expect(prewarmSnapshotStreams(NOW)).resolves.toBe(1)

        expect(prewarmTrackStream).toHaveBeenCalledTimes(1)
        expect(prewarmTrackStream).toHaveBeenCalledWith('ok', track())
    })

    it('skips a track the restore would drop because little of it is left', async () => {
        listGuildIds.mockResolvedValue(['ending', 'ok'])
        getSnapshot.mockImplementation(async (id: string) =>
            id === 'ending'
                ? snapshot(id, {
                      currentTrack: track({
                          positionMs: 178_000,
                          durationMs: 180_000,
                      }),
                  })
                : snapshot(id),
        )

        await expect(prewarmSnapshotStreams(NOW)).resolves.toBe(1)
        expect(prewarmTrackStream).toHaveBeenCalledWith('ok', track())
    })

    it('fills the cap with the most recently saved sessions, newest first', async () => {
        const ageById: Record<string, number> = {
            old1: 600_000,
            new1: 3_000,
            old2: 500_000,
            new2: 2_000,
            new3: 1_000,
        }
        listGuildIds.mockResolvedValue(Object.keys(ageById))
        getSnapshot.mockImplementation(async (id: string) =>
            snapshot(id, { savedAt: NOW - ageById[id] }),
        )

        await prewarmSnapshotStreams(NOW)

        expect(prewarmTrackStream.mock.calls.map((call) => call[0])).toEqual([
            'new3',
            'new2',
            'new1',
        ])
    })

    it('does not count a track it could not start a stream for', async () => {
        listGuildIds.mockResolvedValue(['g1'])
        getSnapshot.mockResolvedValue(snapshot('g1'))
        prewarmTrackStream.mockResolvedValue(false)

        await expect(prewarmSnapshotStreams(NOW)).resolves.toBe(0)
    })

    it('stops at the session cap so the boot keeps its CPU', async () => {
        const ids = Array.from(
            { length: STARTUP_PREWARM_MAX_SESSIONS + 2 },
            (_, i) => `g${i}`,
        )
        listGuildIds.mockResolvedValue(ids)
        getSnapshot.mockImplementation(async (id: string) => snapshot(id))

        await expect(prewarmSnapshotStreams(NOW)).resolves.toBe(
            STARTUP_PREWARM_MAX_SESSIONS,
        )
        expect(prewarmTrackStream).toHaveBeenCalledTimes(
            STARTUP_PREWARM_MAX_SESSIONS,
        )
    })

    it('reads at most STARTUP_PREWARM_MAX_READS saved sessions', async () => {
        listGuildIds.mockResolvedValue(
            Array.from(
                { length: STARTUP_PREWARM_MAX_READS + 10 },
                (_, i) => `g${i}`,
            ),
        )
        getSnapshot.mockResolvedValue(null)

        await prewarmSnapshotStreams(NOW)

        expect(getSnapshot).toHaveBeenCalledTimes(STARTUP_PREWARM_MAX_READS)
    })

    it('does nothing when session restore is off', async () => {
        restoreEnabled.value = false

        await expect(prewarmSnapshotStreams(NOW)).resolves.toBe(0)
        expect(listGuildIds).not.toHaveBeenCalled()
    })

    it('never throws when the saved sessions cannot be read', async () => {
        listGuildIds.mockRejectedValue(new Error('db down'))

        await expect(prewarmSnapshotStreams(NOW)).resolves.toBe(0)
        expect(warnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Startup prewarm: could not read the saved sessions',
            }),
        )
    })
})

describe('prewarmGuildSnapshotStream', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        restoreEnabled.value = true
        prewarmTrackStream.mockResolvedValue(true)
    })

    it('starts the current track of the guild just handed over', async () => {
        getSnapshot.mockResolvedValue(snapshot('g1'))
        await expect(prewarmGuildSnapshotStream('g1', NOW)).resolves.toBe(true)
        expect(prewarmTrackStream).toHaveBeenCalledWith('g1', track())
    })

    it('skips a paused, missing or stale session, and a read error', async () => {
        getSnapshot.mockResolvedValueOnce(
            snapshot('g1', { currentTrack: track({ paused: true }) }),
        )
        await expect(prewarmGuildSnapshotStream('g1', NOW)).resolves.toBe(false)
        getSnapshot.mockResolvedValueOnce(null)
        await expect(prewarmGuildSnapshotStream('g1', NOW)).resolves.toBe(false)
        getSnapshot.mockResolvedValueOnce(
            snapshot('g1', { savedAt: NOW - 31 * 60_000 }),
        )
        await expect(prewarmGuildSnapshotStream('g1', NOW)).resolves.toBe(false)
        getSnapshot.mockRejectedValueOnce(new Error('db'))
        await expect(prewarmGuildSnapshotStream('g1', NOW)).resolves.toBe(false)
        expect(prewarmTrackStream).not.toHaveBeenCalled()
    })
})
