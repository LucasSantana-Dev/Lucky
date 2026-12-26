/**
 * Every admin panel API, every kind of caller. The admin panel is the one
 * part of the dashboard that shows data across all servers, so a hole here
 * leaks everything at once.
 *
 * The app is wired the way routes/index.ts wires it: the real prefix gates
 * (setupAdminGates) in front of the real admin, support and toggle routes.
 * The routes are read back from the Express router, so a new route under
 * /api/admin or /api/toggles/global fails this test until it is given a row
 * in ACCESS below. The matrix mirrors the panel's own
 * (frontend/src/components/Admin/adminAccess.ts):
 *
 * - developer: everything, and the only caller that may write.
 * - maintainer: every page, read only.
 * - support: overview, live, servers and support, read only.
 * - anyone else, signed in or not: nothing.
 */
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    jest,
    test,
} from '@jest/globals'
import request from 'supertest'
import express, { type Express } from 'express'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { errorHandler } from '../../../src/middleware/errorHandler'
import { sessionService } from '../../../src/services/SessionService'
import { resetAdminRoleCacheForTests } from '../../../src/middleware/requireAdmin'
import { setupAdminGates } from '../../../src/routes/adminGates'
import { setupAdminRoutes } from '../../../src/routes/admin'
import { setupSupportRoutes } from '../../../src/routes/support'
import { setupToggleRoutes } from '../../../src/routes/toggles'
import { MOCK_SESSION_DATA } from '../../fixtures/mock-data'

jest.mock('../../../src/services/SessionService', () => ({
    sessionService: { getSession: jest.fn() },
}))

jest.mock('../../../src/utils/discordClientAccessor', () => ({
    getBotToken: () => 'bot-token',
}))

// The rate limiter is not what is under test, and the matrix sends more
// requests than it allows per minute.
jest.mock('../../../src/middleware/rateLimit', () => {
    const pass = (_req: unknown, _res: unknown, next: () => void) => next()
    return {
        writeLimiter: pass,
        apiLimiter: pass,
        supportLimiter: pass,
    }
})

/** Every data source behind the admin routes; a call means the gate let it through. */
const mockReached = jest.fn()
function mockAnswer(value: unknown) {
    return async () => {
        mockReached()
        return value
    }
}

jest.mock('../../../src/services/adminMetrics', () => ({
    parseAdminQuery: () => ({ period: '7d', scope: 'external' }),
    adminMetrics: {
        overview: mockAnswer({}),
        servers: mockAnswer({}),
        serverDetail: mockAnswer({}),
        commands: mockAnswer({}),
        acquisition: mockAnswer({}),
        system: mockAnswer({}),
    },
}))

jest.mock('../../../src/services/operations', () => ({
    readLiveSessions: mockAnswer([]),
    readRecentErrors: mockAnswer([]),
}))

jest.mock('../../../src/services/GuildService', () => ({
    guildService: { getAllBotGuilds: mockAnswer([]) },
}))

jest.mock('@lucky/shared/services', () => ({
    SupportReportService: class {
        updateStatus = mockAnswer(true)
        list = mockAnswer([])
        get = mockAnswer({ id: 'r1', image: Buffer.from('x') })
        create = mockAnswer({ id: 'r1' })
    },
    featureToggleService: {
        getAllToggles: () => {
            mockReached()
            return new Map([['TEST_FLAG', {}]])
        },
        getGlobalToggleStatus: mockAnswer({
            enabled: true,
            provider: 'db',
            writable: true,
        }),
        getGlobalToggleProvider: () => 'db',
        setGlobalFeatureToggle: mockAnswer(undefined),
        getGlobalStatesStrict: mockAnswer({}),
    },
}))

type Caller = 'anonymous' | 'user' | 'support' | 'maintainer' | 'developer'
type Tier = 'developer' | 'maintainer' | 'viewer'

const USER_IDS: Record<Exclude<Caller, 'anonymous'>, string> = {
    user: '100000000000000001',
    support: '100000000000000002',
    maintainer: '100000000000000003',
    developer: '100000000000000004',
}
const SUPPORT_ROLE = '900000000000000001'
const MAINTAINER_ROLE = '900000000000000002'

/** method + route path (as registered) -> who may call it. */
const ACCESS: Record<string, Tier> = {
    'GET /api/admin/guilds': 'developer',
    'GET /api/admin/operations': 'viewer',
    'GET /api/admin/overview': 'viewer',
    'GET /api/admin/servers': 'viewer',
    'GET /api/admin/servers/:guildId': 'viewer',
    'GET /api/admin/commands': 'maintainer',
    'GET /api/admin/acquisition': 'maintainer',
    'GET /api/admin/system': 'maintainer',
    'PATCH /api/admin/support/:id/status': 'developer',
    'GET /api/admin/support': 'viewer',
    'GET /api/admin/support/:id': 'viewer',
    'GET /api/admin/support/:id/image': 'viewer',
    'GET /api/toggles/global': 'maintainer',
    'GET /api/toggles/global/:name': 'maintainer',
    'POST /api/toggles/global/:name': 'developer',
}

const ALLOWED: Record<Tier, Caller[]> = {
    developer: ['developer'],
    maintainer: ['developer', 'maintainer'],
    viewer: ['developer', 'maintainer', 'support'],
}

const ADMIN_PREFIXES = ['/api/admin', '/api/toggles/global']

/** A concrete URL for a registered path. */
function concrete(path: string): string {
    return path
        .replace(':guildId', '111111111111111111')
        .replace(':id', 'r1')
        .replace(':name', 'TEST_FLAG')
}

type RouteLayer = {
    route?: { path: string; methods: Record<string, boolean> }
}

/** Every method + path registered under the admin prefixes. */
function adminRoutes(app: Express): string[] {
    const stack = (app as unknown as { router: { stack: RouteLayer[] } }).router
        .stack
    const out: string[] = []
    for (const layer of stack) {
        const route = layer.route
        if (!route) continue
        if (!ADMIN_PREFIXES.some((p) => route.path.startsWith(p))) continue
        for (const [method, on] of Object.entries(route.methods)) {
            if (on && method !== '_all') {
                out.push(`${method.toUpperCase()} ${route.path}`)
            }
        }
    }
    return out.sort()
}

function buildApp(): Express {
    const app = express()
    app.use(express.json())
    setupSessionMiddleware(app)
    setupAdminGates(app)
    setupAdminRoutes(app)
    setupSupportRoutes(app)
    setupToggleRoutes(app)
    app.use(errorHandler)
    return app
}

let caller: Caller = 'anonymous'

function memberRoles(userId: string): string[] | null {
    if (userId === USER_IDS.support) return [SUPPORT_ROLE]
    if (userId === USER_IDS.maintainer) return [MAINTAINER_ROLE]
    if (userId === USER_IDS.user) return ['900000000000000099']
    return null
}

const realFetch = global.fetch

describe('admin panel gate matrix', () => {
    let app: Express

    beforeAll(() => {
        process.env.DEVELOPER_USER_IDS = USER_IDS.developer
        process.env.ADMIN_SUPPORT_ROLES = SUPPORT_ROLE
        process.env.ADMIN_MAINTAINER_ROLES = MAINTAINER_ROLE
        // The support server's member lookup, as Discord answers it.
        global.fetch = jest.fn(async (input: unknown) => {
            const url = String(input)
            const userId = url.split('/members/')[1] ?? ''
            const roles = memberRoles(userId)
            return roles === null
                ? new Response('{}', { status: 404 })
                : new Response(JSON.stringify({ roles }), { status: 200 })
        }) as typeof fetch
        app = buildApp()
    })

    afterAll(() => {
        global.fetch = realFetch
        delete process.env.DEVELOPER_USER_IDS
        delete process.env.ADMIN_SUPPORT_ROLES
        delete process.env.ADMIN_MAINTAINER_ROLES
    })

    beforeEach(() => {
        mockReached.mockClear()
        resetAdminRoleCacheForTests()
        caller = 'anonymous'
        jest.mocked(sessionService.getSession).mockImplementation(async () =>
            caller === 'anonymous'
                ? null
                : { ...MOCK_SESSION_DATA, userId: USER_IDS[caller] },
        )
    })

    function send(method: string, path: string) {
        const agent = request(app)
        const url = concrete(path)
        if (method === 'PATCH')
            return agent
                .patch(url)
                .send({
                    expectedStatus: 'new',
                    status: 'read',
                    expectedRevision: 0,
                })
                .set('Cookie', ['sessionId=any'])
        const req =
            method === 'POST'
                ? agent.post(url).send({ enabled: false })
                : agent.get(url)
        return req.set('Cookie', ['sessionId=any'])
    }

    test('every admin route has a row in the matrix, and no row is stale', () => {
        expect(adminRoutes(app)).toEqual(Object.keys(ACCESS).sort())
    })

    const callers: Caller[] = [
        'anonymous',
        'user',
        'support',
        'maintainer',
        'developer',
    ]

    const cases = Object.entries(ACCESS).flatMap(([key, tier]) =>
        callers.map((who) => ({
            key,
            who,
            allowed: ALLOWED[tier].includes(who),
        })),
    )
    const allowedCases = cases.filter((c) => c.allowed)
    const refusedCases = cases.filter((c) => !c.allowed)

    test.each(allowedCases)('$key as $who: allowed', async ({ key, who }) => {
        const [method, path] = key.split(' ') as [string, string]
        caller = who
        const res = await send(method, path)
        expect([401, 403]).not.toContain(res.status)
        expect(mockReached).toHaveBeenCalled()
        expect(res.headers['cache-control']).toContain('no-store')
    })

    test.each(refusedCases)('$key as $who: refused', async ({ key, who }) => {
        const [method, path] = key.split(' ') as [string, string]
        caller = who
        const res = await send(method, path)
        expect(res.status).toBe(who === 'anonymous' ? 401 : 403)
        expect(mockReached).not.toHaveBeenCalled()
    })

    // A read-only tier stays read-only on every verb, also on paths that have
    // no write route today.
    for (const who of ['support', 'maintainer'] as const) {
        for (const method of ['post', 'put', 'patch', 'delete'] as const) {
            test(`${method.toUpperCase()} as ${who} is refused before any route`, async () => {
                caller = who
                for (const url of [
                    '/api/admin/overview',
                    '/api/admin/support/r1',
                    '/api/toggles/global/TEST_FLAG',
                ]) {
                    const res = await request(app)
                        [method](url)
                        .send({ enabled: true })
                        .set('Cookie', ['sessionId=any'])
                    expect(res.status).toBe(403)
                }
                expect(mockReached).not.toHaveBeenCalled()
            })
        }
    }

    // Spellings of the same path must hit the gate, never a handler.
    const variants = [
        '/api/ADMIN/overview',
        '/api/Admin/Servers',
        '/api/admin/overview/',
        '/api/admin//overview',
        '/api/admin/overview?scope=all',
        '/api/admin/%73ystem',
        '/API/TOGGLES/GLOBAL',
        '/api/toggles/global/',
        '/api/admin/support/r1/image/',
    ]
    for (const url of variants) {
        test(`${url} as anonymous never reaches data`, async () => {
            const res = await request(app).get(url)
            expect([401, 404]).toContain(res.status)
            expect(mockReached).not.toHaveBeenCalled()
        })
        test(`${url} as a signed-in non-admin never reaches data`, async () => {
            caller = 'user'
            const res = await request(app)
                .get(url)
                .set('Cookie', ['sessionId=any'])
            expect([403, 404]).toContain(res.status)
            expect(mockReached).not.toHaveBeenCalled()
        })
    }

    test('a Discord outage fails closed for role holders', async () => {
        caller = 'support'
        jest.mocked(global.fetch).mockRejectedValueOnce(new Error('down'))
        const res = await send('GET', '/api/admin/overview')
        expect(res.status).toBe(403)
        expect(mockReached).not.toHaveBeenCalled()
    })
})
