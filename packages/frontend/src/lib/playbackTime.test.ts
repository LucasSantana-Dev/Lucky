import { describe, expect, test } from 'vitest'
import { formatPlaybackTime } from './playbackTime'

describe('formatPlaybackTime', () => {
    test.each([
        [0, '0:00'],
        [999, '0:00'],
        [74_500, '1:14'],
        // Purple Rain (2015 Paisley Park Remaster): 8:41, not 8750:00.
        [521_000, '8:41'],
        [3_600_000, '1:00:00'],
        [3_725_000, '1:02:05'],
        [-5, '0:00'],
        [Number.NaN, '0:00'],
    ])('%d ms is %s', (ms, text) => {
        expect(formatPlaybackTime(ms)).toBe(text)
    })
})
