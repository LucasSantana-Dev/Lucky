import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { setupVoteRoutes } from '../../../src/routes/music/voteRoutes'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { sessionService } from '../../../src/services/SessionService'
import { guildAccessService } from '../../../src/services/GuildAccessService'
import { MOCK_SESSION_DATA, MOCK_GUILD_CONTEXT } from '../../fixtures/mock-data'
import type { AsyncMockFn } from '../../fixtures/mock-types'

jest.mock('../../../src/services/SessionService', () => ({
    sessionService: {
        getSession: jest.fn(),
    },
}))

jest.mock('../../../src/services/GuildAccessService', () => ({
    guildAccessService: {
        resolveGuildContext: jest.fn(),
        hasAccess: jest.fn(),
    },
}))

const mockSendCommand = jest.fn<AsyncMockFn>()

jest.mock('@lucky/shared/services', () => ({
    musicControlService: {
        sendCommand: (...args: any[]) => mockSendCommand(...args),
    },
    MusicControlService: {
        createCommandId: () => 'test-cmd-id',
    },
}))

const SESSION_COOKIE = ['sessionId=valid_session_id']
const GUILD_ID = '111111111111111111'
const URL = `/api/guilds/${GUILD_ID}/music/tracks/track-1/vote`

describe('Music vote routes', () => {
    let app: express.Express

    beforeEach(() => {
        app = express()
        app.use(express.json())
        setupSessionMiddleware(app)
        setupVoteRoutes(app)
        app.use(errorHandler)
        jest.clearAllMocks()
        const access = guildAccessService as jest.Mocked<
            typeof guildAccessService
        >
        access.resolveGuildContext.mockResolvedValue(MOCK_GUILD_CONTEXT)
        access.hasAccess.mockReturnValue(true)
        // Logged out unless a test calls authed().
        ;(
            sessionService as jest.Mocked<typeof sessionService>
        ).getSession.mockResolvedValue(null)
    })

    function authed() {
        const mock = sessionService as jest.Mocked<typeof sessionService>
        mock.getSession.mockResolvedValue(MOCK_SESSION_DATA)
    }

    test('GET needs a login', async () => {
        await request(app).get(URL).expect(401)
        expect(mockSendCommand).not.toHaveBeenCalled()
    })

    test('GET asks the bot for the vote on that track', async () => {
        authed()
        mockSendCommand.mockResolvedValue({
            success: true,
            data: { vote: 'like', artist: 'Julia Jacklin' },
        })

        const res = await request(app)
            .get(URL)
            .set('Cookie', SESSION_COOKIE)
            .expect(200)

        expect(res.body.data).toEqual({ vote: 'like', artist: 'Julia Jacklin' })
        const cmd = mockSendCommand.mock.calls[0][0] as {
            type: string
            data: Record<string, unknown>
        }
        expect(cmd.type).toBe('track_vote')
        expect(cmd.data).toEqual({ trackId: 'track-1' })
    })

    test('PUT forwards the vote, the artist flag and the voter name', async () => {
        authed()
        mockSendCommand.mockResolvedValue({ success: true })

        await request(app)
            .put(URL)
            .set('Cookie', SESSION_COOKIE)
            .send({ vote: 'dislike', artist: true })
            .expect(200)

        const cmd = mockSendCommand.mock.calls[0][0] as {
            guildId: string
            type: string
            data: Record<string, unknown>
        }
        expect(cmd.guildId).toBe(GUILD_ID)
        expect(cmd.type).toBe('track_vote')
        expect(cmd.data).toEqual({
            trackId: 'track-1',
            vote: 'dislike',
            artist: true,
            username: MOCK_SESSION_DATA.user.username,
        })
    })

    test('PUT with null takes the vote back', async () => {
        authed()
        mockSendCommand.mockResolvedValue({ success: true })

        await request(app)
            .put(URL)
            .set('Cookie', SESSION_COOKIE)
            .send({ vote: null })
            .expect(200)

        const cmd = mockSendCommand.mock.calls[0][0] as {
            data: Record<string, unknown>
        }
        expect(cmd.data.vote).toBeNull()
        expect(cmd.data).not.toHaveProperty('artist')
    })

    test.each([[{ vote: 'love' }], [{}], [{ vote: null, artist: true }]])(
        'PUT refuses %j',
        async (body) => {
            authed()
            await request(app)
                .put(URL)
                .set('Cookie', SESSION_COOKIE)
                .send(body)
                .expect(400)
            expect(mockSendCommand).not.toHaveBeenCalled()
        },
    )

    test('refuses a guild id that is not a snowflake', async () => {
        authed()
        await request(app)
            .put('/api/guilds/nope/music/tracks/track-1/vote')
            .set('Cookie', SESSION_COOKIE)
            .send({ vote: 'like' })
            .expect(400)
        expect(mockSendCommand).not.toHaveBeenCalled()
    })

    test.each([
        ['GET', () => request(app).get(URL)],
        ['PUT', () => request(app).put(URL).send({ vote: 'like' })],
    ])('%s refuses someone without music access', async (_m, send) => {
        authed()
        const access = guildAccessService as jest.Mocked<
            typeof guildAccessService
        >
        access.hasAccess.mockReturnValue(false)

        await send().set('Cookie', SESSION_COOKIE).expect(403)
        expect(mockSendCommand).not.toHaveBeenCalled()
    })
})
