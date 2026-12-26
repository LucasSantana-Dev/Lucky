import { describe, expect, it } from '@jest/globals'
import {
    humanCohortV2,
    summarizeHumanCohortV2,
    type FirstInstallation,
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
function installation(
    requests: RequestEvidence[],
    overrides: Partial<FirstInstallation> = {},
): FirstInstallation {
    return {
        firstInstalledAt: join,
        firstLeftAt: null,
        firstRejoinedAt: null,
        coverage: { from: join, until: at(28) },
        requests,
        ...overrides,
    }
}
const measure = (rows: RequestEvidence[], age = 28, coverage = 0) =>
    humanCohortV2(
        installation(rows, {
            coverage: { from: at(coverage), until: at(age) },
        }),
        at(age),
    ).map((window) => window.success)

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

describe('first installation population', () => {
    const active = installation([first, second, fourth])
    const rejoined = installation([first, second, fourth], {
        firstLeftAt: at(3),
        firstRejoinedAt: at(6),
        coverage: { from: join, until: at(3) },
    })
    const left = installation([], {
        firstLeftAt: at(1),
        coverage: { from: join, until: at(1) },
    })
    it('keeps churn in both mature denominators and excludes later episodes', () => {
        const all = summarizeHumanCohortV2([active, rejoined, left], at(28))
        expect(all[1]).toEqual({
            mature: 3,
            unavailable: 0,
            activated: 2,
            successes: 1,
        })
        expect(all[2]).toEqual(all[1])
        expect(summarizeHumanCohortV2([active], at(28))[1]).toMatchObject({
            mature: 1,
            successes: 1,
        })
    })
    it('cuts off starts at LEAVE even with coverage after rejoin', () => {
        const queued = { ...second, startedAt: at(8) }
        const result = humanCohortV2(
            installation([first, queued, fourth], {
                firstLeftAt: at(8),
                firstRejoinedAt: at(9),
            }),
            at(28),
        )
        expect(result.map((w) => w.success)).toEqual([true, false, false])
        expect(
            humanCohortV2(
                installation([first, second], { firstLeftAt: at(8) }),
                at(28),
            ).map((w) => w.success),
        ).toEqual([true, true, false])
    })
    it('distinguishes immaturity, a gap and purged evidence without shrinking the population', () => {
        const gap = installation([first], {
            coverage: { from: join, until: at(10) },
        })
        const purged = installation([], { firstLeftAt: at(1), coverage: null })
        expect(humanCohortV2(left, at(13))[1]).toEqual({
            mature: false,
            success: null,
        })
        expect(humanCohortV2(gap, at(14))[1]).toEqual({
            mature: true,
            success: null,
        })
        expect(
            summarizeHumanCohortV2([active, purged, gap], at(14))[1],
        ).toEqual({
            mature: 3,
            unavailable: 2,
            activated: null,
            successes: null,
        })
        expect(summarizeHumanCohortV2([left], at(13))[1]).toEqual({
            mature: 0,
            unavailable: 0,
            activated: null,
            successes: null,
        })
    })
    it('does not infer a missing first leave from reinstallation', () => {
        const incomplete = installation([first, second], {
            firstRejoinedAt: at(6),
        })
        expect(humanCohortV2(incomplete, at(28)).map((w) => w.success)).toEqual(
            [null, null, null],
        )
    })
})
