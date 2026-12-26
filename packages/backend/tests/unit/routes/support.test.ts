import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    jest,
} from '@jest/globals'
import express from 'express'
import multer from 'multer'
import request from 'supertest'

// --- Service mock ------------------------------------------------------------
const createMock =
    jest.fn<(input: unknown) => Promise<{ id: string; deduped?: boolean }>>()
const getMock = jest.fn<(id: string) => Promise<unknown>>()
const updateMock = jest.fn<(...args: unknown[]) => Promise<boolean>>()
const listMock = jest.fn<(filter: unknown) => Promise<unknown[]>>()

jest.mock('@lucky/shared/services', () => ({
    SupportReportService: jest.fn().mockImplementation(() => ({
        updateStatus: (...a: unknown[]) => updateMock(...a),
        create: (...a: unknown[]) => createMock(...(a as [unknown])),
        get: (...a: unknown[]) => getMock(...(a as [string])),
        list: (...a: unknown[]) => listMock(...(a as [unknown])),
    })),
}))

// --- Image validation mock (control 413/415 deterministically) ---------------
const validateImageMock = jest.fn<
    (i: { size?: number; mimetype?: string }) => {
        valid: boolean
        error?: string
    }
>()

jest.mock('@lucky/shared/utils/support', () => ({
    validateSupportImage: (...a: unknown[]) =>
        validateImageMock(...(a as [{ size?: number; mimetype?: string }])),
}))

jest.mock('@lucky/shared/config/config', () => ({
    getSupportUrl: () => undefined,
}))

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    debugLog: jest.fn(),
}))

// Rate limiter and admin gate: pass-through; auth injects a test user.
// supportLimiter counts hits so the route-specific limiter is provably wired.
const supportLimiterHits = { count: 0 }
jest.mock('../../../src/middleware/rateLimit', () => ({
    writeLimiter: (_req: unknown, _res: unknown, next: () => void) => next(),
    supportLimiter: (_req: unknown, _res: unknown, next: () => void) => {
        supportLimiterHits.count += 1
        next()
    },
}))

jest.mock('../../../src/middleware/auth', () => ({
    requireAuth: (
        req: { header: (n: string) => string | undefined; user?: unknown },
        res: { status: (n: number) => { json: (b: unknown) => void } },
        next: () => void,
    ) => {
        const testUser = req.header('x-test-user')
        if (!testUser) {
            return res.status(401).json({ error: 'not authenticated' })
        }
        req.user = { id: testUser }
        next()
    },
}))

jest.mock('../../../src/middleware/requireAdmin', () => ({
    requireAdmin: (
        req: { user?: { id: string } },
        res: express.Response,
        next: () => void,
    ) => (req.user?.id === 'developer' ? next() : res.sendStatus(403)),
    // Role-aware stand-in: only the ADMIN test user holds an admin role.
    requireAdminViewer: (
        req: { user?: { id: string } },
        res: { status: (n: number) => { json: (b: unknown) => void } },
        next: () => void,
    ) => {
        if (req.user?.id !== 'admin-1') {
            return res.status(403).json({ error: 'Admin access required' })
        }
        next()
    },
}))

import { setupSupportRoutes } from '../../../src/routes/support'
import { errorHandler } from '../../../src/middleware/errorHandler'

function buildApp(): express.Express {
    const app = express()
    app.use(express.json())
    setupSupportRoutes(app)
    app.use(errorHandler)
    return app
}

const app = buildApp()
const ADMIN = ['x-test-user', 'admin-1'] as const

const PNG_BYTES = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
])
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const WEBP_BYTES = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBPVP8 '),
])

beforeEach(() => {
    jest.clearAllMocks()
    delete process.env.SUPPORT_STAFF_CHANNEL_ID
    delete process.env.DISCORD_TOKEN
    createMock.mockResolvedValue({ id: 'rep_123' })
    validateImageMock.mockReturnValue({ valid: true })
})

afterEach(() => {
    jest.restoreAllMocks()
})

describe('POST /api/support', () => {
    it('creates a report from context only and returns 201 + id', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'it broke when I clicked play')

        expect(res.status).toBe(201)
        expect(res.body).toEqual({ id: 'rep_123' })
        expect(createMock).toHaveBeenCalledWith(
            expect.objectContaining({
                context: 'it broke when I clicked play',
                surface: 'web',
                image: null,
            }),
        )
        // rate-limit key is a hash, never the raw ip
        const arg = createMock.mock.calls[0][0] as { rateLimitKey?: string }
        expect(arg.rateLimitKey).toMatch(/^[a-f0-9]{32}$/)
    })

    it('rejects a missing/empty context with 400', async () => {
        const res = await request(app).post('/api/support').field('context', '')
        expect(res.status).toBe(400)
        expect(createMock).not.toHaveBeenCalled()
    })

    it('persists optional cid/guildId/category', async () => {
        await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .field('cid', 'AB12cd34')
            .field('guildId', '123456789012345678')
            .field('category', 'playback-error')

        expect(createMock).toHaveBeenCalledWith(
            expect.objectContaining({
                correlationId: 'AB12cd34',
                guildId: '123456789012345678',
                errorCategory: 'playback-error',
            }),
        )
    })

    it('rejects a non-snowflake guildId with 400', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .field('guildId', 'not-a-snowflake')
        expect(res.status).toBe(400)
        expect(createMock).not.toHaveBeenCalled()
    })

    it('accepts a valid image and forwards its bytes + mime', async () => {
        validateImageMock.mockReturnValue({ valid: true })
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .attach('image', PNG_BYTES, {
                filename: 'shot.png',
                contentType: 'image/png',
            })

        expect(res.status).toBe(201)
        const arg = createMock.mock.calls[0][0] as {
            image?: unknown
            imageMimeType?: string
        }
        expect(Buffer.isBuffer(arg.image)).toBe(true)
        expect(arg.imageMimeType).toBe('image/png')
    })

    it('maps an oversized image to 413', async () => {
        validateImageMock.mockReturnValue({
            valid: false,
            error: 'Image exceeds 5 MB limit',
        })
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .attach('image', Buffer.from([1, 2, 3]), {
                filename: 'big.png',
                contentType: 'image/png',
            })
        expect(res.status).toBe(413)
        expect(createMock).not.toHaveBeenCalled()
    })

    it('maps an unsupported image type to 415', async () => {
        validateImageMock.mockReturnValue({
            valid: false,
            error: 'Unsupported image type: image/gif',
        })
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .attach('image', Buffer.from([1, 2, 3]), {
                filename: 'a.gif',
                contentType: 'image/gif',
            })
        expect(res.status).toBe(415)
    })

    it('maps multer LIMIT_FILE_SIZE (>5MB) to 413', async () => {
        const big = Buffer.alloc(5 * 1024 * 1024 + 1024, 1)
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .attach('image', big, {
                filename: 'huge.png',
                contentType: 'image/png',
            })
        expect(res.status).toBe(413)
        expect(createMock).not.toHaveBeenCalled()
    })

    it('runs the route-specific support limiter', async () => {
        supportLimiterHits.count = 0
        await request(app).post('/api/support').field('context', 'ctx')
        expect(supportLimiterHits.count).toBe(1)
    })

    it('rejects an oversized context with 400', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'a'.repeat(4001))
        expect(res.status).toBe(400)
        expect(createMock).not.toHaveBeenCalled()
    })

    it('accepts a context at the 4000 char limit', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'a'.repeat(4000))
        expect(res.status).toBe(201)
    })

    it('accepts a 4000-character multipart context with browser line breaks', async () => {
        const context = 'a\n'.repeat(1999) + '\tb'
        const form = new FormData()
        form.set('context', context)
        const multipart = new Response(form)
        const contentType = multipart.headers.get('content-type') ?? ''
        const wireBody = await multipart.text()
        expect(wireBody).toContain(context.replace(/\n/g, '\r\n'))

        const res = await request(app)
            .post('/api/support')
            .set('Content-Type', contentType)
            .send(wireBody)

        expect(res.status).toBe(201)
        expect(createMock).toHaveBeenCalledWith(
            expect.objectContaining({ context }),
        )
    })

    it('rejects a multipart context over 4000 characters after normalizing CRLF', async () => {
        const wireContext = 'a\r\n'.repeat(2000) + 'b'
        const res = await request(app)
            .post('/api/support')
            .field('context', wireContext)

        expect(res.status).toBe(400)
        expect(createMock).not.toHaveBeenCalled()
    })

    it.each([
        ['NUL', 'before\u0000after', 'beforeafter'],
        ['ESC alone', 'before\u001bafter', 'beforeafter'],
        [
            'ANSI colour sequences',
            '\u001b[31mred\u001b[0m and \u001b[?25lhidden',
            'red and hidden',
        ],
        ['CRLF', 'before\r\nafter', 'before\nafter'],
        ['lone CR', 'before\rafter', 'before\nafter'],
        ['form feed', 'before\fafter', 'before\nafter'],
        ['vertical tab', 'before\u000bafter', 'before\nafter'],
        ['DEL', 'before\u007fafter', 'beforeafter'],
        ['C1', 'before\u009bafter\u0080\u009f', 'beforeafter'],
        [
            'preserved printable text',
            'a\tb\nação é 👩\u200d💻 [31m\u00a0',
            'a\tb\nação é 👩\u200d💻 [31m\u00a0',
        ],
    ])(
        'cleans control characters from the context: %s',
        async (_name, context, cleaned) => {
            const res = await request(app)
                .post('/api/support')
                .field('context', context)

            expect(res.status).toBe(201)
            expect(createMock).toHaveBeenCalledWith(
                expect.objectContaining({ context: cleaned }),
            )
        },
    )

    it('rejects a context made only of control characters with 400', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', '\u0000\u001b[31m\u001b\u007f\u009b')

        expect(res.status).toBe(400)
        expect(res.body.error).toBe('context is required (max 4000 characters)')
        expect(createMock).not.toHaveBeenCalled()
    })

    it('measures the 4000 char limit after cleaning', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', `\u001b[31m${'a'.repeat(4000)}\u001b[0m\u0000`)

        expect(res.status).toBe(201)
        expect(createMock).toHaveBeenCalledWith(
            expect.objectContaining({ context: 'a'.repeat(4000) }),
        )
    })

    it.each([
        ['cid', 'x'.repeat(65)],
        ['cid', 'bad id!'],
        ['category', 'c'.repeat(65)],
    ])('rejects an out-of-bounds %s with 400', async (field, value) => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .field(field, value)
        expect(res.status).toBe(400)
        expect(createMock).not.toHaveBeenCalled()
    })

    it('accepts cid and category at the 64 char limit', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .field('cid', 'x'.repeat(64))
            .field('category', 'c'.repeat(64))
        expect(res.status).toBe(201)
    })

    it('names the invalid field in the 400 message', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .field('cid', 'bad id!')
        expect(res.status).toBe(400)
        expect(JSON.stringify(res.body)).toContain('Invalid cid')
    })

    it.each([
        ['image/jpeg', JPEG_BYTES, 'a.jpg'],
        ['image/webp', WEBP_BYTES, 'a.webp'],
    ])('accepts %s whose bytes match', async (mime, bytes, filename) => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .attach('image', bytes, { filename, contentType: mime })
        expect(res.status).toBe(201)
    })

    it.each([
        ['image/png', Buffer.from('<svg onload=alert(1)>'), 'x.png'],
        ['image/png', JPEG_BYTES, 'x.png'],
        ['image/jpeg', PNG_BYTES, 'x.jpg'],
        ['image/webp', Buffer.from('RIFF\0\0\0\0WAVEfmt '), 'x.webp'],
        ['image/png', Buffer.from([0x89, 0x50]), 'tiny.png'],
    ])(
        'rejects a %s upload whose bytes do not match with 400',
        async (mime, bytes, filename) => {
            const res = await request(app)
                .post('/api/support')
                .field('context', 'ctx')
                .attach('image', bytes, { filename, contentType: mime })
            expect(res.status).toBe(400)
            expect(createMock).not.toHaveBeenCalled()
        },
    )

    it('still returns 201 when staff notification is unconfigured', async () => {
        // env unset in beforeEach → notifyStaffChannel no-ops, request succeeds
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
        expect(res.status).toBe(201)
    })
})

describe('POST /api/support multipart limits', () => {
    const submit = () =>
        request(app).post('/api/support').field('context', 'ctx')

    it('accepts every form field with the longest multi-byte context and an image', async () => {
        const context = '\u20ac'.repeat(4000) // 3 bytes each in UTF-8
        const res = await request(app)
            .post('/api/support')
            .field('context', context)
            .field('cid', 'c'.repeat(64))
            .field('guildId', '123456789012345678')
            .field('category', '\u20ac'.repeat(64))
            .field('sid', 's'.repeat(64))
            .attach('image', PNG_BYTES, {
                filename: 'shot.png',
                contentType: 'image/png',
            })

        expect(res.status).toBe(201)
        expect(createMock).toHaveBeenCalledWith(
            expect.objectContaining({ context }),
        )
    })

    it('accepts 8 fields plus one file', async () => {
        const req = submit()
        for (let i = 0; i < 7; i++) req.field(`extra${i}`, 'x')
        const res = await req.attach('image', PNG_BYTES, {
            filename: 'shot.png',
            contentType: 'image/png',
        })

        expect(res.status).toBe(201)
    })

    it('rejects more than 8 fields with 400', async () => {
        const req = submit()
        for (let i = 0; i < 8; i++) req.field(`extra${i}`, 'x')
        const res = await req

        expect(res.status).toBe(400)
        expect(res.body.error).toBe('Upload error: Too many fields')
        expect(createMock).not.toHaveBeenCalled()
    })

    it('rejects a field value over 16 KB with 400', async () => {
        const res = await submit().field('extra', 'x'.repeat(16 * 1024 + 1))

        expect(res.status).toBe(400)
        expect(res.body.error).toBe('Upload error: Field value too long')
        expect(createMock).not.toHaveBeenCalled()
    })
})

describe('POST /api/support unreadable multipart bodies', () => {
    const CONTEXT_PART =
        '--b\r\nContent-Disposition: form-data; name="context"\r\n\r\nctx\r\n'
    const FILE_HEAD =
        '--b\r\nContent-Disposition: form-data; name="image"; filename="a.png"\r\n' +
        'Content-Type: image/png\r\n\r\n'

    const send = (body: string, type = 'multipart/form-data; boundary=b') =>
        request(app).post('/api/support').set('Content-Type', type).send(body)

    it('counts parts without a disposition against the part limit', async () => {
        const res = await send(
            CONTEXT_PART +
                '--b\r\nX-Part: 1\r\n\r\nx\r\n'.repeat(9) +
                '--b--\r\n',
        )

        expect(res.status).toBe(400)
        expect(res.body.error).toBe('Upload error: Too many parts')
        expect(createMock).not.toHaveBeenCalled()
    })

    it.each([
        ['a form cut off after a field', CONTEXT_PART, undefined],
        ['a form cut off inside a file', `${FILE_HEAD}abc`, undefined],
        ['a malformed part header', '--b\r\nbad header\r\n\r\nx', undefined],
        [
            'an oversized part header',
            `--b\r\nX-Long: ${'a'.repeat(17 * 1024)}\r\n\r\nx\r\n--b--\r\n`,
            undefined,
        ],
        ['a missing boundary', CONTEXT_PART, 'multipart/form-data'],
    ])('answers 400 for %s', async (_name, body, type) => {
        const res = await send(body, type)

        expect(res.status).toBe(400)
        expect(res.body.error).toBe('Invalid upload')
        expect(createMock).not.toHaveBeenCalled()
    })

    it('still answers 500 when storing the upload fails', async () => {
        const storage = Object.getPrototypeOf(multer.memoryStorage())
        jest.spyOn(storage, '_handleFile').mockImplementation(((
            _req: unknown,
            file: { stream: NodeJS.ReadableStream },
            done: (err: Error) => void,
        ) => {
            file.stream.resume()
            done(new Error('storage unavailable'))
        }) as never)

        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .attach('image', PNG_BYTES, {
                filename: 'shot.png',
                contentType: 'image/png',
            })

        expect(res.status).toBe(500)
        expect(createMock).not.toHaveBeenCalled()
    })
})

describe('POST /api/support — staff notification', () => {
    const fetchMock = jest.fn<typeof fetch>()
    const realFetch = global.fetch

    beforeEach(() => {
        process.env.SUPPORT_STAFF_CHANNEL_ID = '999888777666555444'
        process.env.DISCORD_TOKEN = 'bot-token'
        global.fetch = fetchMock as unknown as typeof fetch
        fetchMock.mockResolvedValue({
            ok: true,
            text: async () => '',
        } as Response)
    })

    afterEach(() => {
        global.fetch = realFetch
    })

    it('pings the staff channel and suppresses mentions in the body', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'hello @everyone please help')

        expect(res.status).toBe(201)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(url).toContain('/channels/999888777666555444/messages')
        const body = JSON.parse(init.body as string)
        expect(body.allowed_mentions).toEqual({ parse: [] })
    })

    it('still returns 201 when the staff ping responds non-ok', async () => {
        fetchMock.mockResolvedValue({
            ok: false,
            status: 403,
            text: async () => 'forbidden',
        } as Response)
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
        expect(res.status).toBe(201)
    })

    it('still returns 201 when the staff ping throws', async () => {
        fetchMock.mockRejectedValue(new Error('network down'))
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
        expect(res.status).toBe(201)
    })

    it('forwards sid as the submissionKey (#1319)', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .field('sid', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')

        expect(res.status).toBe(201)
        expect(createMock).toHaveBeenCalledWith(
            expect.objectContaining({
                submissionKey: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
            }),
        )
    })

    it('returns 200 without a second staff ping on a replayed sid (#1319)', async () => {
        createMock.mockResolvedValue({ id: 'rep_123', deduped: true })

        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .field('sid', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')

        expect(res.status).toBe(200)
        expect(res.body).toEqual({ id: 'rep_123' })
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects a malformed sid with 400', async () => {
        const res = await request(app)
            .post('/api/support')
            .field('context', 'ctx')
            .field('sid', 'no spaces!')

        expect(res.status).toBe(400)
        expect(createMock).not.toHaveBeenCalled()
    })
})

describe('GET /api/admin/support', () => {
    it('requires auth', async () => {
        const res = await request(app).get('/api/admin/support')
        expect(res.status).toBe(401)
    })

    it('403s a signed-in user without an admin role', async () => {
        const res = await request(app)
            .get('/api/admin/support')
            .set('x-test-user', 'someone-else')
        expect(res.status).toBe(403)
        expect(listMock).not.toHaveBeenCalled()
    })

    it('lists reports with filters', async () => {
        listMock.mockResolvedValue([{ id: 'rep_1', surface: 'web' }])
        const res = await request(app)
            .get('/api/admin/support?status=new&take=10')
            .set(...ADMIN)

        expect(res.status).toBe(200)
        expect(res.body).toEqual([{ id: 'rep_1', surface: 'web' }])
        expect(listMock).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'new', take: 10 }),
        )
    })
})

describe('GET /api/admin/support/:id', () => {
    it('returns metadata + hasImage and omits raw bytes', async () => {
        getMock.mockResolvedValue({
            id: 'rep_1',
            context: 'ctx',
            image: Buffer.from([1, 2, 3]),
            imageMimeType: 'image/png',
        })
        const res = await request(app)
            .get('/api/admin/support/rep_1')
            .set(...ADMIN)

        expect(res.status).toBe(200)
        expect(res.body.hasImage).toBe(true)
        expect(res.body.image).toBeUndefined()
    })

    it('returns 404 when the report is missing', async () => {
        getMock.mockResolvedValue(null)
        const res = await request(app)
            .get('/api/admin/support/nope')
            .set(...ADMIN)
        expect(res.status).toBe(404)
    })
})

describe('GET /api/admin/support/:id/image', () => {
    it('streams the image bytes with content-type + nosniff', async () => {
        getMock.mockResolvedValue({
            id: 'rep_1',
            image: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
            imageMimeType: 'image/png',
        })
        const res = await request(app)
            .get('/api/admin/support/rep_1/image')
            .set(...ADMIN)

        expect(res.status).toBe(200)
        expect(res.headers['content-type']).toContain('image/png')
        expect(res.headers['x-content-type-options']).toBe('nosniff')
    })

    it('returns 404 when there is no image', async () => {
        getMock.mockResolvedValue({ id: 'rep_1', image: null })
        const res = await request(app)
            .get('/api/admin/support/rep_1/image')
            .set(...ADMIN)
        expect(res.status).toBe(404)
    })
})

describe('PATCH /api/admin/support/:id/status', () => {
    const change = (status = 'read', expectedStatus = 'new') =>
        request(app)
            .patch('/api/admin/support/rep_1/status')
            .send({ status, expectedStatus, expectedRevision: 7 })
    it('rejects anonymous users and read-only viewers', async () => {
        expect((await change()).status).toBe(401)
        expect((await change().set(...ADMIN)).status).toBe(403)
        expect(updateMock).not.toHaveBeenCalled()
    })
    it('requires a revision even if the status matches', async () => {
        expect(
            (
                await request(app)
                    .patch('/api/admin/support/rep_1/status')
                    .set('x-test-user', 'developer')
                    .send({ expectedStatus: 'new', status: 'read' })
            ).status,
        ).toBe(400)
        expect(updateMock).not.toHaveBeenCalled()
    })
    it('rejects invalid targets and stale writes', async () => {
        expect(
            (await change('invalid').set('x-test-user', 'developer')).status,
        ).toBe(400)
        expect(updateMock).not.toHaveBeenCalled()
        updateMock.mockResolvedValueOnce(false)
        expect((await change().set('x-test-user', 'developer')).status).toBe(
            409,
        )
    })
    it.each([
        ['new', 'read'],
        ['read', 'triaged'],
        ['triaged', 'backlog'],
        ['backlog', 'resolved'],
        ['resolved', 'new'],
        ['dismissed', 'new'],
        ['promoted', 'new'],
    ])('allows developers to move %s to %s', async (from, to) => {
        updateMock.mockResolvedValueOnce(true)
        expect(
            (await change(to, from).set('x-test-user', 'developer')).status,
        ).toBe(204)
        expect(updateMock).toHaveBeenCalledWith('rep_1', from, to, 7)
    })
})
