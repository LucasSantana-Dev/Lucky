import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'
import { featureToggleService } from '@lucky/shared/services'
import {
    isManagementSuitePath,
    setupManagementSuiteGate,
} from '../../../src/routes/managementSuiteGate'

const isEnabledGlobal =
    featureToggleService.isEnabledGlobal as unknown as jest.Mock<
        (name: string) => Promise<boolean>
    >

function buildApp() {
    const app = express()
    setupManagementSuiteGate(app)
    app.use((_req, res) => {
        res.status(200).json({ ok: true })
    })
    return app
}

describe('isManagementSuitePath', () => {
    test.each([
        '/api/guilds/123/moderation/cases',
        '/api/guilds/123/automod/settings',
        '/api/guilds/123/logs',
        '/api/guilds/123/automessages/9/toggle',
        '/api/guilds/123/embeds',
        '/api/guilds/123/reaction-roles',
        '/api/guilds/123/roles/manage',
        '/api/guilds/123/role-groups/1/roles',
        '/api/guilds/123/twitch/notifications',
        '/api/guilds/123/levels/leaderboard',
        '/api/guilds/123/batch-jobs',
        '/api/guilds/123/automation/status',
        '/api/twitch/status',
        '/api/guilds/123/Moderation/cases',
        '/API/guilds/123/automod',
        '/api//guilds/123//logs',
    ])('%s is a management route', (path) => {
        expect(isManagementSuitePath(path)).toBe(true)
    })

    test.each([
        '/api/guilds/123/music/state',
        '/api/guilds/123/settings',
        '/api/guilds/123/channels',
        '/api/guilds/123/rbac',
        '/api/guilds/123/me',
        '/api/guilds/123/threads/some-guide',
        '/api/guilds/123/logsearch',
        '/api/guilds',
        '/api/lastfm/status',
        '/api/health',
    ])('%s is not a management route', (path) => {
        expect(isManagementSuitePath(path)).toBe(false)
    })
})

describe('setupManagementSuiteGate', () => {
    beforeEach(() => {
        isEnabledGlobal.mockReset()
    })

    test('answers 404 on a management route while the flag is off', async () => {
        isEnabledGlobal.mockResolvedValue(false)
        const res = await request(buildApp()).get(
            '/api/guilds/123/moderation/cases',
        )
        expect(res.status).toBe(404)
        expect(isEnabledGlobal).toHaveBeenCalledWith('MANAGEMENT_SUITE')
    })

    test('lets a management route through while the flag is on', async () => {
        isEnabledGlobal.mockResolvedValue(true)
        const res = await request(buildApp()).get(
            '/api/guilds/123/levels/config',
        )
        expect(res.status).toBe(200)
    })

    test('treats an unreadable flag as off', async () => {
        isEnabledGlobal.mockRejectedValue(new Error('db down'))
        const res = await request(buildApp()).get('/api/twitch/status')
        expect(res.status).toBe(404)
    })

    test('never reads the flag for other routes', async () => {
        const res = await request(buildApp()).get('/api/guilds/123/music/state')
        expect(res.status).toBe(200)
        expect(isEnabledGlobal).not.toHaveBeenCalled()
    })
})
