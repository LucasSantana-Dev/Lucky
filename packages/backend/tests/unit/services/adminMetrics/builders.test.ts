import { beforeEach, describe, expect, it, jest } from '@jest/globals'

const getAllBotGuilds = jest.fn<() => Promise<unknown[]>>()
jest.mock('../../../../src/services/GuildService', () => ({
    guildService: { getAllBotGuilds: () => getAllBotGuilds() },
}))
const redisPing = jest.fn<() => Promise<string>>()
const redisGet = jest.fn<(key: string) => Promise<string | null>>()
jest.mock('@lucky/shared/services', () => ({
    redisClient: {
        isHealthy: () => true,
        getClient: () => ({ ping: () => redisPing() }),
        get: (k: string) => redisGet(k),
    },
}))

import { buildOverview } from '../../../../src/services/adminMetrics/overview'
import {
    buildServers,
    loadBotGuilds,
} from '../../../../src/services/adminMetrics/servers'
import { buildServerDetail } from '../../../../src/services/adminMetrics/serverDetail'
import { buildCommands } from '../../../../src/services/adminMetrics/commands'
import { buildAcquisition } from '../../../../src/services/adminMetrics/acquisition'
import { buildSystem } from '../../../../src/services/adminMetrics/system'
import type { Db } from '../../../../src/services/adminMetrics/db'

const NOW = new Date('2026-12-06T12:00:00.000Z')
const DAY = 86_400_000
const ago = (d: number) => new Date(NOW.getTime() - d * DAY)
const G1 = '100000000000000001'
const G2 = '100000000000000002'
const INTERNAL = '1091067952599674980'

type Call = { sql: string; values: unknown[] }

/** A fake Prisma client: raw SQL is routed by a distinctive fragment. */
function fakeDb(routes: Array<[RegExp, unknown[] | (() => unknown[])]>) {
    const calls: Call[] = []
    const db = {
        $queryRaw: jest.fn(
            async (strings: TemplateStringsArray, ...values: unknown[]) => {
                const sql = strings.join('?').replace(/\s+/g, ' ')
                calls.push({ sql, values })
                for (const [pattern, rows] of routes) {
                    if (pattern.test(sql)) {
                        return typeof rows === 'function' ? rows() : rows
                    }
                }
                return []
            },
        ),
        guild: {
            findMany: jest.fn(
                async (args?: { where?: { discordId?: string } }) =>
                    [
                        {
                            discordId: G1,
                            name: 'One',
                            icon: 'abc',
                            joinedAt: ago(40),
                            leftAt: null,
                        },
                        {
                            discordId: G2,
                            name: 'Two',
                            icon: null,
                            joinedAt: ago(3),
                            leftAt: ago(1),
                        },
                        {
                            discordId: INTERNAL,
                            name: 'Job',
                            icon: null,
                            joinedAt: ago(300),
                            leftAt: null,
                        },
                    ].filter(
                        (g) =>
                            !args?.where?.discordId ||
                            g.discordId === args.where.discordId,
                    ),
            ),
            findUnique: jest.fn(
                async ({ where }: { where: { discordId: string } }) =>
                    where.discordId === G1 ? { discordId: G1 } : null,
            ),
        },
        guildJoinSource: {
            findMany: jest.fn(async () => [
                { guildDiscordId: G1, source: 'topgg' },
            ]),
        },
        supportReport: {
            count: jest.fn(async () => 3),
            findMany: jest.fn(async () => [
                {
                    createdAt: ago(2),
                    status: 'new',
                    errorCategory: 'playback-error',
                },
            ]),
        },
        guildMembershipEvent: {
            findMany: jest.fn(async () => [
                { occurredAt: ago(40), kind: 'JOIN' },
            ]),
        },
        activationEvent: {
            findMany: jest.fn(async () => [
                { occurredAt: ago(5), kind: 'session_ended', reason: 'idle' },
            ]),
        },
        guildSettings: {
            findUnique: jest.fn(async () => ({
                language: 'pt',
                djRoleId: '9',
                stayConnected: true,
            })),
        },
        globalFeatureToggle: {
            findMany: jest.fn(async () => [
                { enabled: true },
                { enabled: false },
            ]),
        },
    }
    return { db: db as unknown as Db, calls, raw: db }
}

const playStatsRow = (n: number) => [
    {
        plays: BigInt(n),
        requested: BigInt(n - 1),
        requesters: 3n,
        skipped: BigInt(1),
        autoplay: 1n,
        playing: 2n,
    },
]

beforeEach(() => {
    jest.clearAllMocks()
    getAllBotGuilds.mockResolvedValue([])
    redisPing.mockResolvedValue('PONG')
})

describe('buildOverview', () => {
    const routes: Array<[RegExp, unknown[] | (() => unknown[])]> = [
        [/ILIKE/, [{ id: '999999999999999999' }]],
        [
            /max\("playedAt"\) AS last_play/,
            [{ g: G1, last_play: ago(10), days30: 2n }],
        ],
        [
            /count\(\*\) FILTER \(WHERE NOT "isAutoplay"\) AS requested.*track_history/,
            playStatsRow(10),
        ],
        [/percentile_cont\(0.95\)/, [{ n: 20n, errors: 2n, p95: 840.4 }]],
        [/count\(DISTINCT g\) AS n FROM/, [{ n: 4n }]],
        [
            /date_trunc\(\?::text, "playedAt"\) AS b, count\(\*\) AS plays/,
            [{ b: new Date('2026-12-05T00:00:00Z'), plays: 7n, playing: 2n }],
        ],
        [
            /date_trunc\(\?::text, "occurredAt"\) AS b, count\(\*\) AS n/,
            [{ b: new Date('2026-12-05T00:00:00Z'), n: 5n, errors: 1n }],
        ],
        [
            /SELECT b, count\(DISTINCT g\) AS active/,
            [{ b: new Date('2026-12-05T00:00:00Z'), active: 3n }],
        ],
        [
            /FROM guild_membership_events WHERE kind = 'JOIN'/,
            [
                { g: G1, t: ago(0.5) },
                { g: INTERNAL, t: ago(0.5) },
            ],
        ],
        [
            /FROM guild_membership_events WHERE kind = 'LEAVE'/,
            [
                { g: G2, name: 'Two', t: ago(0.5) },
                { g: INTERNAL, name: 'Job', t: ago(0.5) },
            ],
        ],
        [/GROUP BY "guildId"/, [{ g: G2, n: 5n }]],
        [/HAVING/, [{ command: 'play', n: 10n, errors: 2n }]],
    ]

    it('builds KPIs, zero-filled series, health and attention', async () => {
        const { db } = fakeDb(routes)
        const overview = await buildOverview(db, '7d', 'external', NOW)
        expect(overview.period).toBe('7d')
        expect(overview.scope).toBe('external')
        expect(overview.to).toBe(NOW.toISOString())
        expect(overview.kpis.plays).toEqual({ value: 10, previous: 10 })
        expect(overview.kpis.activeServers).toEqual({ value: 4, previous: 4 })
        expect(overview.kpis.playingServers.value).toBe(2)
        expect(overview.kpis.commandErrorRate.value).toBeCloseTo(0.1)
        expect(overview.kpis.commandP95Ms.value).toBe(840)
        expect(overview.kpis.skipRate.value).toBeCloseTo(0.1)
        // internal guild is dropped from joins and leaves
        expect(overview.kpis.newServers.value).toBe(1)
        expect(overview.kpis.leftServers.value).toBe(1)
        expect(overview.kpis.totalServers).toBe(1)
        expect(overview.series).toHaveLength(8)
        const filled = overview.series.find(
            (p) => p.at === '2026-12-05T00:00:00.000Z',
        )
        expect(filled).toMatchObject({
            plays: 7,
            playingServers: 2,
            activeServers: 3,
            commands: 5,
            commandErrors: 1,
        })
        expect(overview.series.filter((p) => p.plays === 0).length).toBe(7)
        expect(overview.health.at_risk).toBe(1)
        expect(overview.health.left).toBe(1)
        expect(overview.health.never_played).toBe(0)
        expect(overview.attention.supportNew).toBe(3)
        expect(overview.attention.atRisk).toEqual([
            { guildId: G1, name: 'One', lastPlayAt: ago(10).toISOString() },
        ])
        expect(overview.attention.recentLeaves).toHaveLength(1)
        expect(overview.attention.recentLeaves[0]).toMatchObject({
            guildId: G2,
            plays: 5,
        })
        expect(overview.attention.failingCommands).toEqual([
            { command: 'play', errors: 2, errorRate: 0.2 },
        ])
    })

    it('30d has no previous for play metrics but keeps command and join ones', async () => {
        const { db } = fakeDb(routes)
        const overview = await buildOverview(db, '30d', 'external', NOW)
        const k = overview.kpis
        for (const m of [
            k.plays,
            k.requestedPlays,
            k.requesters,
            k.activeServers,
            k.playingServers,
            k.skipRate,
            k.autoplayShare,
        ]) {
            expect(m.previous).toBeNull()
        }
        for (const m of [
            k.commands,
            k.commandErrorRate,
            k.commandP95Ms,
            k.newServers,
            k.leftServers,
        ]) {
            expect(m.previous).not.toBeNull()
        }
        expect(overview.series).toHaveLength(31)
    })

    it('scope all keeps the internal guilds and null-guild rows', async () => {
        const { db, calls } = fakeDb(routes)
        const overview = await buildOverview(db, '24h', 'all', NOW)
        expect(overview.kpis.newServers.value).toBe(2)
        // NOW is on the hour: 24 hourly buckets, none starting at `to`
        expect(overview.series).toHaveLength(24)
        const filterCall = calls.find((c) =>
            /FILTER \(WHERE NOT "isAutoplay"\)/.test(c.sql),
        )
        // `all` flag is the first scope parameter after the two timestamps
        expect(filterCall?.values).toContain(true)
    })

    it('passes the excluded ids (static plus name matches) in external scope', async () => {
        const { db, calls } = fakeDb(routes)
        await buildOverview(db, '7d', 'external', NOW)
        const playCall = calls.find((c) => /AS requested/.test(c.sql))
        const excluded = playCall?.values.find(Array.isArray) as string[]
        expect(excluded).toEqual(
            expect.arrayContaining([
                INTERNAL,
                '1541452011466268704',
                '999999999999999999',
            ]),
        )
    })
})

describe('buildServers', () => {
    it('merges metrics, join source, bot data and flags internal rows', async () => {
        getAllBotGuilds.mockResolvedValue([
            {
                id: G1,
                name: 'One',
                iconUrl: 'https://cdn/x.png',
                memberCount: 120,
            },
        ])
        const { db } = fakeDb([
            [/ILIKE/, []],
            [
                /AS requested.*GROUP BY "guildId"/,
                [
                    {
                        g: G1,
                        plays: 10n,
                        requested: 8n,
                        requesters: 4n,
                        skipped: 1n,
                        autoplay: 2n,
                    },
                ],
            ],
            [/FROM command_events/, [{ g: G1, n: 6n, errors: 1n }]],
            [
                /max\("playedAt"\) AS last_play/,
                [{ g: G1, last_play: ago(1), days30: 4n }],
            ],
        ])
        const external = await buildServers(db, '7d', 'external', NOW)
        expect(external.servers.map((s) => s.guildId)).toEqual([G1, G2])
        const one = external.servers.find((s) => s.guildId === G1)!
        expect(one).toMatchObject({
            name: 'One',
            iconUrl: 'https://cdn/x.png',
            memberCount: 120,
            joinSource: 'topgg',
            health: 'active',
            plays: 10,
            requestedPlays: 8,
            requesters: 4,
            commands: 6,
            commandErrors: 1,
            inGuild: true,
            internal: false,
        })
        expect(one.skipRate).toBeCloseTo(0.1)
        expect(one.autoplayShare).toBeCloseTo(0.2)
        const two = external.servers.find((s) => s.guildId === G2)!
        expect(two).toMatchObject({
            health: 'left',
            inGuild: false,
            iconUrl: null,
            memberCount: null,
        })
        expect(external.servers.some((s) => s.guildId === INTERNAL)).toBe(false)

        const all = await buildServers(db, '7d', 'all', NOW)
        expect(all.servers.find((s) => s.guildId === INTERNAL)?.internal).toBe(
            true,
        )
    })

    it('falls back to the icon hash when the bot list fails', async () => {
        getAllBotGuilds.mockRejectedValue(new Error('discord down'))
        expect((await loadBotGuilds()).size).toBe(0)
        const { db } = fakeDb([[/ILIKE/, []]])
        const res = await buildServers(db, '7d', 'external', NOW)
        expect(res.servers.find((s) => s.guildId === G1)?.iconUrl).toBe(
            `https://cdn.discordapp.com/icons/${G1}/abc.png`,
        )
    })
})

describe('buildServerDetail', () => {
    const routes: Array<[RegExp, unknown[]]> = [
        [/ILIKE/, []],
        [
            /count\(DISTINCT "userId"\)/,
            [
                {
                    command: 'play',
                    n: 3n,
                    users: 2n,
                    servers: 1n,
                    errors: 1n,
                    user_errors: 0n,
                    denied: 0n,
                    p50: 90.4,
                    p95: 100.2,
                },
            ],
        ],
        [
            /DISTINCT ON \(command\)/,
            [{ command: 'play', error_class: 'TimeoutError', at: ago(1) }],
        ],
        [/AS requested/, playStatsRow(5)],
        [
            /percentile_cont\(0.95\) WITHIN GROUP \(ORDER BY "latencyMs"\) AS p95 FROM command_events/,
            [{ n: 3n, errors: 0n, p95: 100 }],
        ],
        [/GROUP BY title, author/, [{ title: 'Song', author: 'Band', n: 4n }]],
        [/GROUP BY "playedBy"/, [{ user_id: 'u1', n: 3n }]],
        [
            /max\("playedAt"\) AS last_play/,
            [{ g: G1, last_play: ago(1), days30: 1n }],
        ],
    ]

    it('returns the detail shape with timeline and settings', async () => {
        const { db } = fakeDb(routes)
        const detail = await buildServerDetail(db, G1, '30d', 'external', NOW)
        expect(detail.server).toMatchObject({
            guildId: G1,
            health: 'testing',
            plays: 5,
        })
        expect(detail.series).toHaveLength(31)
        expect(detail.topTracks).toEqual([
            { title: 'Song', author: 'Band', plays: 4 },
        ])
        expect(detail.topRequesters).toEqual([{ userId: 'u1', plays: 3 }])
        expect(detail.timeline.map((e) => e.kind)).toEqual([
            'support_report',
            'session_ended',
            'join',
        ])
        expect(detail.timeline[0].detail).toBe('new: playback-error')
        expect(detail.settings).toMatchObject({
            language: 'pt',
            djRoleSet: true,
            stayConnected: true,
        })
        expect(detail.commands).toEqual([
            {
                command: 'play',
                count: 3,
                users: 2,
                servers: 1,
                errors: 1,
                userErrors: 0,
                denied: 0,
                errorRate: 1 / 3,
                p50Ms: 90,
                p95Ms: 100,
                lastErrorClass: 'TimeoutError',
                lastErrorAt: ago(1).toISOString(),
            },
        ])
    })

    it('404s for an excluded guild in external scope but serves it in all', async () => {
        const { db, raw } = fakeDb(routes)
        raw.guild.findUnique.mockResolvedValue({ discordId: INTERNAL })
        await expect(
            buildServerDetail(db, INTERNAL, '7d', 'external', NOW),
        ).rejects.toMatchObject({ statusCode: 404 })
        const served = await buildServerDetail(db, INTERNAL, '7d', 'all', NOW)
        expect(served.server).toMatchObject({
            guildId: INTERNAL,
            internal: true,
        })
    })

    it('404s for an unknown guild', async () => {
        const { db } = fakeDb(routes)
        await expect(
            buildServerDetail(db, '100000000000000999', '7d', 'external', NOW),
        ).rejects.toMatchObject({ statusCode: 404 })
    })
})

describe('buildCommands', () => {
    it('computes rates and returns error classes', async () => {
        const { db } = fakeDb([
            [/ILIKE/, []],
            [
                /count\(DISTINCT "userId"\)/,
                [
                    {
                        command: 'play',
                        n: 10n,
                        users: 4n,
                        servers: 3n,
                        errors: 2n,
                        user_errors: 1n,
                        denied: 0n,
                        p50: 120.2,
                        p95: 900.6,
                    },
                ],
            ],
            [
                /DISTINCT ON \(command\)/,
                [{ command: 'play', error_class: 'TimeoutError', at: ago(1) }],
            ],
            [
                /"errorClass" IS NOT NULL/,
                [{ error_class: 'TimeoutError', command: 'play', n: 2n }],
            ],
        ])
        const res = await buildCommands(db, '7d', 'external', NOW)
        expect(res.commands).toEqual([
            {
                command: 'play',
                count: 10,
                users: 4,
                servers: 3,
                errors: 2,
                userErrors: 1,
                denied: 0,
                errorRate: 0.2,
                p50Ms: 120,
                p95Ms: 901,
                lastErrorClass: 'TimeoutError',
                lastErrorAt: ago(1).toISOString(),
            },
        ])
        expect(res.errorClasses).toEqual([
            { errorClass: 'TimeoutError', command: 'play', count: 2 },
        ])
    })
})

describe('buildAcquisition', () => {
    it('builds the funnel, sources and bucketed reasons', async () => {
        const joinAt = ago(3)
        const { db } = fakeDb([
            [/ILIKE/, []],
            [
                /FROM guild_membership_events WHERE kind = 'JOIN'/,
                [
                    { g: G1, t: joinAt },
                    { g: G2, t: joinAt },
                ],
            ],
            [
                /FROM invite_clicks/,
                [
                    { source: 'topgg', n: 5n },
                    { source: null, n: 2n },
                ],
            ],
            [
                /unnest/,
                [
                    {
                        g: G1,
                        t: joinAt.toISOString(),
                        first_play: new Date(joinAt.getTime() + 3600_000),
                        days: 2n,
                    },
                ],
            ],
        ])
        ;(
            db as unknown as { $queryRaw: jest.Mock }
        ).$queryRaw.mockImplementation((async (
            strings: TemplateStringsArray,
            ...values: unknown[]
        ) => {
            const sql = strings.join('?').replace(/\s+/g, ' ')
            if (/ILIKE/.test(sql)) return []
            if (/kind = 'JOIN'/.test(sql))
                return [
                    { g: G1, t: joinAt },
                    { g: G2, t: joinAt },
                ]
            if (/invite_clicks/.test(sql))
                return [
                    { source: 'topgg', n: 5n },
                    { source: null, n: 2n },
                ]
            if (/unnest/.test(sql))
                return [
                    {
                        g: G1,
                        t: joinAt.toISOString(),
                        first_play: new Date(joinAt.getTime() + 3600_000),
                        days: 2n,
                    },
                ]
            if (/activation_events/.test(sql)) {
                return values[0] === 'guild_left'
                    ? [
                          { reason: 'h=1;plays=2;last=idle', n: 2n },
                          { reason: null, n: 1n },
                      ]
                    : [{ reason: 'restart:deploy', n: 4n }]
            }
            return []
        }) as never)
        const res = await buildAcquisition(db, '7d', 'external', NOW)
        expect(res.funnel).toEqual({
            clicks: 7,
            joins: 2,
            firstPlay: 1,
            returned: 1,
        })
        expect(res.sources).toEqual([
            { source: 'topgg', clicks: 5, joins: 1, firstPlay: 1 },
            { source: 'unknown', clicks: 0, joins: 1, firstPlay: 0 },
            { source: 'direct', clicks: 2, joins: 0, firstPlay: 0 },
        ])
        expect(res.leaveReasons).toEqual([
            { reason: 'idle', count: 2 },
            { reason: 'unknown', count: 1 },
        ])
        expect(res.sessionEndReasons).toEqual([{ reason: 'restart', count: 4 }])
    })
})

describe('buildSystem', () => {
    it('reports checks without secrets', async () => {
        redisGet.mockImplementation(async (key) =>
            key.includes('live') || key.includes('ops')
                ? JSON.stringify({
                      generatedAt: new Date(
                          NOW.getTime() - 30_000,
                      ).toISOString(),
                  })
                : null,
        )
        const { db } = fakeDb([[/SELECT 1/, [{ '?column?': 1 }]]])
        const res = await buildSystem(db, NOW, {
            NODE_ENV: 'production',
            npm_package_version: '2.17.0',
            SENTRY_RELEASE: 'abc123',
            SENTRY_API_TOKEN: 'secret-token',
            SENTRY_ORG: 'o',
            SENTRY_PROJECT: 'p',
        } as NodeJS.ProcessEnv)
        expect(res.backend).toMatchObject({
            version: '2.17.0',
            release: 'abc123',
            environment: 'production',
        })
        expect(res.checks.map((c) => c.name)).toEqual([
            'postgres',
            'redis',
            'live_snapshot',
        ])
        expect(res.checks.every((c) => c.ok)).toBe(true)
        expect(res.liveSnapshotAgeSeconds).toBe(30)
        expect(res.errorSource).toBe('sentry')
        expect(res.globalToggles).toEqual({ total: 2, enabled: 1 })
        expect(JSON.stringify(res)).not.toContain('secret-token')
    })

    it('reports redis down when PING fails, and survives a toggle query failure', async () => {
        redisPing.mockRejectedValueOnce(new Error('ECONNRESET'))
        redisGet.mockResolvedValue(null)
        const { db, raw } = fakeDb([])
        raw.globalFeatureToggle.findMany.mockRejectedValueOnce(
            new Error('db down'),
        )
        const res = await buildSystem(db, NOW, {} as NodeJS.ProcessEnv)
        expect(res.checks.find((c) => c.name === 'redis')?.ok).toBe(false)
        expect(res.globalToggles).toEqual({ total: 0, enabled: 0 })
    })

    it('does not hang when the toggle query never settles', async () => {
        jest.useFakeTimers()
        try {
            redisGet.mockResolvedValue(null)
            const { db, raw } = fakeDb([])
            raw.globalFeatureToggle.findMany.mockReturnValue(
                new Promise(() => undefined) as never,
            )
            const pending = buildSystem(db, NOW, {} as NodeJS.ProcessEnv)
            await jest.advanceTimersByTimeAsync(3_100)
            const res = await pending
            expect(res.globalToggles).toEqual({ total: 0, enabled: 0 })
        } finally {
            jest.useRealTimers()
        }
    })

    it('marks failing postgres and missing snapshot', async () => {
        redisGet.mockResolvedValue(null)
        const { db, raw } = fakeDb([])
        raw.$queryRaw.mockRejectedValueOnce(
            new Error('connection refused at db.internal'),
        )
        const res = await buildSystem(db, NOW, {} as NodeJS.ProcessEnv)
        const pg = res.checks.find((c) => c.name === 'postgres')!
        expect(pg.ok).toBe(false)
        expect(pg.detail).toBe('Error')
        expect(res.liveSnapshotAgeSeconds).toBeNull()
        expect(res.errorSource).toBe('none')
    })
})
