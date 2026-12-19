import { beforeEach, describe, expect, it, jest } from '@jest/globals'

const errorLogMock = jest.fn<(...a: any[]) => void>()

jest.mock('../general/log', () => ({
    errorLog: (...a: unknown[]) => errorLogMock(...a),
}))

import {
    HOT_KEY_HITS,
    HOT_KEY_WINDOW_MS,
    noteCacheHit,
    resetHotCacheKeysForTests,
} from './hotCacheKeys'

const url = new URL(
    'https://api.spotify.com/v1/search/?q=She%20Lit%20a%20Fire%20Lord%20Huron&type=track&limit=10',
)

function hit(times: number, key = 'k', at = 1_000): boolean[] {
    return Array.from({ length: times }, () => noteCacheHit(key, url, at))
}

describe('noteCacheHit', () => {
    beforeEach(() => {
        errorLogMock.mockClear()
        resetHotCacheKeysForTests()
    })

    it('stays quiet while a key is read at a listener pace', () => {
        expect(hit(HOT_KEY_HITS).some(Boolean)).toBe(false)
        expect(errorLogMock).not.toHaveBeenCalled()
    })

    it('logs the query and a stack once when a key is read in a loop', () => {
        const flags = hit(HOT_KEY_HITS * 5)
        expect(flags.filter(Boolean)).toHaveLength(1)
        expect(errorLogMock).toHaveBeenCalledTimes(1)
        const [params] = errorLogMock.mock.calls[0] as [
            { data: { query: string; hits: number }; error: Error },
        ]
        expect(params.data.query).toBe('She Lit a Fire Lord Huron')
        expect(params.data.hits).toBe(HOT_KEY_HITS + 1)
        expect(params.error.stack).toMatch(/noteCacheHit/)
    })

    it('starts the count over in a new window', () => {
        hit(HOT_KEY_HITS, 'k', 1_000)
        hit(HOT_KEY_HITS, 'k', 1_000 + HOT_KEY_WINDOW_MS)
        expect(errorLogMock).not.toHaveBeenCalled()
    })

    it('reports a key that stays hot at most once an hour', () => {
        hit(HOT_KEY_HITS + 1, 'k', 1_000)
        hit(HOT_KEY_HITS + 1, 'k', 1_000 + HOT_KEY_WINDOW_MS)
        expect(errorLogMock).toHaveBeenCalledTimes(1)
        hit(HOT_KEY_HITS + 1, 'k', 1_000 + 61 * 60_000)
        expect(errorLogMock).toHaveBeenCalledTimes(2)
    })

    it('counts each key on its own', () => {
        hit(HOT_KEY_HITS, 'a')
        hit(HOT_KEY_HITS, 'b')
        expect(errorLogMock).not.toHaveBeenCalled()
    })
})
