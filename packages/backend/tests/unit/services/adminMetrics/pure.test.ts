import { describe, expect, it } from '@jest/globals'
import { classifyHealth } from '../../../../src/services/adminMetrics/health'
import {
    bucketStarts,
    bucketUnit,
    countByBucket,
    fillSeries,
    previousBeyondPlayRetention,
    floorToBucket,
    resolveWindow,
} from '../../../../src/services/adminMetrics/periods'
import {
    bucketLeaveReason,
    bucketSessionEndReason,
    countBuckets,
} from '../../../../src/services/adminMetrics/reasons'
import { countedJoins } from '../../../../src/services/adminMetrics/membership'
import {
    getInternalGuildIds,
    getStaticExcludedGuildIds,
    matchesFilter,
} from '../../../../src/services/adminMetrics/scope'
import {
    mergeTimeline,
    pickSettings,
} from '../../../../src/services/adminMetrics/serverDetail'
import {
    invalidateSupportOverview,
    cached,
    resetAdminMetricsCacheForTests,
} from '../../../../src/services/adminMetrics/cache'
import { adminQuerySchema } from '../../../../src/services/adminMetrics/schemas'

const DAY = 86_400_000
const NOW = new Date('2026-12-06T12:00:00.000Z')
const ago = (days: number) => new Date(NOW.getTime() - days * DAY)

describe('classifyHealth', () => {
    const base = {
        now: NOW,
        joinedAt: ago(100),
        leftAt: null,
        lastPlayAt: null,
        playDays30: 0,
    }
    it('left wins over everything', () => {
        expect(
            classifyHealth({ ...base, leftAt: ago(1), lastPlayAt: ago(0.1) }),
        ).toBe('left')
    })
    it('no play on record: new, never_played, then inactive past retention', () => {
        expect(classifyHealth({ ...base, joinedAt: ago(6.9) })).toBe('new')
        expect(classifyHealth({ ...base, joinedAt: ago(7) })).toBe(
            'never_played',
        )
        expect(classifyHealth({ ...base, joinedAt: ago(29.9) })).toBe(
            'never_played',
        )
        // older than the 30-day history: it may have played before the cut
        expect(classifyHealth({ ...base, joinedAt: ago(30) })).toBe('inactive')
        expect(classifyHealth({ ...base, joinedAt: null })).toBe('inactive')
    })
    it('testing vs active on distinct play days', () => {
        const played = { ...base, lastPlayAt: ago(1) }
        expect(classifyHealth({ ...played, playDays30: 2 })).toBe('testing')
        expect(classifyHealth({ ...played, playDays30: 3 })).toBe('active')
    })
    it('a new server that already played is testing, not new', () => {
        expect(
            classifyHealth({
                ...base,
                joinedAt: ago(2),
                lastPlayAt: ago(1),
                playDays30: 1,
            }),
        ).toBe('testing')
    })
    it.each([
        [6.99, 'testing'],
        [7, 'at_risk'],
        [13.99, 'at_risk'],
        [14, 'dormant'],
        [29.99, 'dormant'],
        [30, 'inactive'],
        [60, 'inactive'],
    ])('last play %s days ago is %s', (days, expected) => {
        expect(
            classifyHealth({ ...base, lastPlayAt: ago(days), playDays30: 1 }),
        ).toBe(expected)
    })
})

describe('windows', () => {
    it('previous window is the same length right before the current one', () => {
        const w = resolveWindow('7d', NOW)
        expect(w.to).toEqual(NOW)
        expect(NOW.getTime() - w.from.getTime()).toBe(7 * DAY)
        expect(w.previousTo).toEqual(w.from)
        expect(w.previousTo.getTime() - w.previousFrom.getTime()).toBe(7 * DAY)
    })
    it.each([
        ['24h', 1],
        ['7d', 7],
        ['14d', 14],
        ['30d', 30],
    ] as const)('%s spans %s days', (period, days) => {
        const w = resolveWindow(period, NOW)
        expect(w.to.getTime() - w.from.getTime()).toBe(days * DAY)
    })
    it('previous play window is beyond retention only for 30d', () => {
        const beyond = (p: '24h' | '7d' | '14d' | '30d') =>
            previousBeyondPlayRetention(resolveWindow(p, NOW), NOW)
        expect(beyond('24h')).toBe(false)
        expect(beyond('7d')).toBe(false)
        expect(beyond('14d')).toBe(false)
        expect(beyond('30d')).toBe(true)
    })
    it('buckets by hour for 24h and by day otherwise', () => {
        expect(bucketUnit('24h')).toBe('hour')
        expect(bucketUnit('7d')).toBe('day')
        expect(bucketUnit('30d')).toBe('day')
    })
})

describe('series bucketing', () => {
    it('floors to UTC bucket boundaries', () => {
        expect(floorToBucket(NOW, 'day').toISOString()).toBe(
            '2026-12-06T00:00:00.000Z',
        )
        expect(floorToBucket(NOW, 'hour').toISOString()).toBe(
            '2026-12-06T12:00:00.000Z',
        )
    })
    it('covers the window and zero-fills empty buckets', () => {
        const w = resolveWindow('24h', NOW)
        const starts = bucketStarts(w.from, w.to, 'hour')
        expect(starts[0].toISOString()).toBe('2026-12-05T12:00:00.000Z')
        // half-open window: the bucket starting at `to` is not part of it
        expect(starts).toHaveLength(24)
        expect(starts.at(-1)?.toISOString()).toBe('2026-12-06T11:00:00.000Z')
        const series = fillSeries(
            starts,
            new Map([['2026-12-06T03:00:00.000Z', { plays: 4, joins: 1 }]]),
        )
        expect(series).toHaveLength(starts.length)
        const hit = series.find((p) => p.at === '2026-12-06T03:00:00.000Z')
        expect(hit).toMatchObject({ plays: 4, joins: 1, leaves: 0 })
        expect(series[0]).toEqual({
            at: '2026-12-05T12:00:00.000Z',
            plays: 0,
            activeServers: 0,
            playingServers: 0,
            joins: 0,
            leaves: 0,
            commands: 0,
            commandErrors: 0,
        })
    })
    it('keeps the partial last bucket when `to` is mid-bucket', () => {
        const to = new Date('2026-12-06T12:30:00.000Z')
        const starts = bucketStarts(new Date(to.getTime() - DAY), to, 'hour')
        expect(starts).toHaveLength(25)
        expect(starts.at(-1)?.toISOString()).toBe('2026-12-06T12:00:00.000Z')
    })
    it('counts JS-side events per bucket', () => {
        const counts = countByBucket(
            [
                new Date('2026-12-06T01:10:00Z'),
                new Date('2026-12-06T01:50:00Z'),
                new Date('2026-12-06T02:00:00Z'),
            ],
            'hour',
        )
        expect(counts.get('2026-12-06T01:00:00.000Z')).toBe(2)
        expect(counts.get('2026-12-06T02:00:00.000Z')).toBe(1)
    })
})

describe('reason bucketing', () => {
    it('reads the last session end from a guild_left reason', () => {
        expect(bucketLeaveReason('h=12;plays=40;last=empty_channel')).toBe(
            'empty_channel',
        )
        expect(bucketLeaveReason('h=?;plays=?;last=none')).toBe('none')
    })
    it('falls back to the prefix before a colon, then unknown', () => {
        expect(bucketLeaveReason('kicked:by_admin')).toBe('kicked')
        expect(bucketLeaveReason(null)).toBe('unknown')
        expect(bucketLeaveReason('')).toBe('unknown')
    })
    it('buckets session_ended details away', () => {
        expect(bucketSessionEndReason('restart:deploy')).toBe('restart')
        expect(bucketSessionEndReason('idle')).toBe('idle')
        expect(bucketSessionEndReason(null)).toBe('unknown')
    })
    it('sums buckets and sorts by count', () => {
        expect(
            countBuckets(
                [
                    { reason: 'restart:a', count: 2 },
                    { reason: 'restart:b', count: 3 },
                    { reason: 'idle', count: 4 },
                ],
                bucketSessionEndReason,
            ),
        ).toEqual([
            { reason: 'restart', count: 5 },
            { reason: 'idle', count: 4 },
        ])
    })
})

describe('countedJoins', () => {
    const at = (days: number) => ago(days)
    it('collapses re-adds within 30 days and counts later ones', () => {
        const counted = countedJoins([
            { guildId: 'a', at: at(90) },
            { guildId: 'a', at: at(70) }, // 20 d after previous: not counted
            { guildId: 'a', at: at(30) }, // 40 d after previous: counted
            { guildId: 'b', at: at(10) }, // other guild: counted
        ])
        expect(
            counted.map(
                (j) =>
                    `${j.guildId}${Math.round((NOW.getTime() - j.at.getTime()) / DAY)}`,
            ),
        ).toEqual(['a90', 'a30', 'b10'])
    })
})

describe('scope', () => {
    it('uses the default internal ids unless INTERNAL_GUILD_IDS is set', () => {
        expect(getInternalGuildIds({ INTERNAL_GUILD_IDS: 'oops' })).toEqual(
            getInternalGuildIds({}),
        )
        expect(getInternalGuildIds({})).toEqual([
            '1091067952599674980',
            '436677047159619594',
        ])
        expect(
            getInternalGuildIds({
                INTERNAL_GUILD_IDS: '111111111111111111, nope',
            }),
        ).toEqual(['111111111111111111'])
    })
    it('excludes owner, support and listing guilds', () => {
        const ids = getStaticExcludedGuildIds({})
        expect(ids).toEqual(
            expect.arrayContaining([
                '1091067952599674980',
                '436677047159619594',
                '1541452011466268704',
                '333949691962195969',
                '110373943822540800',
                '1208122433819906069',
            ]),
        )
    })
    it('matchesFilter drops excluded and null guilds only in external scope', () => {
        const external = { all: false, excluded: ['x'], only: null }
        const all = { all: true, excluded: [], only: null }
        expect(matchesFilter(external, 'x')).toBe(false)
        expect(matchesFilter(external, 'y')).toBe(true)
        expect(matchesFilter(external, null)).toBe(false)
        expect(matchesFilter(all, null)).toBe(true)
        expect(matchesFilter({ ...all, only: ['y'] }, 'z')).toBe(false)
    })
})

describe('detail helpers', () => {
    it('mergeTimeline sorts newest first and caps', () => {
        const events = Array.from({ length: 60 }, (_, i) => ({
            at: new Date(NOW.getTime() - i * 1000).toISOString(),
            kind: 'k',
            detail: null,
        }))
        const merged = mergeTimeline([...events].reverse())
        expect(merged).toHaveLength(50)
        expect(merged[0].at).toBe(events[0].at)
    })
    it('pickSettings keeps a flat subset and hides ids', () => {
        const picked = pickSettings({
            language: 'pt',
            djRoleId: '123',
            recapChannelId: null,
            birthdayChannelId: '9',
            embedColor: 'x',
        })
        expect(picked).toMatchObject({
            language: 'pt',
            djRoleSet: true,
            recapEnabled: false,
        })
        expect(JSON.stringify(picked)).not.toContain('123')
        expect(picked).not.toHaveProperty('birthdayChannelId')
        expect(pickSettings(null)).toMatchObject({
            language: 'en',
            djRoleSet: false,
            recapEnabled: false,
        })
    })
})

describe('cache', () => {
    it('serves a hit for 60 s then reloads', async () => {
        resetAdminMetricsCacheForTests()
        let calls = 0
        const load = async () => ++calls
        expect(await cached('k', load, 1_000)).toBe(1)
        expect(await cached('k', load, 60_999)).toBe(1)
        expect(await cached('k', load, 61_001)).toBe(2)
        expect(await cached('other', load, 61_001)).toBe(3)
    })
    it('shares one load between concurrent misses', async () => {
        resetAdminMetricsCacheForTests()
        let calls = 0
        const load = async () => {
            calls += 1
            await new Promise((r) => setTimeout(r, 5))
            return calls
        }
        const results = await Promise.all([
            cached('c', load, 1),
            cached('c', load, 1),
            cached('c', load, 1),
        ])
        expect(results).toEqual([1, 1, 1])
        expect(calls).toBe(1)
    })
})

describe('query schema', () => {
    it('defaults and validates', () => {
        expect(adminQuerySchema.parse({})).toEqual({
            period: '7d',
            scope: 'external',
        })
        expect(adminQuerySchema.safeParse({ period: '90d' }).success).toBe(
            false,
        )
        expect(adminQuerySchema.safeParse({ scope: 'x' }).success).toBe(false)
        expect(adminQuerySchema.safeParse({ peroid: '30d' }).success).toBe(
            false,
        )
    })
})

it('drops cached and pending overview counts when a report changes', async () => {
    await cached('overview|24h|external|', async () => 2)
    const pending = cached('overview|7d|all|', async () => 1)
    invalidateSupportOverview()
    await pending
    expect(await cached('overview|7d|all|', async () => 0)).toBe(0)
    expect(await cached('overview|24h|external|', async () => 0)).toBe(0)
})
