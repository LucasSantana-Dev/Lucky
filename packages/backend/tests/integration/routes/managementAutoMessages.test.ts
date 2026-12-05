import { partial } from '../../fixtures/mock-types'
import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { setupAutoMessageRoutes } from '../../../src/routes/managementAutoMessages'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { sessionService } from '../../../src/services/SessionService'
import { MOCK_SESSION_DATA, MOCK_GUILD_CONTEXT } from '../../fixtures/mock-data'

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

jest.mock('../../../src/services/GuildService', () => ({
    guildService: {
        getGuildTextChannelOptions: jest.fn(),
    },
}))

jest.mock('@lucky/shared/services', () => ({
    autoMessageService: {
        getMessagesByType: jest.fn(),
        getWelcomeMessage: jest.fn(),
        getLeaveMessage: jest.fn(),
        getAutoResponders: jest.fn(),
        createMessage: jest.fn(),
        updateMessage: jest.fn(),
        toggleMessage: jest.fn(),
        deleteMessage: jest.fn(),
    },
    serverLogService: {
        logAutoMessageChange: jest.fn(),
    },
}))

import { autoMessageService, serverLogService } from '@lucky/shared/services'
import { guildAccessService } from '../../../src/services/GuildAccessService'
import { guildService } from '../../../src/services/GuildService'

const OWN_CHANNEL = '222222222222222222'
const FOREIGN_CHANNEL = '333333333333333333'

describe('Auto Message Routes Integration', () => {
    let app: express.Express

    beforeEach(() => {
        app = express()
        app.use(express.json())
        setupSessionMiddleware(app)
        setupAutoMessageRoutes(app)
        app.use(errorHandler)
        jest.clearAllMocks()

        const mockSessionService = sessionService as jest.Mocked<
            typeof sessionService
        >
        mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

        const mockGuildAccessService = guildAccessService as jest.Mocked<
            typeof guildAccessService
        >
        mockGuildAccessService.resolveGuildContext.mockResolvedValue(
            MOCK_GUILD_CONTEXT,
        )
        mockGuildAccessService.hasAccess.mockReturnValue(true)
        jest.mocked(guildService.getGuildTextChannelOptions).mockResolvedValue([
            { id: OWN_CHANNEL, name: '#general', type: 0 },
        ])
    })

    describe('GET /api/guilds/:guildId/automessages', () => {
        test('should return unified messages payload without type query', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const mockAutoMessageService = autoMessageService as jest.Mocked<
                typeof autoMessageService
            >
            const welcomeMsg = {
                id: '1',
                type: 'welcome',
                message: 'Welcome!',
            }
            const leaveMsg = { id: '2', type: 'leave', message: 'Goodbye!' }
            mockAutoMessageService.getWelcomeMessage.mockResolvedValue(
                partial(welcomeMsg),
            )
            mockAutoMessageService.getLeaveMessage.mockResolvedValue(
                partial(leaveMsg),
            )
            mockAutoMessageService.getAutoResponders.mockResolvedValue([])

            const response = await request(app)
                .get('/api/guilds/111111111111111111/automessages')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual({
                messages: [welcomeMsg, leaveMsg],
            })
            expect(
                mockAutoMessageService.getWelcomeMessage,
            ).toHaveBeenCalledWith('111111111111111111')
            expect(mockAutoMessageService.getLeaveMessage).toHaveBeenCalledWith(
                '111111111111111111',
            )
        })

        test('should include auto-response messages in the unified payload', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const mockAutoMessageService = autoMessageService as jest.Mocked<
                typeof autoMessageService
            >
            const autoResponse = {
                id: '3',
                type: 'auto_response',
                message: 'Pong!',
                trigger: 'ping',
            }
            mockAutoMessageService.getWelcomeMessage.mockResolvedValue(
                partial(null),
            )
            mockAutoMessageService.getLeaveMessage.mockResolvedValue(
                partial(null),
            )
            mockAutoMessageService.getAutoResponders.mockResolvedValue([
                partial(autoResponse),
            ])

            const response = await request(app)
                .get('/api/guilds/111111111111111111/automessages')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual({ messages: [autoResponse] })
            expect(
                mockAutoMessageService.getAutoResponders,
            ).toHaveBeenCalledWith('111111111111111111')
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .get('/api/guilds/111111111111111111/automessages')
                .expect(401)

            expect(response.body).toEqual({
                error: 'Not authenticated',
            })
        })

        test('should return 403 for unauthorized user', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const mockGuildAccessServiceSvc = guildAccessService as jest.Mocked<
                typeof guildAccessService
            >
            mockGuildAccessServiceSvc.resolveGuildContext.mockResolvedValue(
                null,
            )

            const response = await request(app)
                .get('/api/guilds/111111111111111111/automessages')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(403)

            expect(response.body).toEqual({
                error: 'No access to this server',
            })
        })
    })

    describe('GET /api/guilds/:guildId/automessages?type=welcome', () => {
        test('should return welcome message when type query is provided', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const mockAutoMessageService = autoMessageService as jest.Mocked<
                typeof autoMessageService
            >
            const welcomeMsg = {
                id: '1',
                type: 'welcome',
                message: 'Welcome!',
            }
            mockAutoMessageService.getMessagesByType.mockResolvedValue(
                partial(welcomeMsg),
            )

            const response = await request(app)
                .get('/api/guilds/111111111111111111/automessages?type=welcome')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual({ messages: welcomeMsg })
            expect(
                mockAutoMessageService.getMessagesByType,
            ).toHaveBeenCalledWith('111111111111111111', 'welcome')
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .get('/api/guilds/111111111111111111/automessages?type=welcome')
                .expect(401)

            expect(response.body).toEqual({
                error: 'Not authenticated',
            })
        })
    })

    describe('POST /api/guilds/:guildId/automessages', () => {
        test('should create auto message and log change', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const newMsg = {
                type: 'welcome',
                message: 'Welcome to the server!',
                enabled: true,
            }

            const mockAutoMessageService = autoMessageService as jest.Mocked<
                typeof autoMessageService
            >
            mockAutoMessageService.createMessage.mockResolvedValue(
                partial(newMsg),
            )

            const mockServerLogService = serverLogService as jest.Mocked<
                typeof serverLogService
            >
            mockServerLogService.logAutoMessageChange.mockResolvedValue(
                partial(undefined),
            )

            const response = await request(app)
                .post('/api/guilds/111111111111111111/automessages')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send(newMsg)
                .expect(201)

            expect(response.body).toEqual(newMsg)
            expect(mockAutoMessageService.createMessage).toHaveBeenCalledWith(
                '111111111111111111',
                partial<never>(newMsg.type),
                { message: newMsg.message },
                {
                    channelId: undefined,
                    trigger: undefined,
                    exactMatch: undefined,
                    cronSchedule: undefined,
                },
            )
            expect(mockServerLogService.logAutoMessageChange).toHaveBeenCalled()
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .post('/api/guilds/111111111111111111/automessages')
                .send({ type: 'welcome', message: 'test' })
                .expect(401)

            expect(response.body).toEqual({
                error: 'Not authenticated',
            })
        })
    })

    describe('channel ownership', () => {
        test('POST rejects a channel from another guild', async () => {
            await request(app)
                .post('/api/guilds/111111111111111111/automessages')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({
                    type: 'welcome',
                    message: 'hi',
                    channelId: FOREIGN_CHANNEL,
                })
                .expect(400)

            expect(
                guildService.getGuildTextChannelOptions,
            ).toHaveBeenCalledWith('111111111111111111', undefined)
            expect(autoMessageService.createMessage).not.toHaveBeenCalled()
        })

        test('POST accepts a channel from the same guild', async () => {
            jest.mocked(autoMessageService.createMessage).mockResolvedValue(
                partial({ id: '1' }),
            )

            await request(app)
                .post('/api/guilds/111111111111111111/automessages')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({
                    type: 'welcome',
                    message: 'hi',
                    channelId: OWN_CHANNEL,
                })
                .expect(201)

            expect(autoMessageService.createMessage).toHaveBeenCalledWith(
                '111111111111111111',
                'welcome',
                { message: 'hi' },
                {
                    channelId: OWN_CHANNEL,
                    trigger: undefined,
                    exactMatch: undefined,
                    cronSchedule: undefined,
                },
            )
        })

        test('PATCH rejects a channel from another guild', async () => {
            await request(app)
                .patch('/api/guilds/111111111111111111/automessages/1')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ channelId: FOREIGN_CHANNEL })
                .expect(400)

            expect(autoMessageService.updateMessage).not.toHaveBeenCalled()
        })

        test('PATCH allows clearing the channel', async () => {
            jest.mocked(autoMessageService.updateMessage).mockResolvedValue(
                partial({ id: '1', type: 'welcome' }),
            )

            await request(app)
                .patch('/api/guilds/111111111111111111/automessages/1')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ channelId: null })
                .expect(200)

            expect(autoMessageService.updateMessage).toHaveBeenCalledWith(
                '111111111111111111',
                '1',
                { channelId: null },
            )
            expect(
                guildService.getGuildTextChannelOptions,
            ).not.toHaveBeenCalled()
        })
    })

    describe('guild ownership of the message id', () => {
        const OTHER_GUILD_MSG =
            '/api/guilds/111111111111111111/automessages/other-guild-msg'

        test('PATCH returns 404 for a message outside the guild', async () => {
            jest.mocked(autoMessageService.updateMessage).mockResolvedValue(
                null,
            )

            await request(app)
                .patch(OTHER_GUILD_MSG)
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ message: 'hijacked' })
                .expect(404)

            expect(autoMessageService.updateMessage).toHaveBeenCalledWith(
                '111111111111111111',
                'other-guild-msg',
                { message: 'hijacked' },
            )
            expect(serverLogService.logAutoMessageChange).not.toHaveBeenCalled()
        })

        test('toggle returns 404 for a message outside the guild', async () => {
            jest.mocked(autoMessageService.toggleMessage).mockResolvedValue(
                null,
            )

            await request(app)
                .post(`${OTHER_GUILD_MSG}/toggle`)
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ enabled: false })
                .expect(404)

            expect(serverLogService.logAutoMessageChange).not.toHaveBeenCalled()
        })

        test('DELETE returns 404 for a message outside the guild', async () => {
            jest.mocked(autoMessageService.deleteMessage).mockResolvedValue(
                null,
            )

            await request(app)
                .delete(OTHER_GUILD_MSG)
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(404)

            expect(autoMessageService.deleteMessage).toHaveBeenCalledWith(
                '111111111111111111',
                'other-guild-msg',
            )
            expect(serverLogService.logAutoMessageChange).not.toHaveBeenCalled()
        })
    })

    describe('PATCH /api/guilds/:guildId/automessages/:id', () => {
        test('should update auto message and log change', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const updatedMsg = {
                message: 'Updated welcome message!',
                enabled: true,
            }
            const mockResponseMsg = {
                id: '1',
                type: 'welcome',
                message: 'Updated welcome message!',
                enabled: true,
            }

            const mockAutoMessageService = autoMessageService as jest.Mocked<
                typeof autoMessageService
            >
            mockAutoMessageService.updateMessage.mockResolvedValue(
                partial(mockResponseMsg),
            )

            const mockServerLogService = serverLogService as jest.Mocked<
                typeof serverLogService
            >
            mockServerLogService.logAutoMessageChange.mockResolvedValue(
                partial(undefined),
            )

            const response = await request(app)
                .patch('/api/guilds/111111111111111111/automessages/1')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send(updatedMsg)
                .expect(200)

            expect(response.body).toEqual(mockResponseMsg)
            expect(mockAutoMessageService.updateMessage).toHaveBeenCalledWith(
                '111111111111111111',
                '1',
                updatedMsg,
            )
            expect(mockServerLogService.logAutoMessageChange).toHaveBeenCalled()
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .patch('/api/guilds/111111111111111111/automessages/1')
                .send({ message: 'updated' })
                .expect(401)

            expect(response.body).toEqual({
                error: 'Not authenticated',
            })
        })
    })

    describe('POST /api/guilds/:guildId/automessages/:id/toggle', () => {
        test('should toggle auto message and log change', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const toggledMessage = {
                type: 'welcome',
                message: 'Welcome!',
                enabled: false,
            }

            const mockAutoMessageService = autoMessageService as jest.Mocked<
                typeof autoMessageService
            >
            mockAutoMessageService.toggleMessage.mockResolvedValue(
                partial(toggledMessage),
            )

            const mockServerLogService = serverLogService as jest.Mocked<
                typeof serverLogService
            >
            mockServerLogService.logAutoMessageChange.mockResolvedValue(
                partial(undefined),
            )

            const response = await request(app)
                .post('/api/guilds/111111111111111111/automessages/1/toggle')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ enabled: true })
                .expect(200)

            expect(response.body).toEqual(toggledMessage)
            expect(mockAutoMessageService.toggleMessage).toHaveBeenCalledWith(
                '111111111111111111',
                '1',
                true,
            )
            expect(mockServerLogService.logAutoMessageChange).toHaveBeenCalled()
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .post('/api/guilds/111111111111111111/automessages/1/toggle')
                .send({ enabled: true })
                .expect(401)

            expect(response.body).toEqual({
                error: 'Not authenticated',
            })
        })
    })

    describe('DELETE /api/guilds/:guildId/automessages/:id', () => {
        test('should delete auto message and log change', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const mockAutoMessageService = autoMessageService as jest.Mocked<
                typeof autoMessageService
            >
            mockAutoMessageService.deleteMessage.mockResolvedValue(
                partial({
                    success: true,
                }),
            )

            const mockServerLogService = serverLogService as jest.Mocked<
                typeof serverLogService
            >
            mockServerLogService.logAutoMessageChange.mockResolvedValue(
                partial(undefined),
            )

            const response = await request(app)
                .delete('/api/guilds/111111111111111111/automessages/1')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual({ success: true })
            expect(mockAutoMessageService.deleteMessage).toHaveBeenCalledWith(
                '111111111111111111',
                '1',
            )
            expect(mockServerLogService.logAutoMessageChange).toHaveBeenCalled()
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .delete('/api/guilds/111111111111111111/automessages/1')
                .expect(401)

            expect(response.body).toEqual({
                error: 'Not authenticated',
            })
        })
    })
})
