import { describe, expect, test } from 'vitest'
import { filterSessions } from './liveSessions'
import type { OpsLiveSession } from '@/types/operations'

const s = (over: Partial<OpsLiveSession>): OpsLiveSession => ({
    guildId: '1',
    guildName: 'A',
    external: true,
    status: 'playing',
    minutesActive: 10,
    listeners: 1,
    peakListeners: 1,
    tracks: 1,
    autoplayPct: 0,
    skips: 0,
    errors: 0,
    queued: 0,
    currentTrack: '',
    ...over,
})
const list = [
    s({ guildId: 'a', listeners: 2, minutesActive: 90, tracks: 3 }),
    s({
        guildId: 'b',
        listeners: 5,
        minutesActive: 5,
        tracks: 30,
        external: false,
    }),
    s({
        guildId: 'c',
        listeners: 1,
        minutesActive: 40,
        tracks: 8,
        status: 'paused',
    }),
]
const ids = (r: OpsLiveSession[]) => r.map((x) => x.guildId)

describe('filterSessions', () => {
    test('sorts by listeners, duration or tracks, high first', () => {
        expect(ids(filterSessions(list, 'all', 'all', 'listeners'))).toEqual([
            'b',
            'a',
            'c',
        ])
        expect(ids(filterSessions(list, 'all', 'all', 'duration'))).toEqual([
            'a',
            'c',
            'b',
        ])
        expect(ids(filterSessions(list, 'all', 'all', 'tracks'))).toEqual([
            'b',
            'c',
            'a',
        ])
    })
    test('filters by origin and status', () => {
        expect(
            ids(filterSessions(list, 'internal', 'all', 'listeners')),
        ).toEqual(['b'])
        expect(
            ids(filterSessions(list, 'external', 'paused', 'listeners')),
        ).toEqual(['c'])
    })
})
