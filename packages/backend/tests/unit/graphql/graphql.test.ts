import { describe, test, expect, jest, beforeEach } from '@jest/globals'
import express from 'express'
import request from 'supertest'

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
            `{ guild(id: "${GUILD_ID}") { ${aliased(200)} } }`,
            'valid',
        )

        expect(res.body.errors[0].extensions.code).toBe('QUERY_TOO_COMPLEX')
        expect(res.body.errors[0].message).toContain('aliases 200/10')
        expect(res.body.data).toBeUndefined()
        expect(session).not.toHaveBeenCalled()
        expect(getHistory).not.toHaveBeenCalled()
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
})
