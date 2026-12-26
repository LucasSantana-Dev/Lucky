import { expect, it, jest } from '@jest/globals'
import {
    readHumanCohortV2,
    type VerifiedCoverage,
    type PopulationCertificate,
} from '../../../../src/services/adminMetrics/humanCohortSource'
import type { Db } from '../../../../src/services/adminMetrics/db'

const at = (day: number) => new Date(Date.UTC(2026, 11, 1, 15) + day * 86400000)
const join = (guildDiscordId: string, d = 0, kind = 'JOIN') => ({
    guildDiscordId,
    kind,
    occurredAt: at(d),
})
const play = (guildId: string, d: number, source = 'play') => ({
    guildId,
    requestKey: guildId + '-' + d,
    source,
    requestedAt: at(d),
    firstStartedAt: at(d),
})
const proof = (spans: number[][] = [[0, 28]], first = 0): VerifiedCoverage => ({
    firstInstalledAt: at(first),
    intervals: spans.map(([from, until]) => ({
        from: at(from),
        until: at(until),
    })),
})
function certificate(installs: Record<string, number>) {
    return {
        from: at(0),
        to: at(10),
        excluded: ['internal'],
        firstInstallations: new Map(
            Object.entries(installs).map(([id, day]) => [id, at(day)]),
        ),
    }
}
function fixture(
    events: ReturnType<typeof join>[],
    plays: unknown[] = [],
    installs: Record<string, number> = { a: 0 },
) {
    const membership = jest.fn(async (_query: unknown) => events)
    const evidence = jest.fn(async () => plays)
    const db = {
        guildMembershipEvent: { findMany: membership },
        playRequest: { findMany: evidence },
    } as unknown as Db
    const read = (
        coverage?: Map<string, VerifiedCoverage>,
        population: PopulationCertificate | null = certificate(installs),
    ) =>
        readHumanCohortV2(db, {
            from: at(0),
            to: at(10),
            asOf: at(28),
            excluded: ['internal'],
            coverage,
            population,
        })
    return { read, membership, evidence }
}

it('uses the first JOIN across history and retains departures without counting a rejoin or duplicate', async () => {
    const { read, membership } = fixture(
        [
            join('old', -40),
            join('old', -3, 'LEAVE'),
            join('old', 2),
            join('a'),
            join('a'),
            join('b'),
            join('b', 3, 'LEAVE'),
            join('b', 3, 'LEAVE'),
            join('b', 6),
            join('c'),
            join('c', 1, 'LEAVE'),
            join('young', 9),
            join('edge', 10),
        ],
        [
            play('a', 0),
            play('a', 0),
            play('a', 7, 'web_play'),
            play('b', 1),
            play('b', 8),
            play('young', 9),
        ],
        { a: 0, b: 0, c: 0, young: 9 },
    )
    const rows = await read(
        new Map([
            ['a', proof()],
            ['b', proof([[0, 3]])],
            ['c', proof([[0, 1]])],
            ['young', proof([[9, 28]], 9)],
        ]),
    )
    expect(membership).toHaveBeenCalledWith(
        expect.objectContaining({
            where: {
                guildDiscordId: { notIn: ['internal'] },
                occurredAt: { lt: at(28) },
            },
            select: { guildDiscordId: true, occurredAt: true, kind: true },
        }),
    )
    expect(rows[1]).toEqual({
        mature: 4,
        unavailable: 0,
        activated: 3,
        successes: 1,
    })
    expect(rows[2]).toEqual({
        mature: 3,
        unavailable: 0,
        activated: 2,
        successes: 0,
    })
})

it('requires verified coverage independently from stored attempts and starts', async () => {
    const { read, evidence } = fixture([join('a')], [play('a', 1)])
    expect((await read())[0]).toEqual({
        mature: 1,
        unavailable: 1,
        activated: null,
        successes: null,
    })
    expect(
        (await read(new Map([['a', proof([[0, 28]], -1)]])))[0].successes,
    ).toBeNull()
    expect(evidence).not.toHaveBeenCalled()
})

it('joins adjacent coverage intervals but stops at the first gap or purge', async () => {
    const { read } = fixture(
        [join('a'), join('b')],
        [play('a', 0), play('b', 1)],
        { a: 0, b: 0 },
    )
    const rows = await read(
        new Map([
            [
                'a',
                proof([
                    [11, 28],
                    [4, 10],
                    [0, 4],
                    [0, 2],
                ]),
            ],
            ['b', proof()],
        ]),
    )
    expect(rows[0].successes).toBe(2)
    expect(rows[1]).toEqual({
        mature: 2,
        unavailable: 1,
        activated: null,
        successes: null,
    })
    expect(rows[2].successes).toBeNull()
    expect(
        (
            await read(
                new Map([
                    ['a', proof()],
                    ['b', proof([])],
                ]),
            )
        )[0].successes,
    ).toBeNull()
})

it('requires linked starts from known sources and keeps both timestamps', async () => {
    const { read } = fixture(
        [join('a'), join('b'), join('c'), join('d')],
        [
            { ...play('a', 1), firstStartedAt: null },
            play('b', 2, 'autoplay'),
            { ...play('c', 6), firstStartedAt: at(7) },
            play('d', 1, 'web_import'),
            { ...play('d', 8), requestKey: 'd-1' },
            play('d', 21, 'artist'),
        ],
        { a: 0, b: 0, c: 0, d: 0 },
    )
    const rows = await read(
        new Map(['a', 'b', 'c', 'd'].map((id) => [id, proof()])),
    )
    expect(rows.map((r) => r.successes)).toEqual([1, 0, 1])
})

it('withholds results on a second distinct JOIN missing its LEAVE', async () => {
    const { read } = fixture([join('a'), join('a', 5)], [play('a', 6)])
    expect((await read(new Map([['a', proof()]])))[0]).toEqual({
        mature: 1,
        unavailable: 1,
        activated: null,
        successes: null,
    })
})

it('keeps verified installations with a missing JOIN unavailable in each mature window', async () => {
    const { read } = fixture(
        [join('a'), join('orphan', 4, 'LEAVE')],
        [play('a', 1)],
        { a: 0, missing: 0, orphan: 1 },
    )
    const rows = await read(
        new Map([
            ['a', proof()],
            ['missing', proof()],
            ['orphan', proof([[1, 4]], 1)],
        ]),
    )
    expect(rows[0]).toEqual({
        mature: 3,
        unavailable: 2,
        activated: null,
        successes: null,
    })
    expect(rows[2]).toEqual({
        mature: 2,
        unavailable: 1,
        activated: null,
        successes: null,
    })
})

it('keeps matched evidence complete when other proofs are excluded or outside the cohort', async () => {
    const { read } = fixture([join('a')], [play('a', 1)])
    const rows = await read(
        new Map([
            ['a', proof()],
            ['internal', proof()],
            ['older', proof([], -1)],
            ['end', proof([], 10)],
        ]),
    )
    expect(rows[0]).toEqual({
        mature: 1,
        unavailable: 0,
        activated: 1,
        successes: 1,
    })
})

it('keeps the verified first date when only a later JOIN is visible', async () => {
    const { read, evidence } = fixture([join('later', 5)], [], { later: 0 })
    const rows = await read(new Map([['later', proof()]]))
    expect(rows[2]).toEqual({
        mature: 1,
        unavailable: 1,
        activated: null,
        successes: null,
    })
    expect(evidence).not.toHaveBeenCalled()
})

it.each([
    [
        'an earlier JOIN',
        [join('old', -40), join('old', -3, 'LEAVE'), join('old', 2)],
    ],
    ['a leading LEAVE', [join('old', -3, 'LEAVE'), join('old', 2)]],
] as const)(
    'rejects a first-install proof contradicted by %s without adding a Guild',
    async (_, history) => {
        const { read } = fixture(
            [join('new'), ...history],
            [play('new', 0), play('old', 3)],
            { new: 0 },
        )
        const rows = await read(
            new Map([
                ['new', proof()],
                ['old', proof([[2, 28]], 2)],
            ]),
        )
        expect(rows[0]).toEqual({
            mature: 1,
            unavailable: 0,
            populationConflict: true,
            activated: null,
            successes: null,
        })
        expect(rows[1]).toEqual(rows[0])
    },
)

it('keeps valid pre-window reentries outside the population without blocking the cohort', async () => {
    const { read } = fixture(
        [
            join('new'),
            join('old', -40),
            join('old', -3, 'LEAVE'),
            join('old', 2),
        ],
        [play('new', 0), play('old', 3)],
        { new: 0 },
    )
    const rows = await read(
        new Map([
            ['new', proof()],
            ['old', proof([[-40, -3]], -40)],
        ]),
    )
    expect(rows[0]).toEqual({
        mature: 1,
        unavailable: 0,
        activated: 1,
        successes: 1,
    })
    expect(rows[1].successes).toBe(0)
})

it.each([
    ['absent', null],
    ['partial', { ...certificate({ a: 0 }), to: at(9) }],
    ['different exclusions', { ...certificate({ a: 0 }), excluded: [] }],
    ['missing from both history and coverage', certificate({ a: 0, lost: 2 })],
    ['same size but different Guild', certificate({ other: 0 })],
    ['different first installation', certificate({ a: 1 })],
] as const)(
    'withholds even the denominator for a population certificate that is %s',
    async (_, population) => {
        const { read, evidence } = fixture([join('a')], [play('a', 0)])
        const rows = await read(new Map([['a', proof()]]), population)
        expect(rows).toEqual(
            Array(3).fill({
                populationUnavailable: true,
                mature: null,
                unavailable: null,
                activated: null,
                successes: null,
            }),
        )
        expect(evidence).not.toHaveBeenCalled()
    },
)

it('distinguishes an uncertified empty history from a certified empty population', async () => {
    const { read } = fixture([], [], {})
    expect((await read(undefined, null))[0].mature).toBeNull()
    expect((await read())[0].mature).toBe(0)
})
