import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'

jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
    infoLog: jest.fn(),
    errorLog: jest.fn(),
    debugLog: jest.fn(),
}))
jest.mock('@lucky/shared/utils/monitoring', () => ({
    captureMessageThrottled: jest.fn(),
}))

import { warnLog } from '@lucky/shared/utils'
import { captureMessageThrottled } from '@lucky/shared/utils/monitoring'
import { setupSecurityRoutes } from '../../../src/routes/security'

const warnLogMock = warnLog as jest.MockedFunction<typeof warnLog>
const captureMock = captureMessageThrottled as jest.MockedFunction<
    typeof captureMessageThrottled
>

describe('POST /api/security/csp-report (#1283)', () => {
    let app: express.Express

    beforeEach(() => {
        app = express()
        // The global express.json() runs in the real middleware stack; the
        // route carries its own parser for the CSP content types, so none here.
        setupSecurityRoutes(app)
        jest.clearAllMocks()
    })

    test('records a legacy report-uri violation and returns 204', async () => {
        const response = await request(app)
            .post('/api/security/csp-report')
            .set('Content-Type', 'application/csp-report')
            .send(
                JSON.stringify({
                    'csp-report': {
                        'document-uri': 'https://app.example/dashboard',
                        'violated-directive': 'script-src',
                        'blocked-uri': 'https://evil.example/x.js',
                        disposition: 'report',
                    },
                }),
            )

        expect(response.status).toBe(204)
        expect(warnLogMock).toHaveBeenCalledTimes(1)
        expect(warnLogMock).toHaveBeenCalledWith({
            message: 'csp-violation',
            data: expect.objectContaining({
                violatedDirective: 'script-src',
                blockedUri: 'https://evil.example/x.js',
                count: 1,
                reports: [
                    expect.objectContaining({
                        violatedDirective: 'script-src',
                        blockedUri: 'https://evil.example/x.js',
                    }),
                ],
            }),
        })
        expect(captureMock).toHaveBeenCalledTimes(1)
    })

    test('records a Reporting-API (report-to) violation and returns 204', async () => {
        const response = await request(app)
            .post('/api/security/csp-report')
            .set('Content-Type', 'application/reports+json')
            .send(
                JSON.stringify([
                    {
                        type: 'csp-violation',
                        body: {
                            documentURL: 'https://app.example/',
                            effectiveDirective: 'img-src',
                            blockedURL: 'https://app.example/p.png',
                        },
                    },
                ]),
            )

        expect(response.status).toBe(204)
        expect(warnLogMock).toHaveBeenCalledWith({
            message: 'csp-violation',
            data: expect.objectContaining({
                violatedDirective: 'img-src',
                blockedUri: 'https://app.example/p.png',
                count: 1,
                reports: [
                    expect.objectContaining({
                        violatedDirective: 'img-src',
                        blockedUri: 'https://app.example/p.png',
                    }),
                ],
            }),
        })
        expect(captureMock).toHaveBeenCalledTimes(1)
    })

    test('returns 204 (not 500) on malformed JSON without logging', async () => {
        const response = await request(app)
            .post('/api/security/csp-report')
            .set('Content-Type', 'application/csp-report')
            .send('{ this is not valid json')

        expect(response.status).toBe(204)
        expect(warnLogMock).not.toHaveBeenCalled()
        expect(captureMock).not.toHaveBeenCalled()
    })

    test('strips the query string from document-uri before recording', async () => {
        await request(app)
            .post('/api/security/csp-report')
            .set('Content-Type', 'application/csp-report')
            .send(
                JSON.stringify({
                    'csp-report': {
                        'document-uri':
                            'https://app.example/dashboard?token=secret123',
                        'violated-directive': 'script-src',
                        'blocked-uri': 'https://evil.example/x.js',
                    },
                }),
            )
            .expect(204)

        expect(warnLogMock).toHaveBeenCalledWith({
            message: 'csp-violation',
            data: expect.objectContaining({
                documentUri: 'https://app.example/dashboard',
                count: 1,
                reports: [
                    expect.objectContaining({
                        documentUri: 'https://app.example/dashboard',
                    }),
                ],
            }),
        })
    })

    test('writes one log record per request, with a count and the first reports', async () => {
        const { cspViolationsTotal } =
            await import('../../../src/utils/prometheus')
        const total = async () =>
            (await cspViolationsTotal.get()).values.reduce(
                (sum: number, { value }: { value: number }) => sum + value,
                0,
            )
        const before = await total()
        const reports = Array.from({ length: 50 }, (_, i) => ({
            type: 'csp-violation',
            body: {
                effectiveDirective: 'img-src',
                blockedURL: `https://other.example/${i}.png`,
            },
        }))

        await request(app)
            .post('/api/security/csp-report')
            .set('Content-Type', 'application/reports+json')
            .send(JSON.stringify(reports))
            .expect(204)

        expect(warnLogMock).toHaveBeenCalledTimes(1)
        expect(warnLogMock).toHaveBeenCalledWith({
            message: 'csp-violation',
            data: {
                violatedDirective: 'img-src',
                blockedUri: 'https://other.example/0.png',
                count: 20,
                reports: [0, 1, 2, 3, 4].map((i) =>
                    expect.objectContaining({
                        blockedUri: `https://other.example/${i}.png`,
                    }),
                ),
            },
        })
        expect(await total()).toBe(before + 20)
    })

    test('ignores an empty/garbage payload without logging and returns 204', async () => {
        const response = await request(app)
            .post('/api/security/csp-report')
            .set('Content-Type', 'application/csp-report')
            .send(JSON.stringify({ 'csp-report': { foo: 'bar' } }))

        expect(response.status).toBe(204)
        expect(warnLogMock).not.toHaveBeenCalled()
        expect(captureMock).not.toHaveBeenCalled()
    })

    describe('Sentry throttle key', () => {
        const post = (directive: string) =>
            request(app)
                .post('/api/security/csp-report')
                .set('Content-Type', 'application/csp-report')
                .send(
                    JSON.stringify({
                        'csp-report': {
                            'violated-directive': directive,
                            'blocked-uri': 'inline',
                        },
                    }),
                )
                .expect(204)

        test('uses the directive name and keeps the raw text in the extras', async () => {
            await post("script-src 'self' https://cdn.example")

            expect(captureMock).toHaveBeenCalledWith(
                'csp:script-src',
                'CSP violation: script-src blocked inline',
                'warning',
                expect.objectContaining({
                    violatedDirective: "script-src 'self' https://cdn.example",
                }),
            )
        })

        test('groups an unrecognised directive under other', async () => {
            await post('custom-directive-123')

            expect(captureMock).toHaveBeenCalledWith(
                'csp:other',
                'CSP violation: other blocked inline',
                'warning',
                expect.objectContaining({
                    violatedDirective: 'custom-directive-123',
                }),
            )
        })
    })

    describe('third-party noise (#3087)', () => {
        const post = (report: Record<string, string>) =>
            request(app)
                .post('/api/security/csp-report')
                .set('Content-Type', 'application/csp-report')
                .send(JSON.stringify({ 'csp-report': report }))

        test('a third-party font block (extension) is logged but not sent to Sentry', async () => {
            await post({
                'document-uri': 'https://lucky.example/',
                'violated-directive': 'font-src',
                'blocked-uri': 'https://fonts.gstatic.com/s/x.woff2',
            }).expect(204)

            expect(warnLogMock).toHaveBeenCalledTimes(1)
            expect(captureMock).not.toHaveBeenCalled()
        })

        test('a third-party image block is not sent to Sentry', async () => {
            await post({
                'document-uri': 'https://lucky.example/',
                'violated-directive': 'img-src',
                'blocked-uri': 'https://cdn.other.example/p.png',
            }).expect(204)

            expect(captureMock).not.toHaveBeenCalled()
        })

        test('same host on another scheme or a foreign blob is third-party', async () => {
            await post({
                'document-uri': 'https://lucky.example/',
                'violated-directive': 'img-src',
                'blocked-uri': 'http://lucky.example/p.png',
            }).expect(204)
            await post({
                'document-uri': 'https://lucky.example/',
                'violated-directive': 'img-src',
                'blocked-uri': 'blob:https://other.example/1234',
            }).expect(204)

            expect(captureMock).not.toHaveBeenCalled()
        })

        test('an own-origin violation still reports', async () => {
            await post({
                'document-uri': 'https://lucky.example/',
                'violated-directive': 'img-src',
                'blocked-uri': 'https://lucky.example/og-image.png',
            }).expect(204)

            expect(captureMock).toHaveBeenCalledTimes(1)
        })

        describe('own-origin favicon probe (LUCKY-9A)', () => {
            const apiDoc = 'https://api.example/api/health'

            test('an own-origin img-src block of /favicon.ico is logged and counted but not sent to Sentry', async () => {
                const { cspViolationsTotal } =
                    await import('../../../src/utils/prometheus')
                const count = async () =>
                    (await cspViolationsTotal.get()).values.find(
                        ({
                            labels,
                        }: {
                            labels: Partial<Record<string, string | number>>
                        }) =>
                            labels.directive === 'img-src' &&
                            labels.origin === 'own',
                    )?.value ?? 0
                const before = await count()

                await post({
                    'document-uri': apiDoc,
                    'violated-directive': 'img-src',
                    'blocked-uri': 'https://api.example/favicon.ico',
                    disposition: 'enforce',
                }).expect(204)

                expect(warnLogMock).toHaveBeenCalledTimes(1)
                expect(await count()).toBe(before + 1)
                expect(captureMock).not.toHaveBeenCalled()
            })

            test('an own-origin img-src block of another path still reports', async () => {
                await post({
                    'document-uri': apiDoc,
                    'violated-directive': 'img-src',
                    'blocked-uri': 'https://api.example/other.ico',
                }).expect(204)

                expect(captureMock).toHaveBeenCalledTimes(1)
            })

            test('an own-origin script-src block of /favicon.ico still reports', async () => {
                await post({
                    'document-uri': apiDoc,
                    'violated-directive': 'script-src',
                    'blocked-uri': 'https://api.example/favicon.ico',
                }).expect(204)

                expect(captureMock).toHaveBeenCalledTimes(1)
            })
        })

        test('an inline or eval violation still reports', async () => {
            await post({
                'document-uri': 'https://lucky.example/',
                'violated-directive': 'script-src',
                'blocked-uri': 'inline',
            }).expect(204)

            expect(captureMock).toHaveBeenCalledTimes(1)
        })

        test('a third-party script block still reports', async () => {
            await post({
                'document-uri': 'https://lucky.example/',
                'violated-directive': 'script-src',
                'blocked-uri': 'https://evil.example/x.js',
            }).expect(204)

            expect(captureMock).toHaveBeenCalledTimes(1)
        })

        test('counts violations by directive and origin', async () => {
            const { cspViolationsTotal } =
                await import('../../../src/utils/prometheus')
            const count = async () =>
                (await cspViolationsTotal.get()).values.find(
                    ({
                        labels,
                    }: {
                        labels: Partial<Record<string, string | number>>
                    }) =>
                        labels.directive === 'font-src' &&
                        labels.origin === 'third_party',
                )?.value ?? 0
            const before = await count()
            await post({
                'document-uri': 'https://lucky.example/',
                'violated-directive': 'font-src',
                'blocked-uri': 'https://fonts.gstatic.com/s/x.woff2',
            }).expect(204)

            expect(await count()).toBe(before + 1)
        })
    })
})
