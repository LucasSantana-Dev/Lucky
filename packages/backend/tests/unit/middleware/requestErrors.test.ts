import { describe, test, expect, jest } from '@jest/globals'
import express, {
    type NextFunction,
    type Request,
    type Response,
} from 'express'
import request from 'supertest'
import { captureException, errorLog, warnLog } from '@lucky/shared/utils'
import { setupMiddleware } from '../../../src/middleware'
import { errorHandler } from '../../../src/middleware/errorHandler'
import { apiLimiter } from '../../../src/middleware/rateLimit'
import { setupSecurityRoutes } from '../../../src/routes/security'

jest.unmock('../../../src/middleware/rateLimit')

// The limiter keeps its counts for the whole file, so each test uses its own IP.
function createApp(failure?: Error) {
    const app = express()
    setupMiddleware(app)
    app.set('trust proxy', 1)
    app.use('/api/', apiLimiter)
    app.post('/api/items', (req: Request, res: Response) => {
        res.json({ received: req.body })
    })
    app.get('/api/items/:id', (req: Request, res: Response) => {
        res.json({ id: req.params.id })
    })
    app.get('/upstream', (_req: Request, _res: Response, next: NextFunction) =>
        next(failure),
    )
    app.use(errorHandler)
    return app
}

function postJson(app: express.Express, ip: string, body: string | Buffer) {
    return request(app)
        .post('/api/items')
        .set('X-Forwarded-For', ip)
        .set('Content-Type', 'application/json')
        .send(body as string)
}

function expectNotReported() {
    expect(errorLog).not.toHaveBeenCalled()
    expect(captureException).not.toHaveBeenCalled()
}

describe('client request errors', () => {
    test('answers 400 with a generic message for malformed JSON', async () => {
        const res = await postJson(createApp(), '10.0.0.1', '{"token": oops')

        expect(res.status).toBe(400)
        expect(res.body).toEqual({ error: 'Bad request' })
        expectNotReported()
    })

    test('answers 413 for a body above the size limit', async () => {
        const body = JSON.stringify({ value: 'a'.repeat(101 * 1024) })

        const res = await postJson(createApp(), '10.0.0.2', body)

        expect(res.status).toBe(413)
        expect(res.body).toEqual({ error: 'Request body too large' })
        expectNotReported()
    })

    test('answers 415 for an unsupported charset', async () => {
        const res = await postJson(createApp(), '10.0.0.3', '{}').set(
            'Content-Type',
            'application/json; charset=latin1',
        )

        expect(res.status).toBe(415)
        expect(res.body).toEqual({ error: 'Unsupported media type' })
        expectNotReported()
    })

    test('answers 415 for an unsupported content encoding', async () => {
        const res = await postJson(createApp(), '10.0.0.4', '{}').set(
            'Content-Encoding',
            'compress',
        )

        expect(res.status).toBe(415)
        expect(res.body).toEqual({ error: 'Unsupported media type' })
        expectNotReported()
    })

    test('answers 400 for a body that does not decompress', async () => {
        const res = await postJson(createApp(), '10.0.0.5', 'not gzip').set(
            'Content-Encoding',
            'gzip',
        )

        expect(res.status).toBe(400)
        expect(res.body).toEqual({ error: 'Bad request' })
        expectNotReported()
    })

    test('answers 400 for invalid percent-encoding in a route param', async () => {
        const res = await request(createApp())
            .get('/api/items/%E0%A4%A')
            .set('X-Forwarded-For', '10.0.0.6')

        expect(res.status).toBe(400)
        expect(res.body).toEqual({ error: 'Bad request' })
        expectNotReported()
    })

    test.each([
        [
            'an AxiosError with upstream status 404',
            Object.assign(new Error('upstream'), {
                name: 'AxiosError',
                status: 404,
            }),
        ],
        [
            'a DiscordAPIError with upstream status 403',
            Object.assign(new Error('upstream'), {
                name: 'DiscordAPIError',
                status: 403,
            }),
        ],
        [
            'an exposed 502',
            Object.assign(new Error('bad gateway'), {
                expose: true,
                status: 502,
            }),
        ],
        ['a URIError without a status', new URIError('x')],
    ])('keeps %s as a reported 500', async (_label, failure) => {
        const res = await request(createApp(failure)).get('/upstream')

        expect(res.status).toBe(500)
        expect(res.body).toEqual({ error: 'Internal server error' })
        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Unhandled error on GET /upstream:',
            }),
        )
        expect(captureException).toHaveBeenCalledWith(
            failure,
            expect.objectContaining({ url: '/upstream' }),
        )
    })
})

describe('rate limit on client request errors', () => {
    test('answers 429 past the limit without affecting another IP', async () => {
        const app = createApp()
        const statuses = new Set<number>()
        for (let attempt = 0; attempt < 100; attempt++) {
            statuses.add((await postJson(app, '10.0.1.1', '{')).status)
        }

        const limited = await postJson(app, '10.0.1.1', '{')
        const other = await postJson(app, '10.0.1.2', '{')

        expect([...statuses]).toEqual([400])
        expect(limited.status).toBe(429)
        expect(limited.body).toEqual({
            error: 'Too many requests, please try again later',
        })
        expect(other.status).toBe(400)
    })

    test('does not count a rejected origin', async () => {
        const res = await request(createApp())
            .get('/upstream')
            .set('Origin', 'https://evil.example')

        expect(res.status).toBe(403)
        expect(res.headers).not.toHaveProperty('ratelimit')
    })

    test.each([
        ['a valid', '10.0.2.1', '{"a":1}', 200],
        ['a malformed', '10.0.2.2', '{', 400],
    ])('counts %s request once', async (_label, ip, body, status) => {
        const app = createApp()

        const first = await postJson(app, ip, body)
        const second = await postJson(app, ip, body)

        expect(first.status).toBe(status)
        expect(first.headers.ratelimit).toContain('remaining=99')
        expect(second.headers.ratelimit).toContain('remaining=98')
    })
})

describe('CSP report body cap', () => {
    const report = (padding: number) =>
        JSON.stringify({
            'csp-report': {
                'violated-directive': 'img-src',
                'blocked-uri': 'inline',
                padding: 'a'.repeat(padding),
            },
        })

    const post = (path: string, body: string) => {
        const app = express()
        setupMiddleware(app)
        setupSecurityRoutes(app)
        return request(app)
            .post(path)
            .set('Content-Type', 'application/json')
            .send(body)
    }

    test.each(['/api/security/csp-report', '/API/Security/CSP-Report/'])(
        'records nothing for JSON over 16 KB on %s',
        async (path) => {
            jest.mocked(warnLog).mockClear()

            await post(path, report(17 * 1024)).expect(204)

            expect(warnLog).not.toHaveBeenCalled()
        },
    )

    test('records a small JSON report', async () => {
        jest.mocked(warnLog).mockClear()

        await post('/api/security/csp-report', report(1)).expect(204)

        expect(warnLog).toHaveBeenCalledTimes(1)
    })

    test('keeps the larger limit on other routes', async () => {
        const res = await postJson(createApp(), '10.9.9.9', report(17 * 1024))

        expect(res.status).toBe(200)
    })
})
