import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { setupLevelsRoutes } from '../../../src/routes/levels'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { requireAuth } from '../../../src/middleware/auth'
import { requireGuildModuleAccess } from '../../../src/middleware/guildAccess'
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

const mockAddReward = jest.fn<AsyncMockFn>()
const mockUpsertConfig = jest.fn<AsyncMockFn>()
const mockGetConfig = jest.fn<AsyncMockFn>()
jest.mock('@lucky/shared/services', () => ({
    levelService: {
        getConfig: (...a: any[]) => mockGetConfig(...a),
        addReward: (...a: any[]) => mockAddReward(...a),
        upsertConfig: (...a: any[]) => mockUpsertConfig(...a),
    },
}))

const mockGetGuildTextChannelOptions = jest.fn<AsyncMockFn>()
const mockGetFullGuildRoles = jest.fn<AsyncMockFn>()
const mockGetBotHighestRolePosition = jest.fn<AsyncMockFn>()
jest.mock('../../../src/services/GuildService', () => ({
    guildService: {
        getGuildTextChannelOptions: (...a: any[]) =>
            mockGetGuildTextChannelOptions(...a),
        getFullGuildRoles: (...a: any[]) => mockGetFullGuildRoles(...a),
        getBotHighestRolePosition: (...a: any[]) =>
            mockGetBotHighestRolePosition(...a),
    },
}))

const GUILD_ID = '111111111111111111'
const CHANNEL_ID = '222222222222222222'
const PLAIN_ROLE = '333333333333333333'
const ADMIN_ROLE = '444444444444444444'
const REQUESTER_ROLE = '555555555555555555'
const MANAGE_ROLES = String(0x10000000)
const MANAGE_GUILD = String(0x20)
const cookie = ['sessionId=valid_session_id']

const role = (id: string, position: number, permissions = '0') => ({
    id,
    name: `role-${id}`,
    color: 0,
    hoist: false,
    mentionable: false,
    permissions,
    position,
    managed: false,
})

describe('Levels routes', () => {
    let app: express.Express

    function asMember(overrides: Record<string, unknown>) {
        jest.mocked(guildAccessService.resolveGuildContext).mockResolvedValue({
            ...MOCK_GUILD_CONTEXT,
            owner: false,
            roleIds: [REQUESTER_ROLE],
            ...overrides,
        } as any)
    }

    beforeEach(() => {
        jest.clearAllMocks()
        app = express()
        app.use(express.json())
        setupSessionMiddleware(app)
        // Mirrors the `/levels` guildGuardConfigs entry in routes/index.ts.
        app.use(
            '/api/guilds/:guildId/levels',
            requireAuth,
            requireGuildModuleAccess('settings'),
        )
        setupLevelsRoutes(app)
        app.use(errorHandler)
        jest.mocked(sessionService.getSession).mockResolvedValue(
            MOCK_SESSION_DATA as any,
        )
        jest.mocked(guildAccessService.hasAccess).mockReturnValue(true)
        asMember({ permissions: MANAGE_ROLES })
        mockGetGuildTextChannelOptions.mockResolvedValue([
            { id: CHANNEL_ID, name: 'general' },
        ])
        mockGetFullGuildRoles.mockResolvedValue([
            role(PLAIN_ROLE, 1),
            role(ADMIN_ROLE, 2, '8'),
            role(REQUESTER_ROLE, 5),
        ])
        mockGetBotHighestRolePosition.mockResolvedValue(10)
        mockAddReward.mockResolvedValue({ level: 5, roleId: PLAIN_ROLE })
        mockUpsertConfig.mockResolvedValue({})
        mockGetConfig.mockResolvedValue(null)
    })

    const addReward = (roleId: string) =>
        request(app)
            .post(`/api/guilds/${GUILD_ID}/levels/rewards`)
            .set('Cookie', cookie)
            .send({ level: 5, roleId })

    test('adds a reward role the requester can grant', async () => {
        const res = await addReward(PLAIN_ROLE)
        expect(res.status).toBe(201)
        expect(mockAddReward).toHaveBeenCalledWith(GUILD_ID, 5, PLAIN_ROLE)
    })

    test('refuses a reward role carrying permissions the requester lacks', async () => {
        const res = await addReward(ADMIN_ROLE)
        expect(res.status).toBe(403)
        expect(mockAddReward).not.toHaveBeenCalled()
    })

    test('refuses a reward role from outside the server', async () => {
        const res = await addReward('666666666666666666')
        expect(res.status).toBe(400)
        expect(mockAddReward).not.toHaveBeenCalled()
    })

    test('requires Manage Roles to set a reward role', async () => {
        asMember({ permissions: MANAGE_GUILD })
        const res = await addReward(PLAIN_ROLE)
        expect(res.status).toBe(403)
        expect(mockAddReward).not.toHaveBeenCalled()
    })

    test('refuses an announce channel from another server', async () => {
        const res = await request(app)
            .patch(`/api/guilds/${GUILD_ID}/levels/config`)
            .set('Cookie', cookie)
            .send({ announceChannel: '999999999999999999' })
        expect(res.status).toBe(400)
        expect(mockUpsertConfig).not.toHaveBeenCalled()
    })

    test('accepts an announce channel of this server, or clearing it', async () => {
        for (const announceChannel of [CHANNEL_ID, null]) {
            const res = await request(app)
                .patch(`/api/guilds/${GUILD_ID}/levels/config`)
                .set('Cookie', cookie)
                .send({ announceChannel })
            expect(res.status).toBe(200)
        }
        expect(mockUpsertConfig).toHaveBeenCalledTimes(2)
    })

    test('keeps saving when the stored announce channel is gone', async () => {
        mockGetConfig.mockResolvedValue({
            announceChannel: '999999999999999999',
        })
        const res = await request(app)
            .patch(`/api/guilds/${GUILD_ID}/levels/config`)
            .set('Cookie', cookie)
            .send({ announceChannel: '999999999999999999', enabled: true })
        expect(res.status).toBe(200)
        expect(mockUpsertConfig).toHaveBeenCalled()
    })
})
