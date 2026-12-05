import { afterEach, describe, test, expect, jest } from '@jest/globals'
import express from 'express'
import request from 'supertest'
import { errorHandler } from '../../../src/middleware/errorHandler'
import { setupMiddleware } from '../../../src/middleware'

describe('Middleware setup', () => {
    test('should enable trust proxy in production', () => {
        const originalNodeEnv = process.env.NODE_ENV
        process.env.NODE_ENV = 'production'
        const app = express()

        setupMiddleware(app)

        expect(app.get('trust proxy')).toBe(1)
        process.env.NODE_ENV = originalNodeEnv
    })

    test('should not force trust proxy outside production', () => {
        const originalNodeEnv = process.env.NODE_ENV
        process.env.NODE_ENV = 'test'
        const app = express()

        setupMiddleware(app)

        expect(app.get('trust proxy')).not.toBe(1)
        process.env.NODE_ENV = originalNodeEnv
    })

    test('should answer 403 (not 500) for a rejected CORS origin', async () => {
        const app = express()
        setupMiddleware(app)
        app.get('/ping', (_req, res) => {
            res.json({ ok: true })
        })
        app.use(errorHandler)

        const res = await request(app)
            .get('/ping')
            .set('Origin', 'https://evil.example')

        expect(res.status).toBe(403)
        expect(res.body.error).toBe('Not allowed by CORS')
        expect(res.headers['access-control-allow-origin']).toBeUndefined()
    })

    test('rejects a cross-site form POST before it reaches a route', async () => {
        const app = express()
        setupMiddleware(app)
        const handler = jest.fn(
            (_req: express.Request, res: express.Response) => {
                res.json({ ok: true })
            },
        )
        app.post('/settings', handler)
        app.use(errorHandler)

        const res = await request(app)
            .post('/settings')
            .set('Origin', 'https://evil.example')
            .type('form')
            .send('prefix=pwned')

        expect(res.status).toBe(403)
        expect(handler).not.toHaveBeenCalled()
    })

    test('does not parse form-encoded bodies (the API only takes JSON)', async () => {
        const app = express()
        setupMiddleware(app)
        app.post('/echo', (req, res) => {
            res.json({ body: req.body ?? null })
        })
        app.use(errorHandler)

        const res = await request(app)
            .post('/echo')
            .type('form')
            .send('prefix=pwned')

        expect(res.status).toBe(200)
        expect(res.body.body?.prefix).toBeUndefined()
    })

    test('should answer 403 for a rejected CORS preflight', async () => {
        const app = express()
        setupMiddleware(app)
        app.use(errorHandler)

        const res = await request(app)
            .options('/ping')
            .set('Origin', 'https://evil.example')
            .set('Access-Control-Request-Method', 'GET')

        expect(res.status).toBe(403)
        expect(res.headers['access-control-allow-origin']).toBeUndefined()
    })

    describe('credentialed CORS origins', () => {
        const originalNodeEnv = process.env.NODE_ENV
        const originalFrontend = process.env.WEBAPP_FRONTEND_URL

        afterEach(() => {
            process.env.NODE_ENV = originalNodeEnv
            if (originalFrontend === undefined) {
                delete process.env.WEBAPP_FRONTEND_URL
            } else {
                process.env.WEBAPP_FRONTEND_URL = originalFrontend
            }
        })

        function prodApp() {
            process.env.NODE_ENV = 'production'
            delete process.env.WEBAPP_FRONTEND_URL
            const app = express()
            setupMiddleware(app)
            app.get('/ping', (_req, res) => {
                res.json({ ok: true })
            })
            app.use(errorHandler)
            return app
        }

        test.each([
            'https://lucky.lucassantana.tech',
            'https://lucky-api.lucassantana.tech',
        ])('allows the dashboard origin %s', async (origin) => {
            const res = await request(prodApp())
                .get('/ping')
                .set('Origin', origin)
            expect(res.status).toBe(200)
            expect(res.headers['access-control-allow-origin']).toBe(origin)
            expect(res.headers['access-control-allow-credentials']).toBe('true')
        })

        test.each([
            'https://other-app.lucassantana.tech',
            'http://lucky.lucassantana.tech',
            'https://app.luk-homeserver.com.br',
            'https://lucassantana.tech.evil.example',
            'https://lucky.lucassantana.tech:8443',
            'http://localhost:5173',
        ])('refuses the sibling or downgraded origin %s', async (origin) => {
            const res = await request(prodApp())
                .get('/ping')
                .set('Origin', origin)
            expect(res.status).toBe(403)
            expect(res.headers['access-control-allow-origin']).toBeUndefined()
        })

        test('still allows an origin listed in WEBAPP_FRONTEND_URL', async () => {
            process.env.NODE_ENV = 'production'
            process.env.WEBAPP_FRONTEND_URL =
                'https://lucky.lucassantana.tech,https://lucky-staging.lucassantana.tech'
            const app = express()
            setupMiddleware(app)
            app.get('/ping', (_req, res) => {
                res.json({ ok: true })
            })
            const res = await request(app)
                .get('/ping')
                .set('Origin', 'https://lucky-staging.lucassantana.tech')
            expect(res.status).toBe(200)
        })
    })
})
