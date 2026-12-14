import { jest } from '@jest/globals'

process.env.NODE_ENV = 'test'
process.env.CLIENT_ID = 'test-client-id'
process.env.CLIENT_SECRET = 'test-client-secret'
process.env.WEBAPP_REDIRECT_URI = 'http://localhost:3000/api/auth/callback'
process.env.WEBAPP_PORT = '3000'
process.env.WEBAPP_SESSION_SECRET = 'test-session-secret'
process.env.SESSION_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64')
process.env.DEVELOPER_USER_IDS = '123456789,987654321'
process.env.REDIS_HOST = 'localhost'
process.env.REDIS_PORT = '6379'

jest.mock('ioredis', () => {
    return jest.fn().mockImplementation(() => ({
        connect: jest
            .fn()
            .mockRejectedValue(new Error('not available') as never),
        disconnect: jest.fn(),
        on: jest.fn(),
        status: 'wait',
    }))
})

jest.mock('express-session', () => {
    class MockStore {}

    class MockMemoryStore extends MockStore {
        private readonly sessions = new Map<string, string>()

        get(
            sid: string,
            callback: (error?: Error, data?: unknown) => void,
        ): void {
            const raw = this.sessions.get(sid)
            callback(undefined, raw === undefined ? null : JSON.parse(raw))
        }

        set(
            sid: string,
            data: unknown,
            callback: (error?: Error) => void = () => {},
        ): void {
            this.sessions.set(sid, JSON.stringify(data))
            callback()
        }

        destroy(
            sid: string,
            callback: (error?: Error) => void = () => {},
        ): void {
            this.sessions.delete(sid)
            callback()
        }
    }

    const getCookieValue = (cookieHeader: string, cookieName: string) => {
        const match = cookieHeader.match(
            new RegExp(`(?:^|;\\s*)${cookieName}=([^;]+)`),
        )

        if (!match?.[1]) {
            return undefined
        }

        const decoded = decodeURIComponent(match[1])

        if (decoded.startsWith('s:')) {
            const unsigned = decoded.slice(2).split('.')[0]
            return unsigned || undefined
        }

        return decoded
    }

    const isHttpsForwarded = (req: {
        headers?: Record<string, string | string[] | undefined>
    }) => {
        const header = req.headers?.['x-forwarded-proto']
        const value = Array.isArray(header) ? header[0] : header
        return (
            typeof value === 'string' && value.toLowerCase().includes('https')
        )
    }

    let sessionCounter = 0
    const newSessionId = () => `mock-session-${++sessionCounter}`

    const normalizeSameSite = (value: unknown) => {
        if (value === 'none') return 'None'
        if (value === 'strict') return 'Strict'
        return 'Lax'
    }

    const sessionFactory = Object.assign(
        (options?: {
            name?: string
            cookie?: {
                secure?: boolean
                sameSite?: 'lax' | 'strict' | 'none' | boolean
                path?: string
                maxAge?: number
            }
        }) => {
            const cookieName = options?.name ?? 'connect.sid'
            const cookiePath = options?.cookie?.path ?? '/'
            const cookieSecure = Boolean(options?.cookie?.secure)
            const cookieSameSite = normalizeSameSite(options?.cookie?.sameSite)
            const cookieMaxAge = options?.cookie?.maxAge
            // One store per middleware instance, i.e. per test app.
            const store = new MockMemoryStore()

            return (
                req: {
                    sessionID?: string
                    headers?: Record<string, string | string[] | undefined>
                    session?: {
                        save: (cb: (err?: Error) => void) => void
                        destroy: (cb: (err?: Error) => void) => void
                        cookie?: unknown
                        [k: string]: unknown
                    }
                },
                res: {
                    setHeader?: (name: string, value: string) => void
                },
                next: () => void,
            ) => {
                const cookie = req.headers?.cookie
                const cookieHeader = Array.isArray(cookie) ? cookie[0] : cookie
                const sessionId =
                    typeof cookieHeader === 'string'
                        ? getCookieValue(cookieHeader, cookieName)
                        : undefined

                // Restore what an earlier request saved under this id.
                let restored: Record<string, unknown> = {}
                if (sessionId) {
                    store.get(sessionId, (_err, data) => {
                        if (data) restored = data as Record<string, unknown>
                    })
                }

                const plainData = () => {
                    const { cookie: _cookie, ...data } = (req.session ??
                        {}) as Record<string, unknown>
                    return data
                }
                const persist = (cb: (err?: Error) => void) => {
                    store.set(req.sessionID as string, plainData(), cb)
                }

                req.sessionID = sessionId
                req.session = {
                    ...restored,
                    save(cb: (err?: Error) => void) {
                        if (!req.sessionID) {
                            req.sessionID = newSessionId()
                        }

                        const canSetCookie =
                            !cookieSecure || isHttpsForwarded(req)

                        if (
                            canSetCookie &&
                            typeof res.setHeader === 'function'
                        ) {
                            const encoded = encodeURIComponent(
                                `s:${req.sessionID}.mock-signature`,
                            )
                            const expiresAt =
                                typeof cookieMaxAge === 'number'
                                    ? new Date(
                                          Date.now() + cookieMaxAge,
                                      ).toUTCString()
                                    : undefined
                            const expires = expiresAt
                                ? `; Expires=${expiresAt}`
                                : ''
                            const secure = cookieSecure ? '; Secure' : ''
                            const setCookieValue =
                                `${cookieName}=${encoded}` +
                                `; Path=${cookiePath}; HttpOnly` +
                                `${secure}; SameSite=${cookieSameSite}` +
                                expires

                            res.setHeader('Set-Cookie', setCookieValue)
                        }

                        persist(cb)
                    },
                    destroy(cb: (err?: Error) => void) {
                        if (req.sessionID) store.destroy(req.sessionID)
                        cb()
                    },
                    regenerate(cb: (err?: Error) => void) {
                        // Like express-session: new id, data dropped.
                        const session: Record<string, unknown> =
                            req.session ?? {}
                        for (const key of Object.keys(session)) {
                            if (typeof session[key] !== 'function') {
                                if (key !== 'cookie') delete session[key]
                            }
                        }
                        if (req.sessionID) store.destroy(req.sessionID)
                        req.sessionID = newSessionId()
                        cb()
                    },
                    cookie: options?.cookie ?? {},
                } as {
                    save: (cb: (err?: Error) => void) => void
                    destroy: (cb: (err?: Error) => void) => void
                    regenerate: (cb: (err?: Error) => void) => void
                    cookie: unknown
                    [k: string]: unknown
                }

                // Like express-session, write back changes made to a session
                // that already has an id, without waiting for save().
                const initial = JSON.stringify(plainData())
                const originalEnd = (
                    res as { end?: (...args: unknown[]) => unknown }
                ).end
                if (typeof originalEnd === 'function') {
                    ;(res as { end: (...args: unknown[]) => unknown }).end =
                        function (this: unknown, ...args: unknown[]) {
                            if (
                                req.sessionID &&
                                JSON.stringify(plainData()) !== initial
                            ) {
                                persist(() => {})
                            }
                            return originalEnd.apply(this, args)
                        }
                }
                next()
            }
        },
        {
            Store: MockStore,
            MemoryStore: MockMemoryStore,
        },
    )

    return sessionFactory
})

// Neutralize the @snazzah/davey native addon (Discord DAVE E2E encryption).
// It is pulled in transitively (config → youtubeConfig imports `QueryType` from
// discord-player → discord-voip → @snazzah/davey) and registers a native
// `CustomGC` handle that keeps the jest worker alive. Under maxWorkers > 1 jest
// force-exits the un-exitable worker, and whatever test is in-flight there times
// out at 30s — an intermittent, victim-varies failure that vanishes on rerun
// (#1322). discord-voip wraps the require in try/catch (DAVE is optional), and
// backend route tests never exercise it, so an empty module is safe.
jest.mock('@snazzah/davey', () => ({}))

jest.mock('chalk', () => ({
    default: {
        red: jest.fn((str: string) => str),
        green: jest.fn((str: string) => str),
        yellow: jest.fn((str: string) => str),
        blue: jest.fn((str: string) => str),
        cyan: jest.fn((str: string) => str),
        magenta: jest.fn((str: string) => str),
        white: jest.fn((str: string) => str),
        gray: jest.fn((str: string) => str),
        grey: jest.fn((str: string) => str),
        black: jest.fn((str: string) => str),
    },
}))

const passthrough = (_req: any, _res: any, next: any) => next()
jest.mock('../src/middleware/rateLimit', () => ({
    // Marks the response so a route test can assert the limiter is mounted.
    apiLimiter: (_req: any, res: any, next: any) => {
        res.setHeader('x-test-rate-limiter', 'api')
        next()
    },
    authLimiter: passthrough,
    writeLimiter: passthrough,
    supportLimiter: passthrough,
}))

jest.mock('@lucky/shared/utils/database/prismaClient', () => ({
    getPrismaClient: jest.fn(() => ({
        $connect: jest.fn(),
        $disconnect: jest.fn(),
    })),
    disconnectPrisma: jest.fn(),
}))

jest.mock('@lucky/shared/services', () => ({
    redisClient: {
        connect: jest.fn(() => Promise.resolve(true)),
        isHealthy: jest.fn(() => true),
        get: jest.fn(),
        set: jest.fn(),
        setex: jest.fn(),
        del: jest.fn(),
        ping: jest.fn(() => Promise.resolve('PONG')),
    },
    featureToggleService: {
        isEnabledGlobal: jest.fn(() => true),
        isEnabledForGuild: jest.fn(() => true),
    },
    moderationService: { createCase: jest.fn(), getCase: jest.fn() },
    autoModService: { getSettings: jest.fn() },
    autoMessageService: { getWelcomeMessage: jest.fn() },
    serverLogService: { createLog: jest.fn() },
    embedBuilderService: {},
    musicControlService: {},
}))

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    telemetryLog: jest.fn(),
    captureException: jest.fn(),
    // Pure crypto helpers: keep the real ones so link-state tests sign and
    // verify exactly as production does.
    LINK_STATE_TTL_SEC: jest.requireActual<
        typeof import('@lucky/shared/utils/linkState')
    >('@lucky/shared/utils/linkState').LINK_STATE_TTL_SEC,
    signLinkState: jest.requireActual<
        typeof import('@lucky/shared/utils/linkState')
    >('@lucky/shared/utils/linkState').signLinkState,
    verifyLinkState: jest.requireActual<
        typeof import('@lucky/shared/utils/linkState')
    >('@lucky/shared/utils/linkState').verifyLinkState,
    getPrismaClient: jest.fn(() => ({
        $connect: jest.fn(),
        $disconnect: jest.fn(),
    })),
}))

global.fetch = jest.fn<typeof fetch>() as jest.MockedFunction<typeof fetch>

global.console = {
    ...console,
    log: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
}

afterEach(() => {
    jest.clearAllMocks()
})
