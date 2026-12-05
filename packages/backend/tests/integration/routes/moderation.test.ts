import { partial } from '../../fixtures/mock-types'
import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { setupModerationRoutes } from '../../../src/routes/moderation'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { sessionService } from '../../../src/services/SessionService'
import { guildAccessService } from '../../../src/services/GuildAccessService'
import { MOCK_SESSION_DATA } from '../../fixtures/mock-data'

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

jest.mock('@lucky/shared/services', () => ({
    redisClient: {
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
    moderationService: {
        createCase: jest.fn(),
        getCase: jest.fn(),
        getRecentCases: jest.fn(),
        getFilteredCases: jest.fn(),
        getUserCases: jest.fn(),
        deactivateCase: jest.fn(),
        getSettings: jest.fn(),
        updateSettings: jest.fn(),
        getStats: jest.fn(),
    },
    autoModService: { getSettings: jest.fn() },
    autoMessageService: { getWelcomeMessage: jest.fn() },
    serverLogService: {
        createLog: jest.fn(),
        logCaseUpdate: jest.fn(),
        logSettingsChange: jest.fn(),
    },
    embedBuilderService: {},
    musicControlService: {},
}))

const mockGetFullGuildRoles = jest.fn<(...args: any[]) => Promise<any[]>>()
const mockGetTextChannels = jest.fn<(...args: any[]) => Promise<any[]>>()

jest.mock('../../../src/services/GuildService', () => ({
    guildService: {
        getFullGuildRoles: (...args: any[]) => mockGetFullGuildRoles(...args),
        getGuildTextChannelOptions: (...args: any[]) =>
            mockGetTextChannels(...args),
    },
}))

import { moderationService, serverLogService } from '@lucky/shared/services'

describe('Moderation Routes Integration', () => {
    const GUILD_ID = '111111111111111111'

    function setupAuth() {
        const sessionMock = sessionService as jest.Mocked<typeof sessionService>
        sessionMock.getSession.mockResolvedValue(MOCK_SESSION_DATA)

        const accessMock = guildAccessService as jest.Mocked<
            typeof guildAccessService
        >
        accessMock.resolveGuildContext.mockResolvedValue({
            guildId: GUILD_ID,
            userId: MOCK_SESSION_DATA.userId,
            roles: [],
            permissions: new Set(),
        } as any)
        accessMock.hasAccess.mockReturnValue(true)
    }

    let app: express.Express

    beforeEach(() => {
        app = express()
        app.use(express.json())
        setupSessionMiddleware(app)
        setupModerationRoutes(app)
        app.use(errorHandler)
        jest.clearAllMocks()
        mockGetFullGuildRoles.mockResolvedValue([
            { id: '666666666666666666', name: 'Muted', position: 1 },
            { id: '777777777777777777', name: 'Mod', position: 2 },
        ])
        mockGetTextChannels.mockResolvedValue([
            { id: '555555555555555555', name: '#mod-log', type: 0 },
            { id: '888888888888888888', name: '#forum', type: 15 },
            { id: '888888888888888889', name: '#media', type: 16 },
            { id: '888888888888888887', name: '#news', type: 5 },
        ])
    })

    describe('GET /api/guilds/:guildId/moderation/cases', () => {
        test('should return recent cases with default limit and total', async () => {
            setupAuth()

            const mockCases = [
                {
                    id: 'case1',
                    guildId: '111111111111111111',
                    caseNumber: 1,
                    userId: '123456789012345678',
                    moderatorId: '987654321098765432',
                    action: 'ban',
                    reason: 'Spam',
                    active: true,
                },
            ]

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getFilteredCases.mockResolvedValue({
                cases: partial(mockCases),
                total: 1,
            })

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/cases')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)
            expect(response.body).toEqual({ cases: mockCases, total: 1 })
            expect(mockModerationService.getFilteredCases).toHaveBeenCalledWith(
                '111111111111111111',
                {},
            )
        })

        test('should return recent cases with custom limit', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getFilteredCases.mockResolvedValue({
                cases: [],
                total: 0,
            })

            await request(app)
                .get('/api/guilds/111111111111111111/moderation/cases?limit=50')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(mockModerationService.getFilteredCases).toHaveBeenCalledWith(
                '111111111111111111',
                { limit: 50 },
            )
        })

        test('should forward page, type and search to the service', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getFilteredCases.mockResolvedValue({
                cases: [],
                total: 0,
            })

            await request(app)
                .get(
                    '/api/guilds/111111111111111111/moderation/cases?page=2&type=ban&search=spam',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(mockModerationService.getFilteredCases).toHaveBeenCalledWith(
                '111111111111111111',
                { page: 2, type: 'ban', search: 'spam' },
            )
        })

        test('should reject an invalid type filter', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >

            const response = await request(app)
                .get(
                    '/api/guilds/111111111111111111/moderation/cases?type=not-a-real-type',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(400)

            expect(response.body.error).toBe('Validation failed')
            expect(
                mockModerationService.getFilteredCases,
            ).not.toHaveBeenCalled()
        })

        test('should reject a page number above the bounded maximum', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >

            const response = await request(app)
                .get(
                    '/api/guilds/111111111111111111/moderation/cases?page=2001',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(400)

            expect(response.body.error).toBe('Validation failed')
            expect(
                mockModerationService.getFilteredCases,
            ).not.toHaveBeenCalled()
        })

        test('should reject a limit above the bounded maximum', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >

            const response = await request(app)
                .get(
                    '/api/guilds/111111111111111111/moderation/cases?limit=501',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(400)

            expect(response.body.error).toBe('Validation failed')
            expect(
                mockModerationService.getFilteredCases,
            ).not.toHaveBeenCalled()
        })

        test('should reject a search term over the bounded maximum length', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            const longSearch = 'a'.repeat(201)

            const response = await request(app)
                .get(
                    `/api/guilds/111111111111111111/moderation/cases?search=${longSearch}`,
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(400)

            expect(response.body.error).toBe('Validation failed')
            expect(
                mockModerationService.getFilteredCases,
            ).not.toHaveBeenCalled()
        })

        test('should reject a whitespace-only search term', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >

            const response = await request(app)
                .get(
                    '/api/guilds/111111111111111111/moderation/cases?search=%20%20%20',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(400)

            expect(response.body.error).toBe('Validation failed')
            expect(
                mockModerationService.getFilteredCases,
            ).not.toHaveBeenCalled()
        })

        test('should accept page and limit at the bounded maximum', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getFilteredCases.mockResolvedValue({
                cases: [],
                total: 0,
            })

            await request(app)
                .get(
                    '/api/guilds/111111111111111111/moderation/cases?page=2000&limit=500',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(mockModerationService.getFilteredCases).toHaveBeenCalledWith(
                '111111111111111111',
                { page: 2000, limit: 500 },
            )
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/cases')
                .expect(401)

            expect(response.body).toEqual({ error: 'Not authenticated' })
        })

        test('should return 500 on service error', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getFilteredCases.mockRejectedValue(
                new Error('Service error'),
            )

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/cases')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(500)

            expect(response.body).toEqual({
                error: 'Internal server error',
            })
        })
    })

    describe('GET /api/guilds/:guildId/moderation/cases/:caseNumber', () => {
        test('should return specific case', async () => {
            setupAuth()

            const mockCase = {
                id: 'case1',
                guildId: '111111111111111111',
                caseNumber: 1,
                userId: '123456789012345678',
                moderatorId: '987654321098765432',
                action: 'ban',
                reason: 'Spam',
                active: true,
            }

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getCase.mockResolvedValue(partial(mockCase))

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/cases/1')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual(mockCase)
            expect(mockModerationService.getCase).toHaveBeenCalledWith(
                '111111111111111111',
                1,
            )
        })

        test('should return 404 when case not found', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getCase.mockResolvedValue(null)

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/cases/999')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(404)

            expect(response.body).toEqual({ error: 'Case not found' })
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/cases/1')
                .expect(401)

            expect(response.body).toEqual({ error: 'Not authenticated' })
        })

        test('should return 500 on service error', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getCase.mockRejectedValue(
                new Error('Service error'),
            )

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/cases/1')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(500)

            expect(response.body).toEqual({ error: 'Internal server error' })
        })
    })

    describe('GET /api/guilds/:guildId/moderation/users/:userId/cases', () => {
        test('should return user cases with activeOnly=false', async () => {
            setupAuth()

            const mockCases = [
                {
                    id: 'case1',
                    guildId: '111111111111111111',
                    caseNumber: 1,
                    userId: '123456789012345678',
                    moderatorId: '987654321098765432',
                    action: 'warn',
                    reason: 'Test',
                    active: false,
                },
            ]

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getUserCases.mockResolvedValue(
                partial(mockCases),
            )

            const response = await request(app)
                .get(
                    '/api/guilds/111111111111111111/moderation/users/123456789012345678/cases',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual({ cases: mockCases })
            expect(mockModerationService.getUserCases).toHaveBeenCalledWith(
                '111111111111111111',
                '123456789012345678',
                false,
            )
        })

        test('should return user cases with activeOnly=true', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getUserCases.mockResolvedValue([])

            await request(app)
                .get(
                    '/api/guilds/111111111111111111/moderation/users/123456789012345678/cases?activeOnly=true',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(mockModerationService.getUserCases).toHaveBeenCalledWith(
                '111111111111111111',
                '123456789012345678',
                true,
            )
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .get(
                    '/api/guilds/111111111111111111/moderation/users/123456789012345678/cases',
                )
                .expect(401)

            expect(response.body).toEqual({ error: 'Not authenticated' })
        })

        test('should return 500 on service error', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getUserCases.mockRejectedValue(
                new Error('Service error'),
            )

            const response = await request(app)
                .get(
                    '/api/guilds/111111111111111111/moderation/users/123456789012345678/cases',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(500)

            expect(response.body).toEqual({
                error: 'Internal server error',
            })
        })
    })

    describe('PATCH /api/guilds/:guildId/moderation/cases/:caseNumber/reason', () => {
        test('should update case reason', async () => {
            setupAuth()

            const mockCase = {
                id: 'case1',
                guildId: '111111111111111111',
                caseNumber: 1,
                userId: '123456789012345678',
                moderatorId: '987654321098765432',
                action: 'ban',
                reason: 'Old reason',
                active: true,
            }

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getCase.mockResolvedValue(partial(mockCase))

            const mockServerLogService = serverLogService as jest.Mocked<
                typeof serverLogService
            >
            mockServerLogService.logCaseUpdate.mockResolvedValue(
                partial(undefined),
            )

            const response = await request(app)
                .patch(
                    '/api/guilds/111111111111111111/moderation/cases/1/reason',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ reason: 'New reason' })
                .expect(200)

            expect(response.body).toEqual({ success: true })
            expect(mockModerationService.getCase).toHaveBeenCalledWith(
                '111111111111111111',
                1,
            )
            expect(mockServerLogService.logCaseUpdate).toHaveBeenCalledWith(
                '111111111111111111',
                {
                    caseNumber: 1,
                    changeType: 'reason_update',
                    oldValue: 'Old reason',
                    newValue: 'New reason',
                },
                MOCK_SESSION_DATA.userId,
            )
        })

        test('should return 400 when reason is missing', async () => {
            setupAuth()

            const response = await request(app)
                .patch(
                    '/api/guilds/111111111111111111/moderation/cases/1/reason',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({})
                .expect(400)

            expect(response.body).toEqual({
                error: 'Validation failed',
                errors: expect.any(Array),
            })
            expect(response.body.errors[0].field).toBe('reason')
        })

        test('should return 404 when case not found', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getCase.mockResolvedValue(null)

            const response = await request(app)
                .patch(
                    '/api/guilds/111111111111111111/moderation/cases/999/reason',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ reason: 'New reason' })
                .expect(404)

            expect(response.body).toEqual({ error: 'Case not found' })
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .patch(
                    '/api/guilds/111111111111111111/moderation/cases/1/reason',
                )
                .send({ reason: 'New reason' })
                .expect(401)

            expect(response.body).toEqual({ error: 'Not authenticated' })
        })

        test('should return 500 on service error', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getCase.mockRejectedValue(
                new Error('Service error'),
            )

            const response = await request(app)
                .patch(
                    '/api/guilds/111111111111111111/moderation/cases/1/reason',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ reason: 'New reason' })
                .expect(500)

            expect(response.body).toEqual({
                error: 'Internal server error',
            })
        })
    })

    describe('POST /api/guilds/:guildId/moderation/cases/:caseId/deactivate', () => {
        test('should deactivate case', async () => {
            setupAuth()

            const mockUpdatedCase = {
                id: 'case1',
                guildId: '111111111111111111',
                caseNumber: 1,
                userId: '123456789012345678',
                moderatorId: '987654321098765432',
                action: 'ban',
                reason: 'Spam',
                active: false,
            }

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.deactivateCase.mockResolvedValue(
                partial(mockUpdatedCase),
            )

            const mockServerLogService = serverLogService as jest.Mocked<
                typeof serverLogService
            >
            mockServerLogService.logCaseUpdate.mockResolvedValue(
                partial(undefined),
            )

            const response = await request(app)
                .post(
                    '/api/guilds/111111111111111111/moderation/cases/case1/deactivate',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual(mockUpdatedCase)
            expect(mockModerationService.deactivateCase).toHaveBeenCalledWith(
                'case1',
                '111111111111111111',
            )
            expect(mockServerLogService.logCaseUpdate).toHaveBeenCalledWith(
                '111111111111111111',
                {
                    caseNumber: 1,
                    changeType: 'deactivated',
                },
                MOCK_SESSION_DATA.userId,
            )
        })

        test('should return 404 for a case that belongs to another guild', async () => {
            setupAuth()
            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.deactivateCase.mockResolvedValue(null)
            const mockServerLogService = serverLogService as jest.Mocked<
                typeof serverLogService
            >

            await request(app)
                .post(
                    '/api/guilds/111111111111111111/moderation/cases/foreign-case/deactivate',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(404)

            expect(mockServerLogService.logCaseUpdate).not.toHaveBeenCalled()
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .post(
                    '/api/guilds/111111111111111111/moderation/cases/case1/deactivate',
                )
                .expect(401)

            expect(response.body).toEqual({ error: 'Not authenticated' })
        })

        test('should return 500 on service error', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.deactivateCase.mockRejectedValue(
                new Error('Service error'),
            )

            const response = await request(app)
                .post(
                    '/api/guilds/111111111111111111/moderation/cases/case1/deactivate',
                )
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(500)

            expect(response.body).toEqual({
                error: 'Internal server error',
            })
        })
    })

    describe('GET /api/guilds/:guildId/moderation/settings', () => {
        test('should return moderation settings', async () => {
            setupAuth()

            const mockSettings = {
                guildId: '111111111111111111',
                logChannelId: '333333333333333333',
                muteRoleId: '444444444444444444',
                autoModEnabled: true,
            }

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getSettings.mockResolvedValue(
                partial(mockSettings),
            )

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/settings')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual({ settings: mockSettings })
            expect(mockModerationService.getSettings).toHaveBeenCalledWith(
                '111111111111111111',
            )
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/settings')
                .expect(401)

            expect(response.body).toEqual({ error: 'Not authenticated' })
        })

        test('should return 500 on service error', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getSettings.mockRejectedValue(
                new Error('Service error'),
            )

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/settings')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(500)

            expect(response.body).toEqual({
                error: 'Internal server error',
            })
        })
    })

    describe('PATCH /api/guilds/:guildId/moderation/settings', () => {
        test('should update moderation settings', async () => {
            setupAuth()

            const mockSettings = {
                guildId: '111111111111111111',
                modLogChannelId: '555555555555555555',
                muteRoleId: '666666666666666666',
                autoModEnabled: false,
            }

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.updateSettings.mockResolvedValue(
                partial(mockSettings),
            )

            const mockServerLogService = serverLogService as jest.Mocked<
                typeof serverLogService
            >
            mockServerLogService.logSettingsChange.mockResolvedValue(
                partial(undefined),
            )

            const response = await request(app)
                .patch('/api/guilds/111111111111111111/moderation/settings')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({
                    modLogChannelId: '555555555555555555',
                    autoModEnabled: false,
                })
                .expect(200)

            expect(response.body).toEqual({ settings: mockSettings })
            expect(mockModerationService.updateSettings).toHaveBeenCalledWith(
                '111111111111111111',
                {
                    modLogChannelId: '555555555555555555',
                    autoModEnabled: false,
                },
            )
            expect(mockServerLogService.logSettingsChange).toHaveBeenCalledWith(
                '111111111111111111',
                {
                    setting: 'moderation',
                    newValue: {
                        modLogChannelId: '555555555555555555',
                        autoModEnabled: false,
                    },
                },
                MOCK_SESSION_DATA.userId,
            )
        })

        describe('guild id validation', () => {
            const patch = (body: Record<string, unknown>) => {
                setupAuth()
                return request(app)
                    .patch('/api/guilds/111111111111111111/moderation/settings')
                    .set('Cookie', ['sessionId=valid_session_id'])
                    .send(body)
            }
            const updateSettings = () =>
                (moderationService as jest.Mocked<typeof moderationService>)
                    .updateSettings

            test('accepts channel and role ids that belong to the guild', async () => {
                updateSettings().mockResolvedValue({} as any)
                await patch({
                    modLogChannelId: '555555555555555555',
                    muteRoleId: '666666666666666666',
                    modRoleIds: ['777777777777777777'],
                }).then((r) => expect(r.status).toBe(200))
                expect(updateSettings()).toHaveBeenCalled()
            })

            test('rejects a channel id from another guild', async () => {
                const res = await patch({
                    modLogChannelId: '999999999999999999',
                })
                expect(res.status).toBe(400)
                expect(updateSettings()).not.toHaveBeenCalled()
            })

            test.each(['888888888888888888', '888888888888888889'])(
                'rejects forum or media channel %s as the mod-log channel',
                async (id) => {
                    const res = await patch({ modLogChannelId: id })
                    expect(res.status).toBe(400)
                    expect(updateSettings()).not.toHaveBeenCalled()
                },
            )

            test('accepts an announcement channel as the mod-log channel', async () => {
                updateSettings().mockResolvedValue({} as any)
                const res = await patch({
                    modLogChannelId: '888888888888888887',
                })
                expect(res.status).toBe(200)
            })

            test('rejects a role id from another guild', async () => {
                const res = await patch({ modRoleIds: ['999999999999999999'] })
                expect(res.status).toBe(400)
                expect(updateSettings()).not.toHaveBeenCalled()
            })

            test('rejects the guild id (@everyone) as a mod role', async () => {
                const res = await patch({ modRoleIds: ['111111111111111111'] })
                expect(res.status).toBe(400)
                expect(updateSettings()).not.toHaveBeenCalled()
            })

            test('rejects the guild id as the mute role', async () => {
                const res = await patch({ muteRoleId: '111111111111111111' })
                expect(res.status).toBe(400)
                expect(mockGetFullGuildRoles).not.toHaveBeenCalled()
            })

            test('rejects one unknown id among valid mod roles', async () => {
                const res = await patch({
                    modRoleIds: ['777777777777777777', '999999999999999999'],
                })
                expect(res.status).toBe(400)
                expect(updateSettings()).not.toHaveBeenCalled()
            })

            test('makes no lookups for a partial update without ids', async () => {
                updateSettings().mockResolvedValue({} as any)
                const res = await patch({ autoModEnabled: false })
                expect(res.status).toBe(200)
                expect(mockGetTextChannels).not.toHaveBeenCalled()
                expect(mockGetFullGuildRoles).not.toHaveBeenCalled()
            })

            test('allows clearing ids with null without any lookup', async () => {
                updateSettings().mockResolvedValue({} as any)
                const res = await patch({
                    modLogChannelId: null,
                    muteRoleId: null,
                })
                expect(res.status).toBe(200)
                expect(mockGetTextChannels).not.toHaveBeenCalled()
                expect(mockGetFullGuildRoles).not.toHaveBeenCalled()
            })

            test('returns 502 when the role lookup throws', async () => {
                mockGetFullGuildRoles.mockRejectedValue(
                    new Error('boom secret'),
                )
                const res = await patch({ muteRoleId: '666666666666666666' })
                expect(res.status).toBe(502)
                expect(JSON.stringify(res.body)).not.toMatch(/boom/)
                expect(updateSettings()).not.toHaveBeenCalled()
            })

            test('returns 503 when the channel lookup yields nothing', async () => {
                mockGetTextChannels.mockResolvedValue([])
                const res = await patch({
                    modLogChannelId: '555555555555555555',
                })
                expect(res.status).toBe(503)
                expect(updateSettings()).not.toHaveBeenCalled()
            })
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .patch('/api/guilds/111111111111111111/moderation/settings')
                .send({ autoModEnabled: false })
                .expect(401)

            expect(response.body).toEqual({ error: 'Not authenticated' })
        })

        test('should return 500 on service error', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.updateSettings.mockRejectedValue(
                new Error('Service error'),
            )

            const response = await request(app)
                .patch('/api/guilds/111111111111111111/moderation/settings')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ autoModEnabled: false })
                .expect(500)

            expect(response.body).toEqual({
                error: 'Internal server error',
            })
        })
    })

    describe('GET /api/guilds/:guildId/moderation/stats', () => {
        test('should return moderation stats', async () => {
            setupAuth()

            const mockStats = {
                totalCases: 42,
                activeCases: 5,
                casesByAction: {
                    ban: 10,
                    kick: 15,
                    warn: 17,
                },
            }

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getStats.mockResolvedValue(partial(mockStats))

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/stats')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual(mockStats)
            expect(mockModerationService.getStats).toHaveBeenCalledWith(
                '111111111111111111',
            )
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/stats')
                .expect(401)

            expect(response.body).toEqual({ error: 'Not authenticated' })
        })

        test('should return 500 on service error', async () => {
            setupAuth()

            const mockModerationService = moderationService as jest.Mocked<
                typeof moderationService
            >
            mockModerationService.getStats.mockRejectedValue(
                new Error('Service error'),
            )

            const response = await request(app)
                .get('/api/guilds/111111111111111111/moderation/stats')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(500)

            expect(response.body).toEqual({
                error: 'Internal server error',
            })
        })
    })
})
