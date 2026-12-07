import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { setupToggleRoutes } from '../../../src/routes/toggles'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { requireAuth } from '../../../src/middleware/auth'
import { requireAdmin } from '../../../src/middleware/requireAdmin'
import { sessionService } from '../../../src/services/SessionService'
import { getFeatureToggleConfig } from '@lucky/shared/config'
import { MOCK_SESSION_DATA } from '../../fixtures/mock-data'
import type { AsyncMockFn } from '../../fixtures/mock-types'

jest.mock('../../../src/services/SessionService', () => ({
    sessionService: {
        getSession: jest.fn(),
    },
}))

jest.mock('../../../src/middleware/requireAdmin', () => ({
    isDeveloperUser: (userId?: string) => userId === '123456789',
    requireAdmin: jest.requireActual<
        typeof import('../../../src/middleware/requireAdmin')
    >('../../../src/middleware/requireAdmin').requireAdmin,
}))

const mockSetGuildFeatureToggle = jest
    .fn<AsyncMockFn>()
    .mockResolvedValue(undefined)
const mockSetGlobalFeatureToggle = jest
    .fn<AsyncMockFn>()
    .mockResolvedValue(undefined)

jest.mock('@lucky/shared/services', () => ({
    featureToggleService: {
        getAllToggles: jest.fn(),
        getGlobalToggleProvider: jest.fn(),
        getGlobalToggleStatus: jest.fn(),
        isEnabledGlobal: jest.fn(),
        getGlobalStatesStrict: jest.fn(),
        isEnabledForGuild: jest.fn(),
        setGuildFeatureToggle: (...args: any[]) =>
            mockSetGuildFeatureToggle(...args),
        setGlobalFeatureToggle: (...args: any[]) =>
            mockSetGlobalFeatureToggle(...args),
    },
}))

jest.mock('@lucky/shared/config', () => ({
    getFeatureToggleConfig: jest.fn(() => ({
        COLLABORATIVE_PLAYLIST: {
            name: 'COLLABORATIVE_PLAYLIST',
            description: 'Autoplay feature',
            enabled: true,
            category: 'music',
            appliesOn: 'immediately',
        },
        LYRICS: {
            name: 'LYRICS',
            description: 'Lyrics feature',
            enabled: false,
            category: 'music',
            appliesOn: 'immediately',
        },
    })),
}))

describe('Toggles Routes Integration', () => {
    let app: express.Express
    let featureToggleService: any

    beforeEach(async () => {
        app = express()
        app.use(express.json())
        setupSessionMiddleware(app)
        app.use('/api/toggles/global', requireAuth, requireAdmin)
        setupToggleRoutes(app)
        app.use(errorHandler)
        jest.clearAllMocks()

        const mockGetFeatureToggleConfig =
            getFeatureToggleConfig as jest.MockedFunction<
                typeof getFeatureToggleConfig
            >
        mockGetFeatureToggleConfig.mockReturnValue({
            COLLABORATIVE_PLAYLIST: {
                name: 'COLLABORATIVE_PLAYLIST',
                description: 'Autoplay feature',
                enabled: true,
                category: 'music',
                appliesOn: 'immediately',
            },
            LYRICS: {
                name: 'LYRICS',
                description: 'Lyrics feature',
                enabled: false,
                category: 'music',
                appliesOn: 'immediately',
            },
        } as unknown as ReturnType<typeof getFeatureToggleConfig>)

        const sharedServices = await import('@lucky/shared/services')
        featureToggleService = sharedServices.featureToggleService
        featureToggleService.getGlobalToggleProvider.mockReturnValue('database')
        featureToggleService.getGlobalStatesStrict.mockResolvedValue({})
        featureToggleService.getGlobalToggleStatus.mockResolvedValue({
            enabled: true,
            provider: 'database',
            writable: false,
        })
    })

    describe('GET /api/toggles/global', () => {
        test('should return global toggles for developer', async () => {
            const developerSession = {
                ...MOCK_SESSION_DATA,
                userId: '123456789',
            }

            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(developerSession)

            const mockToggles = new Map([
                ['COLLABORATIVE_PLAYLIST', { name: 'COLLABORATIVE_PLAYLIST' }],
                ['LYRICS', { name: 'LYRICS' }],
            ])

            const mockFeatureToggleService =
                featureToggleService as jest.Mocked<typeof featureToggleService>
            mockFeatureToggleService.getAllToggles.mockReturnValue(mockToggles)
            mockFeatureToggleService.isEnabledGlobal.mockResolvedValue(true)

            const response = await request(app)
                .get('/api/toggles/global')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toHaveProperty('toggles')
            expect(response.body).toHaveProperty('provider', 'database')
            expect(response.body).toHaveProperty('writable', true)
            expect(response.body).toHaveProperty('sources')
            expect(mockFeatureToggleService.getAllToggles).toHaveBeenCalled()
            expect(
                mockFeatureToggleService.getGlobalToggleStatus,
            ).toHaveBeenCalledWith('COLLABORATIVE_PLAYLIST')
        })

        test('should return 403 for non-developer', async () => {
            const nonDeveloperSession = {
                ...MOCK_SESSION_DATA,
                userId: '999999999',
            }

            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(nonDeveloperSession)

            const response = await request(app)
                .get('/api/toggles/global')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(403)

            expect(response.body).toEqual({
                error: 'Admin access required',
            })
        })

        test('sends no state when the flags cannot be read', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)
            featureToggleService.getGlobalStatesStrict.mockRejectedValue(
                new Error('db down'),
            )

            const response = await request(app)
                .get('/api/features')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body.features).toEqual([
                {
                    name: 'COLLABORATIVE_PLAYLIST',
                    description: 'Autoplay feature',
                    category: 'music',
                    appliesOn: 'immediately',
                    defaultEnabled: true,
                },
                {
                    name: 'LYRICS',
                    description: 'Lyrics feature',
                    category: 'music',
                    appliesOn: 'immediately',
                    defaultEnabled: false,
                },
            ])
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app)
                .get('/api/toggles/global')
                .expect(401)

            expect(response.body).toEqual({
                error: 'Not authenticated',
            })
        })
    })

    describe('GET /api/toggles/global/:name', () => {
        test('should return toggle state for developer', async () => {
            const developerSession = {
                ...MOCK_SESSION_DATA,
                userId: '123456789',
            }

            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(developerSession)

            const mockToggles = new Map([
                ['COLLABORATIVE_PLAYLIST', { name: 'COLLABORATIVE_PLAYLIST' }],
            ])

            const mockFeatureToggleService =
                featureToggleService as jest.Mocked<typeof featureToggleService>
            mockFeatureToggleService.getAllToggles.mockReturnValue(mockToggles)
            mockFeatureToggleService.isEnabledGlobal.mockResolvedValue(true)

            const response = await request(app)
                .get('/api/toggles/global/COLLABORATIVE_PLAYLIST')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toEqual({
                name: 'COLLABORATIVE_PLAYLIST',
                enabled: true,
                provider: 'database',
                writable: false,
            })
        })

        test('should return 400 for invalid toggle name', async () => {
            const developerSession = {
                ...MOCK_SESSION_DATA,
                userId: '123456789',
            }

            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(developerSession)

            const mockToggles = new Map()

            const mockFeatureToggleService =
                featureToggleService as jest.Mocked<typeof featureToggleService>
            mockFeatureToggleService.getAllToggles.mockReturnValue(mockToggles)

            const response = await request(app)
                .get('/api/toggles/global/INVALID_TOGGLE')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(400)

            expect(response.body).toEqual({ error: 'Invalid toggle name' })
        })
    })

    describe('POST /api/toggles/global/:name', () => {
        test('should return 400 for invalid toggle name', async () => {
            const developerSession = {
                ...MOCK_SESSION_DATA,
                userId: '123456789',
            }

            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(developerSession)

            const mockToggles = new Map()

            const mockFeatureToggleService =
                featureToggleService as jest.Mocked<typeof featureToggleService>
            mockFeatureToggleService.getAllToggles.mockReturnValue(mockToggles)

            const response = await request(app)
                .post('/api/toggles/global/INVALID_TOGGLE')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ enabled: true })
                .expect(400)

            expect(response.body).toEqual({ error: 'Invalid toggle name' })
        })

        test('should write global toggle to database and return success', async () => {
            const developerSession = {
                ...MOCK_SESSION_DATA,
                userId: '123456789',
            }

            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(developerSession)

            const mockToggles = new Map([
                ['COLLABORATIVE_PLAYLIST', { name: 'COLLABORATIVE_PLAYLIST' }],
            ])

            const mockFeatureToggleService =
                featureToggleService as jest.Mocked<typeof featureToggleService>
            mockFeatureToggleService.getAllToggles.mockReturnValue(mockToggles)

            const response = await request(app)
                .post('/api/toggles/global/COLLABORATIVE_PLAYLIST')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({ enabled: true })
                .expect(200)

            expect(response.body).toEqual({
                success: true,
                name: 'COLLABORATIVE_PLAYLIST',
                enabled: true,
            })
            expect(mockSetGlobalFeatureToggle).toHaveBeenCalledWith(
                'COLLABORATIVE_PLAYLIST',
                true,
            )
        })

        test('should return 400 when enabled is missing', async () => {
            const developerSession = {
                ...MOCK_SESSION_DATA,
                userId: '123456789',
            }

            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(developerSession)

            const response = await request(app)
                .post('/api/toggles/global/COLLABORATIVE_PLAYLIST')
                .set('Cookie', ['sessionId=valid_session_id'])
                .send({})
                .expect(400)

            expect(response.body).toEqual({
                error: 'Validation failed',
                errors: [
                    {
                        field: 'enabled',
                        message: expect.stringContaining('boolean'),
                    },
                ],
            })
        })
    })

    describe('GET /api/features', () => {
        test('should return feature list', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)

            const response = await request(app)
                .get('/api/features')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body).toHaveProperty('features')
            expect(Array.isArray(response.body.features)).toBe(true)
        })

        test('reports the global state of each flag', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(MOCK_SESSION_DATA)
            featureToggleService.getGlobalStatesStrict.mockResolvedValue({
                COLLABORATIVE_PLAYLIST: true,
                LYRICS: false,
            })

            const response = await request(app)
                .get('/api/features')
                .set('Cookie', ['sessionId=valid_session_id'])
                .expect(200)

            expect(response.body.features).toEqual([
                {
                    name: 'COLLABORATIVE_PLAYLIST',
                    description: 'Autoplay feature',
                    category: 'music',
                    appliesOn: 'immediately',
                    defaultEnabled: true,
                    enabled: true,
                },
                {
                    name: 'LYRICS',
                    description: 'Lyrics feature',
                    category: 'music',
                    appliesOn: 'immediately',
                    defaultEnabled: false,
                    enabled: false,
                },
            ])
        })

        test('should return 401 when not authenticated', async () => {
            const mockSessionService = sessionService as jest.Mocked<
                typeof sessionService
            >
            mockSessionService.getSession.mockResolvedValue(null)

            const response = await request(app).get('/api/features').expect(401)

            expect(response.body).toEqual({
                error: 'Not authenticated',
            })
        })
    })
})
