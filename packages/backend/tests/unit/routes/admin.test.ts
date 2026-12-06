import {
    beforeEach,
    afterEach,
    describe,
    expect,
    it,
    jest,
} from '@jest/globals'
import express from 'express'
import request from 'supertest'

const metrics = {
    overview: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
    servers: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
    serverDetail: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
    commands: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
    acquisition: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
    system: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
}
jest.mock('../../../src/services/adminMetrics', () => {
    const actual = jest.requireActual(
        '../../../src/services/adminMetrics/schemas',
    ) as { parseAdminQuery: unknown }
    return { adminMetrics: metrics, parseAdminQuery: actual.parseAdminQuery }
})
jest.mock('../../../src/services/GuildService', () => ({
    guildService: { getAllBotGuilds: jest.fn(async () => []) },
}))
jest.mock('../../../src/services/operations', () => ({
    readLiveSessions: jest.fn(async () => ({ available: false })),
    readRecentErrors: jest.fn(async () => ({ available: false })),
}))
jest.mock('../../../src/middleware/auth', () => ({
    requireAuth: (
        req: { header: (n: string) => string | undefined; userId?: string },
        res: { status: (n: number) => { json: (b: unknown) => void } },
        next: () => void,
    ) => {
        const user = req.header('x-test-user')
        if (!user) return res.status(401).json({ error: 'not authenticated' })
        req.userId = user
        next()
    },
}))

import { setupAdminRoutes } from '../../../src/routes/admin'
import { errorHandler } from '../../../src/middleware/errorHandler'
import {
    requireAdminViewer,
    resetAdminRoleCacheForTests,
} from '../../../src/middleware/requireAdmin'
import { requireAuth } from '../../../src/middleware/auth'

const SUPPORT_ROLE = '600000000000000002'
const MAINTAINER_ROLE = '600000000000000001'
const CONTRIBUTOR_ROLE = '600000000000000003'
const GUILD = '100000000000000001'

const USERS = {
    developer: '123456789',
    maintainer: '200000000000000001',
    support: '200000000000000002',
    contributor: '200000000000000003',
    nobody: '200000000000000004',
} as const
const MEMBERS: Record<string, string[]> = {
    [USERS.maintainer]: [MAINTAINER_ROLE],
    [USERS.support]: [SUPPORT_ROLE],
    [USERS.contributor]: [CONTRIBUTOR_ROLE],
}

let fetchMock: jest.SpiedFunction<typeof fetch>
const originalEnv = {
    token: process.env.DISCORD_TOKEN,
    maintainer: process.env.ADMIN_MAINTAINER_ROLES,
    support: process.env.ADMIN_SUPPORT_ROLES,
}

function buildApp() {
    const app = express()
    // The same mount as routes/index.ts.
    app.use('/api/admin', requireAuth as never, requireAdminViewer as never)
    setupAdminRoutes(app)
    app.use(errorHandler)
    return app
}

beforeEach(() => {
    jest.clearAllMocks()
    process.env.DISCORD_TOKEN = 'test-bot-token'
    // the matrix assumes the default role names
    delete process.env.ADMIN_MAINTAINER_ROLES
    delete process.env.ADMIN_SUPPORT_ROLES
    resetAdminRoleCacheForTests()
    for (const fn of Object.values(metrics)) fn.mockResolvedValue({ ok: true })
    fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation((async (
        url: unknown,
    ) => {
        const target = String(url)
        if (target.endsWith('/roles')) {
            return new Response(
                JSON.stringify([
                    { id: MAINTAINER_ROLE, name: 'Maintainer' },
                    { id: SUPPORT_ROLE, name: 'Support' },
                    { id: CONTRIBUTOR_ROLE, name: 'Contributor' },
                ]),
                { status: 200 },
            )
        }
        const roles = MEMBERS[target.split('/members/')[1]]
        return roles
            ? new Response(JSON.stringify({ roles }), { status: 200 })
            : new Response('{}', { status: 404 })
    }) as typeof fetch)
})

afterEach(() => {
    fetchMock.mockRestore()
    const restore = (key: string, value: string | undefined) => {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
    }
    restore('DISCORD_TOKEN', originalEnv.token)
    restore('ADMIN_MAINTAINER_ROLES', originalEnv.maintainer)
    restore('ADMIN_SUPPORT_ROLES', originalEnv.support)
})

const get = (path: string, user?: string) => {
    const req = request(buildApp()).get(path)
    return user ? req.set('x-test-user', user) : req
}

describe('access matrix', () => {
    // [path, developer, maintainer, support]
    const matrix: Array<[string, boolean, boolean, boolean]> = [
        ['/api/admin/overview', true, true, true],
        ['/api/admin/operations', true, true, true],
        ['/api/admin/servers', true, true, true],
        [`/api/admin/servers/${GUILD}`, true, true, true],
        ['/api/admin/commands', true, true, false],
        ['/api/admin/acquisition', true, true, false],
        ['/api/admin/system', true, true, false],
        ['/api/admin/guilds', true, false, false],
    ]

    it.each(matrix)('%s', async (path, dev, maintainer, support) => {
        const expected = (allowed: boolean) => (allowed ? 200 : 403)
        expect((await get(path, USERS.developer)).status).toBe(expected(dev))
        expect((await get(path, USERS.maintainer)).status).toBe(
            expected(maintainer),
        )
        expect((await get(path, USERS.support)).status).toBe(expected(support))
        expect((await get(path, USERS.contributor)).status).toBe(403)
        expect((await get(path, USERS.nobody)).status).toBe(403)
        expect((await get(path)).status).toBe(401)
    })

    it('read-only tiers may send HEAD where GET is allowed', async () => {
        for (const user of [USERS.maintainer, USERS.support]) {
            const res = await request(buildApp())
                .head('/api/admin/overview')
                .set('x-test-user', user)
            expect(res.status).toBe(200)
        }
        const denied = await request(buildApp())
            .head('/api/admin/commands')
            .set('x-test-user', USERS.support)
        expect(denied.status).toBe(403)
    })

    it.each(['post', 'put', 'patch', 'delete'] as const)(
        'read-only tiers get 403 on %s anywhere under /api/admin',
        async (method) => {
            for (const user of [USERS.maintainer, USERS.support]) {
                const res = await request(buildApp())
                    [method]('/api/admin/overview')
                    .set('x-test-user', user)
                expect(res.status).toBe(403)
            }
        },
    )
})

describe('metric endpoints', () => {
    it('passes period and scope and disables caching', async () => {
        const res = await get(
            '/api/admin/overview?period=14d&scope=all',
            USERS.developer,
        )
        expect(res.status).toBe(200)
        expect(res.headers['cache-control']).toBe('no-store')
        expect(metrics.overview).toHaveBeenCalledWith('14d', 'all')
    })

    it('defaults to 7d and external', async () => {
        await get('/api/admin/commands', USERS.developer)
        expect(metrics.commands).toHaveBeenCalledWith('7d', 'external')
    })

    it.each([
        '/api/admin/overview?period=90d',
        '/api/admin/servers?scope=nope',
        '/api/admin/commands?period=',
        '/api/admin/acquisition?period=7d&scope=x',
        `/api/admin/servers/${GUILD}?period=bad`,
    ])('400 for %s', async (path) => {
        const res = await get(path, USERS.developer)
        expect(res.status).toBe(400)
    })

    it('400 for a malformed guild id, 404 for an unknown one', async () => {
        expect(
            (await get('/api/admin/servers/abc', USERS.developer)).status,
        ).toBe(400)
        const { AppError } = await import('../../../src/errors/AppError')
        metrics.serverDetail.mockRejectedValueOnce(
            AppError.notFound('Server not found'),
        )
        expect(
            (await get(`/api/admin/servers/${GUILD}`, USERS.developer)).status,
        ).toBe(404)
    })

    it('system takes no query and returns the service body', async () => {
        metrics.system.mockResolvedValueOnce({ checks: [] })
        const res = await get('/api/admin/system', USERS.maintainer)
        expect(res.body).toEqual({ checks: [] })
    })
})
