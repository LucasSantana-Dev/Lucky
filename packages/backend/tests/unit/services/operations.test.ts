import { describe, test, expect, beforeEach, jest } from '@jest/globals'

const mockRedisGet = jest.fn<(key: string) => Promise<string | null>>()
jest.mock('@lucky/shared/services', () => ({
    redisClient: { get: (key: string) => mockRedisGet(key) },
}))

import {
    createErrorSource,
    readLiveSessions,
    readRecentErrors,
    resetOperationsCacheForTests,
    SentryErrorSource,
    type ErrorSource,
} from '../../../src/services/operations'

const SNAPSHOT = {
    generatedAt: '2026-12-04T18:00:00.000Z',
    totalGuilds: 48,
    externalGuilds: 46,
    activeSessions: 1,
    externalSessions: 1,
    internalSessions: 0,
    listeners: 3,
    externalListeners: 3,
    sessions: [{ guildId: '1', guildName: 'Game Room', external: true }],
}

function fakeFetch(status: number, body: unknown) {
    return jest.fn(async () => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    })) as unknown as typeof fetch & jest.Mock
}

describe('operations service', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        resetOperationsCacheForTests()
    })

    describe('readLiveSessions', () => {
        test('returns the bot snapshot from Redis', async () => {
            mockRedisGet.mockResolvedValue(JSON.stringify(SNAPSHOT))
            await expect(readLiveSessions()).resolves.toEqual({
                available: true,
                snapshot: SNAPSHOT,
            })
            expect(mockRedisGet).toHaveBeenCalledWith('bot:ops:liveSessions')
        })

        test('reports no snapshot when the key expired', async () => {
            mockRedisGet.mockResolvedValue(null)
            await expect(readLiveSessions()).resolves.toEqual({
                available: false,
                reason: 'no_snapshot',
            })
        })

        test('reports unreadable on bad JSON, a bad shape or a Redis error', async () => {
            mockRedisGet.mockResolvedValueOnce('{oops')
            mockRedisGet.mockResolvedValueOnce('{"sessions":3}')
            mockRedisGet.mockRejectedValueOnce(new Error('down'))
            for (let i = 0; i < 3; i++) {
                await expect(readLiveSessions()).resolves.toEqual({
                    available: false,
                    reason: 'unreadable',
                })
            }
        })
    })

    describe('createErrorSource', () => {
        const full = {
            SENTRY_API_TOKEN: 'test-value',
            SENTRY_ORG: 'org',
            SENTRY_PROJECT: 'proj',
        }

        test('picks Sentry when the token, org and project are set', () => {
            expect(createErrorSource(full).name).toBe('sentry')
        })

        test('falls back to none without a token, org or project, or when told so', async () => {
            expect(createErrorSource({}).name).toBe('none')
            expect(createErrorSource({ ...full, SENTRY_ORG: '' }).name).toBe(
                'none',
            )
            const none = createErrorSource({
                ...full,
                OPS_ERROR_SOURCE: 'none',
            })
            expect(none.name).toBe('none')
            await expect(none.recentIssues()).resolves.toEqual({
                source: 'none',
                available: false,
                reason: 'not_configured',
            })
        })
    })

    describe('SentryErrorSource', () => {
        const config = {
            apiUrl: 'https://us.sentry.io',
            token: 'test-value',
            org: 'my-org',
            project: 'lucky',
        }

        test('asks for the unresolved issues of the last 24 h and maps them', async () => {
            const fetchImpl = fakeFetch(200, [
                {
                    id: '42',
                    shortId: 'LUCKY-7W',
                    title: 'YouTubeError: age gate',
                    culprit: 'search',
                    level: 'error',
                    count: '17',
                    userCount: 3,
                    firstSeen: '2026-12-03T10:00:00Z',
                    lastSeen: '2026-12-04T17:00:00Z',
                    permalink: 'https://sentry.io/issues/42/',
                },
            ])
            const reading = await new SentryErrorSource({
                ...config,
                fetchImpl,
            }).recentIssues()

            expect(reading).toEqual({
                source: 'sentry',
                available: true,
                issues: [
                    expect.objectContaining({
                        shortId: 'LUCKY-7W',
                        count: 17,
                        userCount: 3,
                    }),
                ],
            })
            const [url, init] = fetchImpl.mock.calls[0] as [URL, RequestInit]
            expect(url.origin).toBe('https://us.sentry.io')
            expect(url.pathname).toBe('/api/0/projects/my-org/lucky/issues/')
            expect(url.searchParams.get('query')).toBe(
                'is:unresolved lastSeen:-24h',
            )
            expect(init.headers).toEqual({
                Authorization: ['Bearer', config.token].join(' '),
            })
        })

        test('reports a failed request instead of throwing', async () => {
            const statusFail = new SentryErrorSource({
                ...config,
                fetchImpl: fakeFetch(401, { detail: 'no' }),
            })
            const thrown = new SentryErrorSource({
                ...config,
                fetchImpl: jest.fn(async () => {
                    throw new Error('offline')
                }) as unknown as typeof fetch,
            })
            for (const source of [statusFail, thrown]) {
                await expect(source.recentIssues()).resolves.toEqual({
                    source: 'sentry',
                    available: false,
                    reason: 'request_failed',
                })
            }
        })
    })

    describe('readRecentErrors', () => {
        test('reuses a reading for a minute', async () => {
            const recentIssues = jest.fn(async () => ({
                source: 'fake',
                available: true as const,
                issues: [],
            }))
            const source: ErrorSource = { name: 'fake', recentIssues }
            await readRecentErrors(source, 1_000)
            await readRecentErrors(source, 50_000)
            expect(recentIssues).toHaveBeenCalledTimes(1)
            await readRecentErrors(source, 70_000)
            expect(recentIssues).toHaveBeenCalledTimes(2)
        })
    })
})
