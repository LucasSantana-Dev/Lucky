import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { setupWeekSettingsRoutes } from '../../../src/routes/weekSettings'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { sessionService } from '../../../src/services/SessionService'
import { guildAccessService } from '../../../src/services/GuildAccessService'
import { MOCK_SESSION_DATA, MOCK_GUILD_CONTEXT } from '../../fixtures/mock-data'
import type { AsyncMockFn } from '../../fixtures/mock-types'

jest.mock('../../../src/services/SessionService', () => ({
    sessionService: { getSession: jest.fn() },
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
        sendCommand: (...a: any[]) => mockSendCommand(...a),
    },
    MusicControlService: { createCommandId: () => 'cmd-1' },
}))

const mockGetGuildTextChannelOptions = jest.fn<AsyncMockFn>()
jest.mock('../../../src/services/GuildService', () => ({
    guildService: {
        getGuildTextChannelOptions: (...a: any[]) =>
            mockGetGuildTextChannelOptions(...a),
    },
}))

const GUILD_ID = '111111111111111111'
const CHANNEL_ID = '222222222222222222'
const VOICE_CHANNEL_ID = '777777777777777777'

const okResult = (data: Record<string, unknown>) => ({
    id: 'cmd-1',
    guildId: GUILD_ID,
    success: true,
    data,
    timestamp: 1,
})
const failResult = (error: string) => ({
    id: 'cmd-1',
    guildId: GUILD_ID,
    success: false,
    error,
    timestamp: 1,
})

describe('Week settings routes', () => {
    let app: express.Express

    beforeEach(() => {
        jest.clearAllMocks()
        mockGetGuildTextChannelOptions.mockImplementation(
            async (...args: unknown[]) => {
                const types = (args[1] as readonly number[] | undefined) ?? [
                    0, 5, 15, 16,
                ]
                return [
                    { id: CHANNEL_ID, name: 'general', type: 0 },
                    { id: VOICE_CHANNEL_ID, name: 'lounge', type: 2 },
                ].filter((c) => types.includes(c.type))
            },
        )
        app = express()
        app.use(express.json())
        setupSessionMiddleware(app)
        setupWeekSettingsRoutes(app)
        app.use(errorHandler)
        jest.mocked(sessionService.getSession).mockResolvedValue(
            MOCK_SESSION_DATA as never,
        )
        jest.mocked(guildAccessService.resolveGuildContext).mockResolvedValue(
            MOCK_GUILD_CONTEXT as never,
        )
        jest.mocked(guildAccessService.hasAccess).mockReturnValue(true)
    })

    const cookie = ['sessionId=valid_session_id']

    test('forwards 24/7 to the bot so the live queue follows it', async () => {
        mockSendCommand.mockResolvedValue(
            okResult({ stayConnected: true, liveQueue: true, playing: true }),
        )
        const res = await request(app)
            .put(`/api/guilds/${GUILD_ID}/music/stay-connected`)
            .set('Cookie', cookie)
            .send({ enabled: true })
        expect(res.status).toBe(200)
        expect(res.body).toEqual({
            stayConnected: true,
            liveQueue: true,
            playing: true,
        })
        expect(mockSendCommand).toHaveBeenCalledWith(
            expect.objectContaining({
                guildId: GUILD_ID,
                type: 'stay_connected',
                data: { enabled: true },
            }),
        )
    })

    test('needs settings manage access, like Manage Server on /247', async () => {
        jest.mocked(guildAccessService.hasAccess).mockImplementation(
            (_ctx, module) => module === 'music',
        )
        const res = await request(app)
            .put(`/api/guilds/${GUILD_ID}/music/stay-connected`)
            .set('Cookie', cookie)
            .send({ enabled: true })
        expect(res.status).toBe(403)
        expect(mockSendCommand).not.toHaveBeenCalled()
    })

    test('rejects a body without a boolean', async () => {
        const res = await request(app)
            .put(`/api/guilds/${GUILD_ID}/music/stay-connected`)
            .set('Cookie', cookie)
            .send({ enabled: 'yes' })
        expect(res.status).toBe(400)
        expect(mockSendCommand).not.toHaveBeenCalled()
    })

    test('answers 503 when the bot does not answer', async () => {
        mockSendCommand.mockResolvedValue(failResult('Command timed out'))
        const res = await request(app)
            .put(`/api/guilds/${GUILD_ID}/music/stay-connected`)
            .set('Cookie', cookie)
            .send({ enabled: false })
        expect(res.status).toBe(503)
    })

    test('sets the recap channel through the bot', async () => {
        mockSendCommand.mockResolvedValue(
            okResult({ channelId: CHANNEL_ID, canAttach: true }),
        )
        const res = await request(app)
            .put(`/api/guilds/${GUILD_ID}/music/recap/channel`)
            .set('Cookie', cookie)
            .send({ channelId: CHANNEL_ID })
        expect(res.status).toBe(200)
        expect(res.body.channelId).toBe(CHANNEL_ID)
        expect(mockSendCommand).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'recap_channel',
                data: { channelId: CHANNEL_ID },
            }),
        )
    })

    test('says why a recap channel was refused', async () => {
        mockSendCommand.mockResolvedValue(failResult('missing_permissions'))
        const res = await request(app)
            .put(`/api/guilds/${GUILD_ID}/music/recap/channel`)
            .set('Cookie', cookie)
            .send({ channelId: CHANNEL_ID })
        expect(res.status).toBe(400)
        expect(res.body.details).toEqual({ reason: 'missing_permissions' })
    })

    test('refuses a recap channel from another server', async () => {
        const res = await request(app)
            .put(`/api/guilds/${GUILD_ID}/music/recap/channel`)
            .set('Cookie', cookie)
            .send({ channelId: '999999999999999999' })
        expect(res.status).toBe(400)
        expect(mockSendCommand).not.toHaveBeenCalled()
    })

    test('accepts a voice channel of this server for the recap', async () => {
        mockSendCommand.mockResolvedValue(
            okResult({ channelId: VOICE_CHANNEL_ID }),
        )
        const res = await request(app)
            .put(`/api/guilds/${GUILD_ID}/music/recap/channel`)
            .set('Cookie', cookie)
            .send({ channelId: VOICE_CHANNEL_ID })
        expect(res.status).not.toBe(400)
        expect(mockSendCommand).toHaveBeenCalled()
    })

    test('rejects a channel id that is not a snowflake', async () => {
        const res = await request(app)
            .put(`/api/guilds/${GUILD_ID}/music/recap/channel`)
            .set('Cookie', cookie)
            .send({ channelId: 'general' })
        expect(res.status).toBe(400)
        expect(mockSendCommand).not.toHaveBeenCalled()
    })

    test('turns the recap off through the bot', async () => {
        mockSendCommand.mockResolvedValue(okResult({ wasOn: true }))
        const res = await request(app)
            .delete(`/api/guilds/${GUILD_ID}/music/recap/channel`)
            .set('Cookie', cookie)
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ wasOn: true })
        expect(mockSendCommand).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'recap_off' }),
        )
    })
})
