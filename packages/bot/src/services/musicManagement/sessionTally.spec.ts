import type { Track } from 'discord-player'
import {
    noteSessionSkip,
    noteSessionTrackStart,
    resetActiveSessionsForTests,
    takeSession,
} from './activeSessions'
import {
    carrySessionTally,
    currentBootId,
    exportSessionTally,
    parseSessionTally,
    resetCarriedTalliesForTests,
    type SessionTally,
} from './sessionTally'
import {
    noteSessionTrackSource,
    noteTrackEnd,
    takeSessionSources,
    takeSkipStreak,
} from '../../handlers/player/autoplayOutcomeTracking'

jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    errorLog: jest.fn(),
    runWithLogContext: (_ctx: unknown, fn: () => unknown) => fn(),
}))

jest.mock('./internalGuilds', () => ({
    getInternalGuildIds: () => new Set<string>(),
}))

jest.mock('../musicRecommendation/feedbackService', () => ({
    recommendationFeedbackService: {},
}))

const MINUTE = 60_000

function track(id: string, isAutoplay = false): Track {
    return { id, metadata: { isAutoplay } } as unknown as Track
}

function fromOldBot(overrides: Partial<SessionTally> = {}): SessionTally {
    return {
        bootId: 'old-bot',
        startedAt: 0,
        tracks: 12,
        autoplayTracks: 4,
        skips: 2,
        errors: 1,
        peakListeners: 5,
        sourceTracks: 12,
        youtubeTracks: 9,
        streakSkips: 1,
        streakAutoplaySkips: 1,
        currentTrackCounted: true,
        ...overrides,
    }
}

afterEach(() => {
    resetActiveSessionsForTests()
    resetCarriedTalliesForTests()
    takeSessionSources('g1')
    takeSkipStreak('g1')
})

describe('session tally across a deploy', () => {
    it('goes on with the session the old bot started instead of a new one', () => {
        // The new bot restored the session at 90 min and played one track.
        const now = 90 * MINUTE
        expect(carrySessionTally('g1', fromOldBot(), now)).toBe(true)
        noteSessionTrackStart('g1', track('next', true), 3, now)

        expect(takeSession('g1', now + 10 * MINUTE)).toMatchObject({
            minutesActive: 100,
            peakListeners: 5,
            autoplayTracks: 5,
        })
        expect(takeSessionSources('g1')).toEqual({
            tracks: 12,
            youtubeTracks: 9,
        })
        expect(takeSkipStreak('g1')).toEqual({ skips: 1, autoplaySkips: 1 })
    })

    it('does not count the resumed track again', () => {
        carrySessionTally('g1', fromOldBot({ tracks: 3 }), 10 * MINUTE)
        noteSessionTrackStart('g1', track('resumed'), 2, 10 * MINUTE, true)
        noteSessionTrackStart('g1', track('after'), 2, 14 * MINUTE)

        const tally = exportSessionTally('g1', 'after')
        expect(tally).toMatchObject({ tracks: 4, currentTrackCounted: true })
    })

    it('ignores a tally this same process wrote (in-process recovery)', () => {
        noteSessionTrackStart('g1', track('a'), 1, 0)
        const own = exportSessionTally('g1', 'a')
        expect(own?.bootId).toBe(currentBootId())

        expect(carrySessionTally('g1', own, MINUTE)).toBe(false)
        expect(exportSessionTally('g1')).toMatchObject({ tracks: 1 })
    })

    it('keeps one private end key across saves and handover, then rotates it', () => {
        noteSessionTrackStart('g1', track('a'), 1, 0)
        const first = exportSessionTally('g1')
        expect(first?.sessionEndKey).toBeDefined()
        expect(exportSessionTally('g1')?.sessionEndKey).toBe(
            first?.sessionEndKey,
        )
        expect(takeSession('g1')).not.toHaveProperty('sessionEndKey')
        carrySessionTally(
            'g1',
            fromOldBot({ sessionEndKey: first?.sessionEndKey }),
        )
        expect(exportSessionTally('g1')?.sessionEndKey).toBe(
            first?.sessionEndKey,
        )
        takeSession('g1')
        noteSessionTrackStart('g1', track('a'), 1, 0)
        expect(exportSessionTally('g1')?.sessionEndKey).not.toBe(
            first?.sessionEndKey,
        )
    })

    it('exports what the snapshot needs, without taking it', () => {
        noteSessionTrackStart('g1', track('a'), 2, 0)
        noteSessionTrackSource('g1', true)
        noteSessionSkip('g1')
        noteTrackEnd('g1', { skipped: true, autoplay: false })
        noteSessionTrackStart('g1', track('b', true), 4, MINUTE)
        noteSessionTrackSource('g1', false)

        expect(exportSessionTally('g1', 'b')).toEqual({
            bootId: currentBootId(),
            sessionEndKey: expect.any(String),
            startedAt: 0,
            tracks: 2,
            autoplayTracks: 1,
            skips: 1,
            errors: 0,
            peakListeners: 4,
            sourceTracks: 2,
            youtubeTracks: 1,
            streakSkips: 1,
            streakAutoplaySkips: 0,
            currentTrackCounted: true,
        })
        expect(exportSessionTally('g1', 'a')?.currentTrackCounted).toBe(false)
        // Still there for the session end.
        expect(takeSession('g1', MINUTE)).toBeDefined()
    })

    it('adds the same tally only once (a retried restore)', () => {
        expect(carrySessionTally('g1', fromOldBot(), MINUTE)).toBe(true)
        expect(carrySessionTally('g1', fromOldBot(), MINUTE)).toBe(false)
        expect(exportSessionTally('g1')).toMatchObject({ tracks: 12 })
    })

    it('has nothing to export for a guild with no session', () => {
        expect(exportSessionTally('nobody')).toBeUndefined()
    })

    it('keeps this process start when the old one is in the future (clock skew)', () => {
        carrySessionTally('g1', fromOldBot({ startedAt: 50 * MINUTE }), MINUTE)
        expect(takeSession('g1', 2 * MINUTE)?.minutesActive).toBe(1)
    })
})

describe('parseSessionTally', () => {
    it.each(['invalid', 123, {}, '00000000-0000-0000-0000-000000000000'])(
        'drops malformed private keys without losing counts (%p)',
        (sessionEndKey) => {
            const tally = parseSessionTally({ ...fromOldBot(), sessionEndKey })
            expect(tally?.tracks).toBe(fromOldBot().tracks)
            expect(tally?.sessionEndKey).toBeUndefined()
        },
    )
    it('reads a tally back from snapshot JSON', () => {
        const tally = fromOldBot()
        expect(parseSessionTally(JSON.parse(JSON.stringify(tally)))).toEqual(
            tally,
        )
    })

    it.each([
        ['nothing', undefined],
        ['a string', 'tally'],
        ['no boot id', { ...fromOldBot(), bootId: 1 }],
        ['a missing count', { ...fromOldBot(), tracks: undefined }],
        ['a negative count', { ...fromOldBot(), skips: -1 }],
    ])('rejects %s', (_label, value) => {
        expect(parseSessionTally(value)).toBeUndefined()
    })
})
