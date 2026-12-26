import { describe, test, expect, jest, beforeEach } from '@jest/globals'
import { readFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import express from 'express'
import request from 'supertest'
import { parse, validate } from 'graphql'

// Real graphql, with parse and validate observable.
jest.mock('graphql', () => {
    const actual = jest.requireActual<typeof import('graphql')>('graphql')
    return {
        ...actual,
        parse: jest.fn(actual.parse),
        validate: jest.fn(actual.validate),
    }
})

jest.mock('../../../src/services/SessionService', () => ({
    sessionService: { getSession: jest.fn() },
}))

jest.mock('../../../src/services/GuildAccessService', () => ({
    guildAccessService: {
        resolveGuildContext: jest.fn(),
        listAuthorizedGuilds: jest.fn(),
        // Same rule as the real service: 'manage' covers 'view'.
        hasAccess: jest.fn(
            (
                context: { effectiveAccess: Record<string, string> },
                module: string,
                mode: string,
            ) => {
                const level = context.effectiveAccess[module] ?? 'none'
                return mode === 'view' ? level !== 'none' : level === 'manage'
            },
        ),
    },
}))

jest.mock('../../../src/services/MemberDisplayService', () => ({
    memberDisplayService: { get: jest.fn() },
}))

jest.mock('@lucky/shared/services', () => ({
    levelService: { getLeaderboard: jest.fn() },
    trackHistoryService: {
        generateStats: jest.fn(),
        getTrackHistory: jest.fn(),
        getTrackHistoryCount: jest.fn(),
    },
}))

import { sessionService } from '../../../src/services/SessionService'
import { guildAccessService } from '../../../src/services/GuildAccessService'
import { memberDisplayService } from '../../../src/services/MemberDisplayService'
import { levelService, trackHistoryService } from '@lucky/shared/services'
import { setupGraphqlRoute } from '../../../src/graphql'

type AsyncMock = jest.Mock<(...args: any[]) => Promise<any>>

const GUILD_ID = '111111111111111111'
const guild = { id: GUILD_ID, name: 'Lucky HQ', icon: null, owner: false }

const session = sessionService.getSession as AsyncMock
const resolveContext = guildAccessService.resolveGuildContext as AsyncMock
const listGuilds = guildAccessService.listAuthorizedGuilds as AsyncMock
const memberGet = memberDisplayService.get as AsyncMock
const getHistory = trackHistoryService.getTrackHistory as AsyncMock
const getLeaderboard = levelService.getLeaderboard as AsyncMock
const generateStats = trackHistoryService.generateStats as AsyncMock

function access(effectiveAccess: Record<string, string>) {
    return { guildId: GUILD_ID, effectiveAccess }
}

function buildApp() {
    const app = express()
    app.use(express.json())
    // Stand-in for express-session: the test cookie is the session id.
    app.use((req, _res, next) => {
        Object.defineProperty(req, 'sessionID', {
            value: req.header('x-session'),
            configurable: true,
        })
        next()
    })
    setupGraphqlRoute(app)
    return app
}

function gql(
    query: string,
    sessionId?: string,
    variables?: Record<string, unknown>,
) {
    const req = request(buildApp()).post('/api/graphql')
    if (sessionId) req.set('x-session', sessionId)
    return req.send({ query, variables })
}

describe('GraphQL read API', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        session.mockImplementation(async (id: string) =>
            id === 'valid' ? { userId: 'u1' } : null,
        )
        listGuilds.mockResolvedValue([guild])
    })

    test('denies a request with no valid session and reads nothing', async () => {
        const res = await gql('{ guilds { id } }', 'expired')

        expect(res.body.errors[0].extensions.code).toBe('UNAUTHENTICATED')
        expect(listGuilds).not.toHaveBeenCalled()
    })

    test('denies a server the user has no access to', async () => {
        resolveContext.mockResolvedValue(null)

        const res = await gql(`{ guild(id: "${GUILD_ID}") { name } }`, 'valid')

        expect(res.body.errors[0].extensions.code).toBe('FORBIDDEN')
        expect(res.body.data.guild).toBeNull()
        expect(listGuilds).not.toHaveBeenCalled()
    })

    test('checks each field against its own module', async () => {
        resolveContext.mockResolvedValue(
            access({ overview: 'view', music: 'none', settings: 'view' }),
        )
        getLeaderboard.mockResolvedValue([])

        const res = await gql(
            `{ guild(id: "${GUILD_ID}") {
                name
                stats { totalTracks }
                trackHistory { total }
                leaderboard { userId }
            } }`,
            'valid',
        )

        expect(res.body.data.guild.name).toBe('Lucky HQ')
        const denied = res.body.errors.map(
            (e: { path: string[]; extensions: { code: string } }) =>
                [e.path.join('.'), e.extensions.code] as const,
        )
        expect(denied).toEqual(
            expect.arrayContaining([
                ['guild.stats', 'FORBIDDEN'],
                ['guild.trackHistory', 'FORBIDDEN'],
            ]),
        )
        expect(generateStats).not.toHaveBeenCalled()
        expect(getHistory).not.toHaveBeenCalled()
        // settings is viewable, so the leaderboard resolves.
        expect(getLeaderboard).toHaveBeenCalled()
    })

    test('returns stats, history and ranked leaderboard for an allowed user', async () => {
        resolveContext.mockResolvedValue(
            access({ overview: 'view', music: 'view', settings: 'view' }),
        )
        generateStats.mockResolvedValue({
            totalTracks: 7,
            totalPlayTime: 1200,
            topArtists: [{ artist: 'Milo J', plays: 4 }],
            topTracks: [
                {
                    trackId: 't1',
                    title: 'Song',
                    author: 'Milo J',
                    url: 'https://x/1',
                    thumbnail: 'https://i.ytimg.com/vi/x/hq.jpg',
                    plays: 4,
                },
            ],
        })
        getHistory.mockResolvedValue([
            {
                trackId: 't1',
                title: 'Song',
                author: 'Milo J',
                duration: '3:00',
                url: 'https://x/1',
                timestamp: Date.UTC(2026, 11, 1),
                guildId: GUILD_ID,
                playedBy: 'u9',
            },
        ])
        ;(
            trackHistoryService.getTrackHistoryCount as AsyncMock
        ).mockResolvedValue(42)
        memberGet.mockResolvedValue({ name: 'Ana', avatarUrl: null })
        getLeaderboard.mockResolvedValue([
            { userId: 'a', displayName: 'A', xp: 900, level: 5 },
            { userId: 'b', displayName: null, xp: 400, level: 3 },
        ])

        const res = await gql(
            `{ guild(id: "${GUILD_ID}") {
                stats { totalTracks topArtists { artist plays } topTracks { title thumbnail } }
                trackHistory(limit: 1) { total entries { title playedAt playedByName skipped } }
                leaderboard(limit: 2) { rank userId xp }
            } }`,
            'valid',
        )

        expect(res.body.errors).toBeUndefined()
        const g = res.body.data.guild
        expect(g.stats.topArtists).toEqual([{ artist: 'Milo J', plays: 4 }])
        expect(g.stats.topTracks).toEqual([
            { title: 'Song', thumbnail: 'https://i.ytimg.com/vi/x/hq.jpg' },
        ])
        expect(g.trackHistory.total).toBe(42)
        expect(g.trackHistory.entries[0]).toEqual({
            title: 'Song',
            playedAt: '2026-12-01T00:00:00.000Z',
            playedByName: 'Ana',
            skipped: false,
        })
        expect(g.leaderboard.map((e: { rank: number }) => e.rank)).toEqual([
            1, 2,
        ])
    })

    test('resolves access once per server and member names once per member', async () => {
        resolveContext.mockResolvedValue(
            access({ overview: 'view', music: 'view', settings: 'view' }),
        )
        const row = (id: string, by: string) => ({
            trackId: id,
            title: id,
            author: 'x',
            duration: '1:00',
            url: 'u',
            timestamp: 0,
            guildId: GUILD_ID,
            playedBy: by,
        })
        getHistory.mockResolvedValue([
            row('a', 'u9'),
            row('b', 'u9'),
            row('c', 'u9'),
            row('d', 'u8'),
        ])
        ;(
            trackHistoryService.getTrackHistoryCount as AsyncMock
        ).mockResolvedValue(4)
        generateStats.mockResolvedValue(null)
        getLeaderboard.mockResolvedValue([])
        memberGet.mockResolvedValue({ name: 'Ana', avatarUrl: null })

        const res = await gql(
            `{ guild(id: "${GUILD_ID}") {
                stats { totalTracks }
                trackHistory { entries { playedByName } }
                leaderboard { userId }
            } }`,
            'valid',
        )

        expect(res.body.errors).toBeUndefined()
        expect(resolveContext).toHaveBeenCalledTimes(1)
        expect(memberGet).toHaveBeenCalledTimes(2)
    })

    test('caps page sizes', async () => {
        resolveContext.mockResolvedValue(
            access({ overview: 'view', music: 'view', settings: 'view' }),
        )
        getHistory.mockResolvedValue([])
        ;(
            trackHistoryService.getTrackHistoryCount as AsyncMock
        ).mockResolvedValue(0)
        getLeaderboard.mockResolvedValue([])

        await gql(
            `{ guild(id: "${GUILD_ID}") {
                trackHistory(limit: 9999, offset: -5) { total }
                leaderboard(limit: 9999) { userId }
            } }`,
            'valid',
        )

        expect(getHistory).toHaveBeenCalledWith(GUILD_ID, 100, 0)
        expect(getLeaderboard).toHaveBeenCalledWith(GUILD_ID, 50)
    })
})

describe('GraphQL query limits', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        session.mockResolvedValue({ userId: 'u1' })
        listGuilds.mockResolvedValue([guild])
        resolveContext.mockResolvedValue(
            access({ overview: 'view', music: 'view', settings: 'view' }),
        )
        getHistory.mockResolvedValue([])
        ;(
            trackHistoryService.getTrackHistoryCount as AsyncMock
        ).mockResolvedValue(0)
    })

    const aliased = (count: number) =>
        Array.from(
            { length: count },
            (_, i) => `h${i}: trackHistory(limit: 100) { total }`,
        ).join('\n')

    test('rejects an aliased flood before any resolver runs', async () => {
        const res = await gql(
            `{ guild(id: "${GUILD_ID}") { ${aliased(150)} } }`,
            'valid',
        )

        expect(res.body.errors[0].extensions.code).toBe('QUERY_TOO_COMPLEX')
        expect(res.body.errors[0].message).toContain('aliases 150/10')
        expect(res.body.data).toBeUndefined()
        expect(session).not.toHaveBeenCalled()
        expect(getHistory).not.toHaveBeenCalled()
    })

    test('reports only the limits when a query is over them', async () => {
        const res = await gql(
            `{ guild(id: "${GUILD_ID}") { ${aliased(11)} unknownField } }`,
            'valid',
        )

        expect(
            res.body.errors.map((e: { message: string }) => e.message),
        ).toEqual(['Query exceeds limits: aliases 11/10'])
    })

    test('counts aliases hidden in fragments', async () => {
        const res = await gql(
            `query { guild(id: "${GUILD_ID}") { ...F } }
             fragment F on Guild { ${aliased(11)} }`,
            'valid',
        )

        expect(res.body.errors[0].message).toContain('aliases 11/10')
        expect(getHistory).not.toHaveBeenCalled()
    })

    test('weighs database fields under the server list by the list', async () => {
        const res = await gql(
            '{ guilds { stats { totalTracks } trackHistory { total } leaderboard { userId } r: stats { totalTracks } } }',
            'valid',
        )

        expect(res.body.errors[0].message).toContain('cost 40/30')
        expect(generateStats).not.toHaveBeenCalled()
    })

    test('lets a normal dashboard query through', async () => {
        const res = await gql(
            `{ guilds { id name }
               guild(id: "${GUILD_ID}") {
                 recent: trackHistory(limit: 20) { total entries { title playedByName } }
               } }`,
            'valid',
        )

        expect(res.body.errors).toBeUndefined()
        expect(getHistory).toHaveBeenCalledWith(GUILD_ID, 20, 0)
    })

    test('serves the track history page query and skips stats on later pages', async () => {
        resolveContext.mockResolvedValue(
            access({ overview: 'view', music: 'view' }),
        )
        getHistory.mockResolvedValue([])
        ;(
            trackHistoryService.getTrackHistoryCount as AsyncMock
        ).mockResolvedValue(0)
        generateStats.mockResolvedValue(null)
        const query = `query Page($guildId: ID!, $limit: Int!, $offset: Int!, $withStats: Boolean!) {
            guild(id: $guildId) {
                stats @include(if: $withStats) { totalTracks topTracks { title thumbnail } }
                trackHistory(limit: $limit, offset: $offset) { total entries { title playedAt } }
            } }`
        const vars = { guildId: GUILD_ID, limit: 50, offset: 50 }

        const later = await gql(query, 'valid', { ...vars, withStats: false })

        expect(later.body.errors).toBeUndefined()
        expect(later.body.data.guild).toEqual({
            trackHistory: { total: 0, entries: [] },
        })
        expect(generateStats).not.toHaveBeenCalled()
        expect(getHistory).toHaveBeenCalledWith(GUILD_ID, 50, 50)

        const first = await gql(query, 'valid', { ...vars, withStats: true })

        expect(first.body.errors).toBeUndefined()
        expect(generateStats).toHaveBeenCalledTimes(1)
    })

    // A valid query padded with a comment up to the wanted length.
    const ofLength = (length: number) =>
        '{ guilds { id } } #'.padEnd(length, 'x')

    const post = (contentType: string, body: string) =>
        request(buildApp())
            .post('/api/graphql')
            .set('x-session', 'valid')
            .set('content-type', contentType)
            .send(body)

    const transports: Array<[string, (query: string) => request.Test]> = [
        ['application/json', (query) => gql(query, 'valid')],
        [
            'application/graphql+json',
            (query) =>
                post('application/graphql+json', JSON.stringify({ query })),
        ],
        ['application/graphql', (query) => post('application/graphql', query)],
        [
            'application/x-www-form-urlencoded',
            (query) =>
                post(
                    'application/x-www-form-urlencoded',
                    new URLSearchParams({ query }).toString(),
                ),
        ],
        [
            'multipart/form-data',
            (query) =>
                request(buildApp())
                    .post('/api/graphql')
                    .set('x-session', 'valid')
                    .field('operations', JSON.stringify({ query })),
        ],
        [
            'GET',
            (query) =>
                request(buildApp())
                    .get('/api/graphql')
                    .query({ query })
                    .set('x-session', 'valid'),
        ],
    ]

    test.each(transports)(
        'rejects a query over the length limit sent as %s',
        async (_name, send) => {
            const res = await send(ofLength(8001))

            expect(res.body.errors[0].extensions.code).toBe('QUERY_TOO_COMPLEX')
            expect(res.body.errors[0].message).toBe(
                'Query exceeds limits: length 8001/8000',
            )
            expect(session).not.toHaveBeenCalled()
            expect(listGuilds).not.toHaveBeenCalled()
        },
    )

    test.each(['variables', 'extensions'])(
        'rejects invalid GET %s JSON and accepts valid GET parameters',
        async (parameter) => {
            const app = buildApp()
            const query = 'query ($id: ID!) { guild(id: $id) { id } }'
            const invalid = await request(app)
                .get('/api/graphql')
                .set('accept', 'application/json')
                .set('x-session', 'valid')
                .query({ query, [parameter]: '{bad' })

            expect(invalid.status).toBe(400)
            expect(invalid.body.errors).toEqual([
                {
                    message: `GET ${parameter} must be valid JSON.`,
                    extensions: { code: 'BAD_REQUEST' },
                },
            ])
            expect(session).not.toHaveBeenCalled()

            const valid = await request(app)
                .get('/api/graphql')
                .set('accept', 'application/json')
                .set('x-session', 'valid')
                .query({
                    query,
                    variables: JSON.stringify({ id: GUILD_ID }),
                    extensions: '{}',
                })

            expect(valid.status).toBe(200)
            expect(valid.body.errors).toBeUndefined()
            expect(valid.body.data).toEqual({ guild: { id: GUILD_ID } })
        },
    )

    test.each([
        [
            'selection sets',
            `{${'x{'.repeat(2500)}__typename${'}'.repeat(2501)}`,
        ],
        [
            'list values',
            `{ guild(id: ${'['.repeat(2500)}"a"${']'.repeat(2500)}) { id } }`,
        ],
        [
            'object values',
            `{ guild(id: ${'{x:'.repeat(1700)}"a"${'}'.repeat(1700)}) { id } }`,
        ],
    ])(
        'rejects extreme nesting of %s before the recursive parser',
        async (_name, query) => {
            const res = await gql(query, 'valid')

            expect(res.status).toBe(400)
            expect(res.body.errors[0].extensions.code).toBe('QUERY_TOO_COMPLEX')
            expect(res.body.errors[0].message).toContain('syntax nesting')
            expect(
                jest
                    .mocked(parse)
                    .mock.calls.filter(([source]) => source === query),
            ).toHaveLength(0)
            expect(session).not.toHaveBeenCalled()
            expect(listGuilds).not.toHaveBeenCalled()
        },
    )

    test('does not count braces inside comments or string values as syntax nesting', async () => {
        const braces = '{'.repeat(501)
        const res = await gql(
            `{ guild(id: "${braces}") { id } } # ${braces}`,
            'valid',
        )

        expect(res.status).toBe(200)
        expect(res.body.errors).toBeUndefined()
        expect(res.body.data).toEqual({ guild: null })
    })

    test('accepts a query of exactly the maximum length', async () => {
        const res = await gql(ofLength(8000), 'valid')

        expect(res.body.errors).toBeUndefined()
        expect(listGuilds).toHaveBeenCalled()
    })

    test('answers a body with no parameters as a bad request', async () => {
        const res = await request(buildApp())
            .post('/api/graphql')
            .field('operations', 'null')

        expect(res.body.errors[0].extensions.code).toBe('BAD_REQUEST')
    })

    test('accepts the query the dashboard sends', async () => {
        const source = readFileSync(
            join(
                __dirname,
                '../../../../frontend/src/services/trackHistoryGraphql.ts',
            ),
            'utf8',
        )
        const query = /TRACK_HISTORY_PAGE_QUERY = [^`]*`([^`]*)`/.exec(source)
        expect(query).not.toBeNull()
        generateStats.mockResolvedValue(null)

        const res = await gql(query![1], 'valid', {
            guildId: GUILD_ID,
            limit: 50,
            offset: 0,
            withStats: true,
        })

        expect(res.body.errors).toBeUndefined()
        expect(res.body.data.guild.trackHistory.total).toBe(0)
    })
})

describe('GraphQL body limit', () => {
    const LIMIT = 102_400
    const query = '{ guilds { id } }'

    beforeEach(() => {
        jest.clearAllMocks()
        session.mockResolvedValue({ userId: 'u1' })
        listGuilds.mockResolvedValue([guild])
    })

    const padding = 'x'.repeat(LIMIT)

    // A short query, so only the size of the body can reject it.
    const form = (variables: string) =>
        new URLSearchParams({
            query,
            variables: JSON.stringify({ unused: variables }),
        }).toString()

    const post = () =>
        request(buildApp()).post('/api/graphql').set('x-session', 'valid')

    const oversized: Array<[string, () => request.Test]> = [
        [
            'application/graphql',
            () =>
                post()
                    .set('content-type', 'application/graphql')
                    .send(`${query} #${padding}`),
        ],
        [
            'urlencoded variables',
            () =>
                post()
                    .set('content-type', 'application/x-www-form-urlencoded')
                    .send(form(padding)),
        ],
        [
            'urlencoded extensions',
            () =>
                post()
                    .set('content-type', 'application/x-www-form-urlencoded')
                    .send(
                        new URLSearchParams({
                            query,
                            extensions: JSON.stringify({ unused: padding }),
                        }).toString(),
                    ),
        ],
        [
            'multipart operations',
            () =>
                post().field(
                    'operations',
                    JSON.stringify({ query, variables: { unused: padding } }),
                ),
        ],
        [
            'multipart map',
            () =>
                post()
                    .field('operations', JSON.stringify({ query }))
                    .field('map', JSON.stringify({ [padding]: [] })),
        ],
    ]

    test.each(oversized)(
        'answers 413 to an oversized %s body',
        async (_name, send) => {
            const res = await send()

            expect(res.status).toBe(413)
            expect(session).not.toHaveBeenCalled()
            expect(listGuilds).not.toHaveBeenCalled()
        },
    )

    test('stops at the limit when the body has no declared length', async () => {
        const server = buildApp().listen(0)
        const { port } = server.address() as AddressInfo
        const client = httpRequest({
            port,
            method: 'POST',
            path: '/api/graphql',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'x-session': 'valid',
            },
        })
        try {
            const outcome = new Promise((resolve) => {
                client.on('response', (res) => resolve(res.statusCode))
                client.on('error', (error: NodeJS.ErrnoException) =>
                    resolve(error.code),
                )
            })
            // Chunked and never ended, so the server cannot be waiting for
            // the rest of the body. Without a declared length it drops the
            // connection instead of answering 413.
            client.write(form(padding))

            expect(await outcome).toBe('ECONNRESET')
            expect(session).not.toHaveBeenCalled()
            expect(listGuilds).not.toHaveBeenCalled()
        } finally {
            client.destroy()
            server.closeAllConnections()
            server.close()
        }
    })

    test('answers 413 to a body one byte over the maximum', async () => {
        const body = form('x'.repeat(LIMIT + 1 - form('').length))
        expect(body).toHaveLength(LIMIT + 1)

        const res = await post()
            .set('content-type', 'application/x-www-form-urlencoded')
            .send(body)

        expect(res.status).toBe(413)
        expect(listGuilds).not.toHaveBeenCalled()
    })

    test('accepts a body of exactly the maximum size', async () => {
        const body = form('x'.repeat(LIMIT - form('').length))
        expect(body).toHaveLength(LIMIT)

        const res = await post()
            .set('content-type', 'application/x-www-form-urlencoded')
            .send(body)

        expect(res.body.errors).toBeUndefined()
        expect(listGuilds).toHaveBeenCalled()
    })
})

describe('GraphQL document handling', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        session.mockResolvedValue({ userId: 'u1' })
    })

    test('parses and validates the same query again on every request', async () => {
        const app = buildApp()
        const query = '{ guilds { unknownField } }'
        const send = () =>
            request(app)
                .post('/api/graphql')
                .set('x-session', 'valid')
                .send({ query })

        await send()
        await send()

        const parsed = jest
            .mocked(parse)
            .mock.calls.filter(([source]) => source === query)
        // The standard rules are the call with more than one rule.
        const validated = jest
            .mocked(validate)
            .mock.calls.filter(([, , rules]) => (rules?.length ?? 0) > 1)
        expect(parsed).toHaveLength(2)
        expect(validated).toHaveLength(2)
    })
})

describe('GraphQL query parameter', () => {
    test.each([
        ['a long array', Array.from({ length: 9000 }, () => 0)],
        ['an object with a large length', { length: 9999 }],
        [
            'an object whose length cannot be compared',
            { length: { valueOf: 1, toString: 1 } },
        ],
    ])('answers %s as a bad request', async (_name, query) => {
        const res = await request(buildApp())
            .post('/api/graphql')
            .send({ query })

        expect(res.status).toBe(400)
        expect(res.body.errors[0].extensions.code).toBe('BAD_REQUEST')
    })
})
