import { describe, test, expect, jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'

const getPublicLiveStats = jest.fn<() => Promise<unknown>>()
jest.mock('../../../src/services/publicLiveStats', () => ({
    getPublicLiveStats: () => getPublicLiveStats(),
}))

import { setupStatsRoutes } from '../../../src/routes/stats'

describe('GET /api/stats/live', () => {
    test('returns the public stats with a one-minute public cache', async () => {
        getPublicLiveStats.mockResolvedValue({ live: true, servers: 3 })
        const app = express()
        setupStatsRoutes(app)

        const res = await request(app).get('/api/stats/live').expect(200)

        expect(res.body).toEqual({ live: true, servers: 3 })
        expect(res.headers['cache-control']).toContain('max-age=60')
    })
})
