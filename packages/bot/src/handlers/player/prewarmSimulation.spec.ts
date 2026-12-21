jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: jest.fn(),
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))

jest.mock('../../bot/clientStore', () => ({
    getStoredClient: jest.fn(),
}))

import {
    prewarmIdentityTotal,
    prewarmSimulationTotal,
    registry,
} from '../../utils/monitoring/prometheus'
import {
    recordPrewarmSimulation,
    type PrewarmIdentity,
} from './prewarmSimulation'

const identityName = 'lucky_bot_prewarm_identity_total'
const simulationName = 'lucky_bot_prewarm_simulation_total'
const baseline = {
    waitedMs: 1_600,
    ageMs: 13_800,
    delayMs: 1_200,
    durationMs: 180_000,
    headStableMs: 15_000,
    identity: 'matched' as const,
}

async function simulationCounts(): Promise<Record<string, number>> {
    const { values } = await prewarmSimulationTotal.get()
    return Object.fromEntries(
        values.map(({ labels, value }) => {
            const metricLabels: Partial<
                Record<'scenario' | 'outcome', string | number>
            > = labels
            return [`${metricLabels.scenario}:${metricLabels.outcome}`, value]
        }),
    )
}

async function countChanges(run: () => void) {
    const before = await simulationCounts()
    run()
    const after = await simulationCounts()
    return Object.fromEntries(
        Object.entries(after).map(([key, value]) => [key, value - before[key]]),
    )
}

it('registers only bounded identity and simulation labels, initialized at zero', async () => {
    expect(registry.getSingleMetric(identityName)).toBe(prewarmIdentityTotal)
    expect(registry.getSingleMetric(simulationName)).toBe(
        prewarmSimulationTotal,
    )
    const identity = await prewarmIdentityTotal.get()
    expect(identity.values.map(({ labels }) => labels)).toEqual(
        [
            'matched',
            'queue_mismatch',
            'occurrence_mismatch',
            'stale_generation',
            'missing_context',
            'ambiguous',
        ].map((result) => ({ result })),
    )
    const simulation = await simulationCounts()
    const outcomes = ['fast', 'saved', 'slow', 'unknown_fast', 'unknown_slow']
    const keys = [
        'observed:fast',
        'observed:slow',
        ...outcomes.map((outcome) => `half:${outcome}`),
        ...outcomes.map((outcome) => `full:${outcome}`),
    ]
    expect(Object.keys(simulation).sort()).toEqual(keys.sort())
    expect(Object.values(simulation)).toEqual(Array(keys.length).fill(0))
    expect(identity.values.every(({ value }) => value === 0)).toBe(true)
    expect(await registry.getSingleMetricAsString(identityName)).not.toMatch(
        /\b(?:guild(?:Id)?|track(?:Id)?|user(?:Id)?|queueId|occurrenceId)\s*=/i,
    )
    for (const { labels } of (await prewarmSimulationTotal.get()).values) {
        expect(Object.keys(labels).sort()).toEqual(['outcome', 'scenario'])
    }
})

it('projects inclusive 1 s and 25 s boundaries and caps the gain by duration', async () => {
    const changes = await countChanges(() => {
        recordPrewarmSimulation({ ...baseline, waitedMs: 1_000 })
        recordPrewarmSimulation({ ...baseline, ageMs: 23_800 })
        recordPrewarmSimulation({ ...baseline, durationMs: 15_600 })
    })
    expect(changes).toMatchObject({
        'observed:fast': 1,
        'observed:slow': 2,
        'half:fast': 1,
        'half:saved': 1,
        'half:slow': 1,
        'full:fast': 1,
        'full:saved': 2,
        'full:unknown_slow': 0,
    })
})

it('preserves the observed delay when a longer projected age expires', async () => {
    const changes = await countChanges(() => {
        recordPrewarmSimulation({ ...baseline, ageMs: 23_801 })
    })
    expect(changes).toMatchObject({
        'observed:slow': 1,
        'half:saved': 1,
        'full:unknown_slow': 1,
    })
})

it('requires the queue head to have been stable throughout the projected gain', async () => {
    const changes = await countChanges(() => {
        recordPrewarmSimulation({ ...baseline, headStableMs: 600 })
        recordPrewarmSimulation({ ...baseline, headStableMs: 500 })
        recordPrewarmSimulation({ ...baseline, headStableMs: 1_200 })
        recordPrewarmSimulation({
            ...baseline,
            headStableMs: undefined,
            waitedMs: 1_000,
        })
    })
    expect(changes).toMatchObject({
        'observed:fast': 1,
        'observed:slow': 3,
        'half:saved': 2,
        'half:unknown_slow': 1,
        'full:saved': 1,
        'full:unknown_slow': 2,
        'half:unknown_fast': 1,
        'full:unknown_fast': 1,
    })
})

it('records one bounded identity result per take and keeps unknown original speed', async () => {
    const results: PrewarmIdentity[] = [
        'queue_mismatch',
        'occurrence_mismatch',
        'stale_generation',
        'missing_context',
        'ambiguous',
    ]
    const before = Object.fromEntries(
        (await prewarmIdentityTotal.get()).values.map(({ labels, value }) => [
            String(labels.result),
            value,
        ]),
    )
    const changes = await countChanges(() => {
        for (const identity of results) {
            recordPrewarmSimulation({ ...baseline, identity })
            recordPrewarmSimulation({ ...baseline, identity, waitedMs: 1_000 })
        }
    })
    const after = await prewarmIdentityTotal.get()
    for (const result of results) {
        expect(
            after.values.find((series) => series.labels.result === result)
                ?.value,
        ).toBe(before[result] + 2)
    }
    expect(changes).toMatchObject({
        'observed:fast': 5,
        'observed:slow': 5,
        'half:unknown_fast': 5,
        'half:unknown_slow': 5,
        'full:unknown_fast': 5,
        'full:unknown_slow': 5,
    })
})

it('does not project missing, invalid or ineligible timing data', async () => {
    const changes = await countChanges(() => {
        for (const timings of [
            { delayMs: undefined },
            { durationMs: undefined },
            { delayMs: -1 },
            { ageMs: Infinity },
            { durationMs: NaN },
            { durationMs: 15_000 },
            { ageMs: 25_001 },
            { headStableMs: NaN },
            { headStableMs: -1 },
        ]) {
            recordPrewarmSimulation({ ...baseline, ...timings })
        }
        recordPrewarmSimulation({ ...baseline, waitedMs: NaN })
    })
    expect(changes).toMatchObject({
        'observed:slow': 9,
        'half:unknown_slow': 9,
        'full:unknown_slow': 9,
    })
})

it('distinguishes the T31 half and full projections at the strict 10% threshold', async () => {
    const changes = await countChanges(() => {
        for (const [waitedMs, count] of [
            [1_000, 1_307],
            [1_600, 87],
            [1_601, 1],
            [2_201, 154],
        ]) {
            for (let i = 0; i < count; i++)
                recordPrewarmSimulation({ ...baseline, waitedMs })
        }
    })
    expect(changes).toMatchObject({
        'observed:fast': 1_307,
        'observed:slow': 242,
        'half:fast': 1_307,
        'half:saved': 87,
        'half:slow': 155,
        'full:fast': 1_307,
        'full:saved': 88,
        'full:slow': 154,
    })
    expect(changes['half:slow'] / 1549).toBeGreaterThanOrEqual(0.1)
    expect(changes['full:slow'] / 1549).toBeLessThan(0.1)
})

it('suppresses monitoring exceptions', () => {
    jest.spyOn(prewarmIdentityTotal, 'labels').mockImplementationOnce(() => {
        throw new Error('monitoring unavailable')
    })
    expect(() => recordPrewarmSimulation(baseline)).not.toThrow()
})
