import { describe, test, expect, jest, beforeEach } from '@jest/globals'
import express from 'express'
import request from 'supertest'

const mockInfoLog = jest.fn()
const mockLogAndSwallow = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => mockInfoLog(...args),
}))

jest.mock('@lucky/shared/utils/error', () => ({
    logAndSwallow: (...args: unknown[]) => mockLogAndSwallow(...args),
}))

jest.mock('../../../src/middleware/rateLimit', () => ({
    apiLimiter: (_req: unknown, _res: unknown, next: () => void) => next(),
}))

import { SUPPORT_SERVER_INVITE_URL } from '@lucky/shared/constants'
import { setupCommunityRoute } from '../../../src/routes/community'

function buildApp() {
    const app = express()
    setupCommunityRoute(app)
    return app
}

describe('GET /community', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockInfoLog.mockReset()
    })

    test('redirects to the support server invite', async () => {
        const res = await request(buildApp()).get('/community')
        expect(res.status).toBe(302)
        expect(res.headers.location).toBe(SUPPORT_SERVER_INVITE_URL)
    })

    test('logs the click with where it came from', async () => {
        await request(buildApp()).get(
            '/community?utm_source=bot&utm_medium=help',
        )
        expect(mockInfoLog).toHaveBeenCalledWith({
            message: '[community] click',
            data: { utm_source: 'bot', utm_medium: 'help' },
        })
    })

    test('keeps the first value of a repeated key and caps its length', async () => {
        const long = 'x'.repeat(300)
        await request(buildApp()).get(
            `/community?utm_source=${long}&utm_source=other`,
        )
        const call = mockInfoLog.mock.calls[0][0] as {
            data: { utm_source: string }
        }
        expect(call.data.utm_source).toBe('x'.repeat(100))
    })

    test('still redirects when logging throws', async () => {
        mockInfoLog.mockImplementation(() => {
            throw new Error('sink down')
        })
        const res = await request(buildApp()).get('/community')
        expect(res.status).toBe(302)
        expect(mockLogAndSwallow).toHaveBeenCalled()
    })
})
