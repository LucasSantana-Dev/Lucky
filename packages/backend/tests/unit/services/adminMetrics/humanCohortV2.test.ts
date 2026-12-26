import { describe, expect, it } from '@jest/globals'
import {
    humanCohortV2,
    type RequestEvidence,
} from '../../../../src/services/adminMetrics/humanCohortV2'

const day = 86_400_000
const join = Date.UTC(2026, 11, 1, 15, 30)
const at = (days: number) => join + days * day
function request(
    key: string,
    offset: number,
    origin: RequestEvidence['origin'] = 'human',
): RequestEvidence {
    return { key, origin, requestedAt: at(offset), startedAt: at(offset) }
}
const first = request('first', 0)
const second = request('second', 7)
const fourth = request('fourth', 21)
const measure = (rows: RequestEvidence[], age = 28, coverage = 0) =>
    humanCohortV2(join, at(coverage), at(age), rows)

describe('human Guild cohort v2', () => {
    it('requires a linked human start, even with a successful command and other playback', () => {
        expect(
            measure([
                { ...first, startedAt: null },
                request('auto', 1, 'autoplay'),
                request('unknown', 2, 'unknown'),
                request('', 3),
            ]),
        ).toEqual([false, false, false])
    })
    it('distinguishes two active days from a new request next week', () => {
        expect(
            measure([
                first,
                request('day2', 1),
                { ...first, startedAt: at(8) },
                request('repeat', 9, 'repeat'),
            ]),
        ).toEqual([true, false, false])
    })
    it('counts only the first start per key when retries arrive out of order', () => {
        expect(measure([request('first', 8), first])).toEqual([
            true,
            false,
            false,
        ])
    })
    it('requires activation and treats week four independently', () => {
        expect(measure([second, fourth])).toEqual([false, false, false])
        expect(measure([first, fourth])).toEqual([true, false, true])
    })
    it('uses complete windows since installation with continuous coverage', () => {
        const rows = [first, second, fourth]
        expect(measure(rows, 6.99)).toEqual([null, null, null])
        expect(measure(rows, 7)).toEqual([true, null, null])
        expect(measure(rows, 14)).toEqual([true, true, null])
        expect(measure(rows, 28)).toEqual([true, true, true])
        expect(measure(rows, 28, 1)).toEqual([null, null, null])
    })
    it('rejects starts outside the request window and invalid ordering', () => {
        expect(
            measure([request('early', -1), { ...first, startedAt: at(7) }]),
        ).toEqual([false, false, false])
        expect(
            measure([
                first,
                { ...second, startedAt: at(14) },
                { ...fourth, startedAt: at(20) },
                request('late', 28),
            ]),
        ).toEqual([true, false, false])
    })
})
