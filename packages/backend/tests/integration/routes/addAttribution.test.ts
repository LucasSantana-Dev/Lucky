import {
    describe,
    test,
    expect,
    beforeEach,
    afterAll,
    jest,
} from '@jest/globals'
import { partial } from '../../fixtures/mock-types'
import request from 'supertest'
import express from 'express'
import { getPrismaClient } from '@lucky/shared/utils'
import { setupInviteRoute } from '../../../src/routes/invite'
import { setupAddRoute } from '../../../src/routes/add'
import { handleOAuthCallback } from '../../../src/routes/authCallback'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { discordOAuthService } from '../../../src/services/DiscordOAuthService'
import { BOT_INVITE_PERMISSIONS } from '@lucky/shared/constants'

jest.mock('../../../src/services/DiscordOAuthService', () => ({
    discordOAuthService: {
        exchangeCodeForToken: jest.fn(),
        getUserInfo: jest.fn(),
    },
}))

const GUILD_ID = '123456789012345678'
const CALLBACK_URI = 'https://lucky.test/api/auth/callback'

type Row = { guildDiscordId: string; source: string; createdAt: Date }

// In-memory stand-in for the guild_join_sources table (#2750).
function fakeTable() {
    const rows = new Map<string, Row>()
    const upsert = jest.fn(
        async (args: {
            where: { guildDiscordId: string }
            create: { guildDiscordId: string; source: string }
            update: object
        }) => {
            const existing = rows.get(args.where.guildDiscordId)
            if (existing) return existing
            const row = { ...args.create, createdAt: new Date() }
            rows.set(row.guildDiscordId, row)
            return row
        },
    )
    return { rows, upsert }
}

describe('landing source attribution (#2750)', () => {
    let app: express.Express
    let table: ReturnType<typeof fakeTable>

    const create = jest.fn(async (_args: unknown) => ({}))
    const claim = jest.fn(async (_args: unknown) => ({ count: 1 }))
    const exchange = jest.mocked(discordOAuthService.exchangeCodeForToken)

    const prevRedirect = process.env.WEBAPP_REDIRECT_URI
    afterAll(() => {
        if (prevRedirect === undefined) delete process.env.WEBAPP_REDIRECT_URI
        else process.env.WEBAPP_REDIRECT_URI = prevRedirect
    })

    beforeEach(() => {
        process.env.WEBAPP_REDIRECT_URI = CALLBACK_URI
        claim.mockClear()
        create.mockClear()
        table = fakeTable()
        exchange.mockReset()
        // Default: Discord accepts the code and reports the guild the bot joined.
        exchange.mockImplementation(async () => ({
            access_token: 'a',
            token_type: 'Bearer',
            expires_in: 1,
            refresh_token: 'r',
            scope: 'bot',
            guild: { id: GUILD_ID },
        }))
        jest.mocked(getPrismaClient).mockReturnValue(
            partial({
                guildJoinSource: { upsert: table.upsert },
                inviteClick: { create, updateMany: claim },
            }),
        )
        app = express()
        setupSessionMiddleware(app)
        setupAddRoute(app)
        setupInviteRoute(app)
        app.get('/api/auth/callback', handleOAuthCallback)
    })

    test.each([
        'src.landing',
        'src.github.untracked',
        'src.github.',
        'src.top-gg.Ab3_x-9QzLmN',
    ])('accepts %s for OAuth without credit', async (state) => {
        const res = await request(app)
            .get('/api/auth/callback')
            .query({ code: 'x', state })
        expect(res.headers.location).toContain('?added=1&guild=' + GUILD_ID)
        expect(exchange).toHaveBeenCalledWith('x', CALLBACK_URI)
        expect(claim).not.toHaveBeenCalled()
        expect(table.upsert).not.toHaveBeenCalled()
    })

    test.each([
        ['/api/add?source=github', 'reject'],
        ['/invite?utm_source=github', 'timeout'],
        ['/invite?utm_source=github', 'crawler'],
    ])(
        'keeps %s uncredited on %s through the callback',
        async (path, reason) => {
            if (reason === 'reject')
                create.mockRejectedValueOnce(new Error('offline'))
            if (reason === 'timeout')
                create.mockReturnValueOnce(new Promise(() => {}))
            const start = await request(app)
                .get(path)
                .set(
                    'User-Agent',
                    reason === 'crawler' ? 'Discordbot' : 'Browser',
                )
            const state = new URL(start.headers.location).searchParams.get(
                'state',
            )
            const res = await request(app)
                .get('/api/auth/callback')
                .query({ code: 'x', state })
            expect(res.headers.location).toContain('?added=1&guild=' + GUILD_ID)
            expect(table.upsert).not.toHaveBeenCalled()
            expect(claim).not.toHaveBeenCalled()
            expect(state).toBe('src.github.untracked')
        },
    )

    test('claims only a fresh unused attempt matching the authorized source', async () => {
        const start = Date.now()
        const updateMany = jest.fn(async (_args: unknown) => ({ count: 1 }))
        jest.mocked(getPrismaClient).mockReturnValue(
            partial({
                guildJoinSource: { upsert: table.upsert },
                inviteClick: { updateMany },
            }),
        )

        await request(app).get('/api/auth/callback').query({
            code: 'x',
            state: 'src.topgg.Ab3_x-9QzLmN',
            guild_id: GUILD_ID,
        })

        expect(table.rows.get(GUILD_ID)).toMatchObject({ source: 'topgg' })
        expect(updateMany).toHaveBeenCalledWith({
            where: {
                id: 'Ab3_x-9QzLmN',
                guildDiscordId: null,
                attemptVersion: 1,
                authorizedAt: null,
                utmSource: 'topgg',
                occurredAt: { gte: expect.any(Date), lte: expect.any(Date) },
            },
            data: { guildDiscordId: GUILD_ID, authorizedAt: expect.any(Date) },
        })
        const {
            where: { occurredAt },
        } = updateMany.mock.calls[0][0] as {
            where: { occurredAt: { gte: Date; lte: Date } }
        }
        expect(occurredAt.lte.getTime()).toBeGreaterThanOrEqual(start)
        expect(occurredAt.lte.getTime() - occurredAt.gte.getTime()).toBe(
            30 * 60_000,
        )
    })

    test('a rejected claim cannot label a guild or break the success redirect', async () => {
        jest.mocked(getPrismaClient).mockReturnValue(
            partial({
                guildJoinSource: { upsert: table.upsert },
                inviteClick: { updateMany: async () => ({ count: 0 }) },
            }),
        )
        const res = await request(app)
            .get('/api/auth/callback')
            .query({ code: 'x', state: 'src.github.Ab3_x-9QzLmN' })
        expect(table.upsert).not.toHaveBeenCalled()
        expect(res.headers.location).toContain('?added=1&guild=' + GUILD_ID)
    })

    test('a click that fails to link is logged without assigning a source', async () => {
        const updateMany = jest.fn(async (_args: unknown) => {
            throw new Error('db down')
        })
        jest.mocked(getPrismaClient).mockReturnValue(
            partial({
                guildJoinSource: { upsert: table.upsert },
                inviteClick: { updateMany },
            }),
        )
        const { warnLog } = jest.requireMock('@lucky/shared/utils') as {
            warnLog: jest.Mock
        }
        warnLog.mockClear()

        const res = await request(app).get('/api/auth/callback').query({
            code: 'x',
            state: 'src.topgg.Ab3_x-9QzLmN',
            guild_id: GUILD_ID,
        })

        expect(res.status).toBe(302)
        expect(table.upsert).not.toHaveBeenCalled()
        expect(warnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message:
                    'Landing add callback: could not link the invite click',
            }),
        )
    })

    test('rejects a malformed click id without falling back to a legacy source', async () => {
        const updateMany = jest.fn(async (_args: unknown) => ({ count: 1 }))
        jest.mocked(getPrismaClient).mockReturnValue(
            partial({
                guildJoinSource: { upsert: table.upsert },
                inviteClick: { updateMany },
            }),
        )

        await request(app).get('/api/auth/callback').query({
            code: 'x',
            state: 'src.topgg.<b>',
            guild_id: GUILD_ID,
        })

        expect(table.upsert).not.toHaveBeenCalled()
        expect(updateMany).not.toHaveBeenCalled()
    })

    test('an unknown source cannot claim attribution', async () => {
        await request(app)
            .get('/api/auth/callback')
            .query({
                code: 'x',
                state: 'src.<script>alert(1)</script>',
                guild_id: GUILD_ID,
            })
            .expect(302)
        expect(table.upsert).not.toHaveBeenCalled()
    })

    test('an oversized state cannot claim attribution', async () => {
        await request(app)
            .get('/api/auth/callback')
            .query({
                code: 'x',
                state: `src.${'a'.repeat(5000)}`,
                guild_id: GUILD_ID,
            })
            .expect(302)
        expect(table.upsert).not.toHaveBeenCalled()
    })

    test('a guild id that is not a snowflake writes nothing', async () => {
        exchange.mockResolvedValueOnce({
            access_token: 'a',
            token_type: 'Bearer',
            expires_in: 1,
            refresh_token: 'r',
            scope: 'bot',
            guild: { id: "1' OR '1'='1" },
        })
        const res = await request(app)
            .get('/api/auth/callback')
            .query({ code: 'x', state: 'src.landing' })
        expect(res.status).toBe(302)
        expect(res.headers.location).toMatch(/\/\?added=1$/)
        expect(table.upsert).not.toHaveBeenCalled()
    })

    test('a forged request without a code writes nothing', async () => {
        const res = await request(app)
            .get('/api/auth/callback')
            .query({ state: 'src.topgg', guild_id: GUILD_ID })
        expect(res.status).toBe(302)
        expect(res.headers.location).toContain('added=1')
        expect(exchange).not.toHaveBeenCalled()
        expect(table.upsert).not.toHaveBeenCalled()
    })

    test('a code Discord rejects writes nothing and still redirects', async () => {
        exchange.mockRejectedValueOnce(new Error('invalid_grant'))
        const { errorLog, warnLog } = jest.requireMock(
            '@lucky/shared/utils',
        ) as {
            errorLog: jest.Mock
            warnLog: jest.Mock
        }
        errorLog.mockClear()
        warnLog.mockClear()
        const res = await request(app)
            .get('/api/auth/callback')
            .query({ code: 'forged', state: 'src.topgg', guild_id: GUILD_ID })
        expect(res.status).toBe(302)
        expect(res.headers.location).toContain('added=1')
        expect(table.upsert).not.toHaveBeenCalled()
        expect(warnLog).toHaveBeenCalled()
        expect(errorLog).not.toHaveBeenCalled()
    })

    test('the guild id comes from the token response, not the query', async () => {
        const real = '987654321098765432'
        exchange.mockResolvedValueOnce({
            access_token: 'a',
            token_type: 'Bearer',
            expires_in: 1,
            refresh_token: 'r',
            scope: 'bot',
            guild: { id: real },
        })
        const res = await request(app)
            .get('/api/auth/callback')
            .query({
                code: 'x',
                state: 'src.topgg.Ab3_x-9QzLmN',
                guild_id: GUILD_ID,
            })
            .expect(302)
        expect(table.rows.get(real)?.source).toBe('topgg')
        expect(table.rows.has(GUILD_ID)).toBe(false)
        expect(res.headers.location).toMatch(
            new RegExp(`/\\?added=1&guild=${real}$`),
        )
    })

    test('a token response without a guild writes nothing', async () => {
        exchange.mockResolvedValueOnce({
            access_token: 'a',
            token_type: 'Bearer',
            expires_in: 1,
            refresh_token: 'r',
            scope: 'bot',
        })
        await request(app)
            .get('/api/auth/callback')
            .query({
                code: 'x',
                state: 'src.topgg.Ab3_x-9QzLmN',
                guild_id: GUILD_ID,
            })
            .expect(302)
        expect(table.upsert).not.toHaveBeenCalled()
    })

    test('the first source for a guild wins', async () => {
        await request(app)
            .get('/api/auth/callback')
            .query({
                code: 'x',
                state: 'src.topgg.Ab3_x-9QzLmN',
                guild_id: GUILD_ID,
            })
        await request(app)
            .get('/api/auth/callback')
            .query({
                code: 'x',
                state: 'src.meta.Bb3_x-9QzLmN',
                guild_id: GUILD_ID,
            })
        expect(table.rows.get(GUILD_ID)?.source).toBe('topgg')
    })

    test('the redirect never reflects state or source', async () => {
        const res = await request(app)
            .get('/api/auth/callback')
            .query({ code: 'x', state: 'src.<b>evil</b>', guild_id: GUILD_ID })
        expect(res.headers.location).not.toContain('evil')
        expect(res.text).not.toContain('evil')
    })

    test('a database failure still redirects the user', async () => {
        table.upsert.mockRejectedValueOnce(new Error('db down'))
        const res = await request(app)
            .get('/api/auth/callback')
            .query({
                code: 'x',
                state: 'src.landing.Ab3_x-9QzLmN',
                guild_id: GUILD_ID,
            })
        expect(res.status).toBe(302)
        expect(res.headers.location).toContain('?added=1&guild=' + GUILD_ID)
    })

    test('a login state without the prefix still goes through the login checks', async () => {
        const res = await request(app)
            .get('/api/auth/callback')
            .query({ code: 'x', state: 'a'.repeat(64), guild_id: GUILD_ID })
        expect(res.headers.location).toBe('/api/auth/discord?restarted=1')
        expect(table.upsert).not.toHaveBeenCalled()
    })

    describe('GET /api/add', () => {
        test('redirects to Discord with the source in state and the same permissions', async () => {
            const res = await request(app).get('/api/add?source=topgg')
            expect(res.status).toBe(302)
            const url = new URL(res.headers.location)
            expect(url.origin + url.pathname).toBe(
                'https://discord.com/oauth2/authorize',
            )
            const state = url.searchParams.get('state')
            expect(state).toMatch(/^src\.topgg\.[A-Za-z0-9_-]{12}$/)
            expect(create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    id: state?.split('.')[2],
                    attemptVersion: 1,
                    utmSource: 'topgg',
                }),
            })
            expect(url.searchParams.get('response_type')).toBe('code')
            expect(url.searchParams.get('permissions')).toBe(
                BOT_INVITE_PERMISSIONS,
            )
            expect(url.searchParams.get('redirect_uri')).toBe(CALLBACK_URI)
        })

        test('falls back for an unknown or missing source', async () => {
            for (const q of ['?source=evil', '', '?source=a&source=b']) {
                const res = await request(app).get(`/api/add${q}`)
                expect(
                    new URL(res.headers.location).searchParams.get('state'),
                ).toMatch(/^src\.unknown\.[A-Za-z0-9_-]{12}$/)
            }
        })
    })
})
