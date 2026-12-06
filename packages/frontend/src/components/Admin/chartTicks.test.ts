import { describe, expect, test } from 'vitest'
import { axisTicks } from './chartTicks'

describe('axisTicks', () => {
    test('prints every bucket when there are few', () => {
        expect(axisTicks(7)).toEqual([0, 1, 2, 3, 4, 5, 6])
    })

    test('always ends on the last bucket', () => {
        // 30 days: every 5th day, then the last one.
        expect(axisTicks(30)).toEqual([0, 5, 10, 15, 20, 25, 29])
    })

    test('drops a label that would sit on top of the last one', () => {
        // 14 days: 0, 2, ..., 12, and 13 is too close to 12.
        expect(axisTicks(14)).toEqual([0, 2, 4, 6, 8, 10, 13])
    })

    test('nothing to label', () => {
        expect(axisTicks(0)).toEqual([])
    })
})
