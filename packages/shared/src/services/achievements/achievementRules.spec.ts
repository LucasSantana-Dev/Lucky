import { describe, expect, it } from '@jest/globals'
import {
    DISCOVERER_WINDOW_MARGIN_MS,
    findDiscoveries,
    longestDailyStreak,
    type RequestRow,
} from './achievementRules'

const DAY = 24 * 60 * 60 * 1000
const START = new Date('2026-11-01T00:00:00Z')

function at(days: number, hours = 12): Date {
    return new Date(START.getTime() + days * DAY + hours * 60 * 60 * 1000)
}

function row(
    playedBy: string,
    days: number,
    artist = 'Rosalía',
    guildId = 'g1',
): RequestRow {
    return {
        guildId,
        playedBy,
        playedAt: at(days),
        artistKey: artist.toLowerCase(),
        artistName: artist,
    }
}

describe('longestDailyStreak', () => {
    it('is zero without requests', () => {
        expect(longestDailyStreak([])).toBe(0)
    })

    it('counts consecutive UTC days once each, in any order', () => {
        const dates = [at(3), at(1), at(2, 1), at(2, 23), at(5)]
        expect(longestDailyStreak(dates)).toBe(3)
    })

    it('breaks the run on a missed day', () => {
        const dates = [0, 1, 2, 4, 5, 6, 7, 8].map((d) => at(d))
        expect(longestDailyStreak(dates)).toBe(5)
    })
})

describe('findDiscoveries', () => {
    const margin = DISCOVERER_WINDOW_MARGIN_MS / DAY

    it('credits the first requester once two other members follow', () => {
        const found = findDiscoveries(
            [
                row('bob', margin + 3),
                row('ana', margin + 1),
                row('cid', margin + 4),
                row('ana', margin + 5),
            ],
            START,
        )
        expect(found).toEqual([
            {
                guildId: 'g1',
                userId: 'ana',
                artistName: 'Rosalía',
                followers: 2,
            },
        ])
    })

    it('needs two different followers, not two requests from one', () => {
        const found = findDiscoveries(
            [
                row('ana', margin + 1),
                row('bob', margin + 2),
                row('bob', margin + 3),
            ],
            START,
        )
        expect(found).toEqual([])
    })

    it('skips artists first seen near the start of the history window', () => {
        const found = findDiscoveries(
            [
                row('ana', margin - 1),
                row('bob', margin + 2),
                row('cid', margin + 3),
            ],
            START,
        )
        expect(found).toEqual([])
    })

    it('keeps servers and artists apart', () => {
        const found = findDiscoveries(
            [
                row('ana', margin + 1, 'Rosalía', 'g1'),
                row('bob', margin + 2, 'Rosalía', 'g2'),
                row('cid', margin + 3, 'Rosalía', 'g2'),
                row('bob', margin + 2, 'Björk', 'g1'),
            ],
            START,
        )
        expect(found).toEqual([])
    })

    it('ignores rows without an artist key', () => {
        const rows = [
            row('ana', margin + 1),
            row('bob', margin + 2),
            row('cid', margin + 3),
        ]
        for (const r of rows) r.artistKey = ''
        expect(findDiscoveries(rows, START)).toEqual([])
    })
})
