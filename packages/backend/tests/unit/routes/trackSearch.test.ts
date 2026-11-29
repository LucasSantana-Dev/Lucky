import { describe, test, expect, jest } from '@jest/globals'
import type { Express } from 'express'
import { setupTrackSearchRoutes } from '../../../src/routes/trackSearch'
import { suggestTracks } from '../../../src/services/trackSearch'
import {
    createMockRequest,
    createMockResponse,
    createMockNext,
} from '../../fixtures/test-helpers'

jest.mock('../../../src/services/trackSearch', () => ({
    suggestTracks: jest.fn(),
}))
jest.mock('../../../src/middleware/rateLimit', () => ({
    apiLimiter: jest.fn(),
}))
jest.mock('../../../src/middleware/auth', () => ({
    requireAuth: jest.fn(),
}))

describe('GET /api/music/search', () => {
    test('answers with the suggested tracks', async () => {
        const get = jest.fn()
        setupTrackSearchRoutes({ get } as unknown as Express)
        expect(get.mock.calls[0]?.[0]).toBe('/api/music/search')

        const tracks = [
            { title: 'Song', url: 'https://open.spotify.com/track/1' },
        ]
        jest.mocked(suggestTracks).mockResolvedValue(tracks as never)
        const handler = get.mock.calls[0]?.at(-1) as (
            ...args: unknown[]
        ) => Promise<void>
        const res = createMockResponse()
        await handler(
            createMockRequest({ query: { q: 'song' } }),
            res,
            createMockNext(),
        )

        expect(suggestTracks).toHaveBeenCalledWith('song')
        expect(res.json).toHaveBeenCalledWith({ tracks })
    })
})
