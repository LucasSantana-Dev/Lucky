import { describe, expect, test } from 'vitest'
import {
    computeDelta,
    csvCell,
    formatDeltaPct,
    formatMs,
    formatRate,
    formatRelative,
    splitDuration,
    toCsv,
} from './adminFormat'

describe('computeDelta', () => {
    test('a rise is good when higher is better', () => {
        expect(computeDelta(120, 100)).toEqual({
            direction: 'up',
            pct: 20,
            tone: 'good',
        })
    })

    test('a rise is bad when lower is better (error rate, response time)', () => {
        expect(computeDelta(0.03, 0.02, 'down')).toMatchObject({
            direction: 'up',
            tone: 'bad',
        })
        expect(computeDelta(1500, 1800, 'down')).toMatchObject({
            direction: 'down',
            tone: 'good',
        })
    })

    test('neutral metrics never get a tone', () => {
        expect(computeDelta(0.4, 0.3, 'none').tone).toBe('neutral')
    })

    test('no previous value reads as new, zero to zero as flat', () => {
        expect(computeDelta(5, 0)).toEqual({
            direction: 'new',
            pct: null,
            tone: 'good',
        })
        expect(computeDelta(0, 0).direction).toBe('flat')
    })

    test('under half a percent is no change', () => {
        expect(computeDelta(1002, 1000).direction).toBe('flat')
    })
})

describe('formatters', () => {
    test('use the locale', () => {
        expect(formatRate('pt-BR', 0.123)).toBe('12,3%')
        expect(formatRate('en', 0.123)).toBe('12.3%')
        expect(formatDeltaPct('en', 12.34)).toBe('+12%')
        expect(formatDeltaPct('en', -4.2)).toBe('-4.2%')
        expect(formatMs('pt-BR', 850)).toBe('850 ms')
        expect(formatMs('pt-BR', 1250)).toBe('1,3 s')
    })

    test('relative time picks the largest unit', () => {
        const now = Date.parse('2026-12-06T12:00:00Z')
        expect(formatRelative('en', '2026-12-03T12:00:00Z', now)).toBe(
            '3 days ago',
        )
        expect(formatRelative('pt-BR', '2026-12-06T11:00:00Z', now)).toBe(
            'há 1 hora',
        )
        expect(formatRelative('en', null, now)).toBeNull()
    })

    test('splitDuration', () => {
        expect(splitDuration(90061)).toEqual({ days: 1, hours: 1, minutes: 1 })
    })
})

describe('csv', () => {
    test('quotes cells with commas, quotes and newlines', () => {
        expect(csvCell('a,b')).toBe('"a,b"')
        expect(csvCell('say "hi"')).toBe('"say ""hi"""')
        expect(csvCell('line one\nline two')).toBe('"line one\nline two"')
        expect(csvCell('crlf\r\nnext')).toBe('"crlf\r\nnext"')
        expect(csvCell(null)).toBe('')
    })

    test('neutralises spreadsheet formulas', () => {
        expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)")
        expect(csvCell('  =SUM(A1)')).toBe("'  =SUM(A1)")
        expect(csvCell('\t@cmd')).toBe("'\t@cmd")
        expect(csvCell('\u0001+1')).toBe("'\u0001+1")
        expect(csvCell('  plain')).toBe('  plain')
        expect(csvCell(-3)).toBe('-3')
    })

    test('joins header and rows', () => {
        expect(
            toCsv(
                ['a', 'b'],
                [
                    [1, 'x'],
                    [2, null],
                ],
            ),
        ).toBe('a,b\n1,x\n2,')
    })
})
