import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    jest,
} from '@jest/globals'

const warnLogMock = jest.fn<(...a: any[]) => void>()
const infoLogMock = jest.fn<(...a: any[]) => void>()

jest.mock('../general/log', () => ({
    warnLog: (...a: unknown[]) => warnLogMock(...a),
    infoLog: (...a: unknown[]) => infoLogMock(...a),
    errorLog: jest.fn(),
}))

import {
    GATE_HEADER,
    LOW_PRIORITY_CAP,
    WINDOW_CAP,
    awaitSpotifyBlockHydration,
    installSpotifyGate,
    isGateResponse,
    isSpotifyBlocked,
    logSpotifyUsage,
    resetSpotifyGateForTests,
    retryAfterMs,
    spotifyBlockRemainingSeconds,
    spotifyEndpointOf,
    withLowSpotifyPriority,
} from './spotifyGate'

const SEARCH =
    'https://api.spotify.com/v1/search?q=beauty%20and%20a%20beat&type=track'
const ARTIST = 'https://api.spotify.com/v1/artists/4uLU6hMCjMI75M1A2tKUQC'

const redisGet = jest.fn<(key: string) => Promise<string | null>>()
const redisSet =
    jest.fn<(key: string, value: string, ttl?: number) => Promise<boolean>>()
const network = jest.fn<typeof fetch>()
const realFetch = globalThis.fetch

function tooMany(retryAfter?: string, body: unknown = {}) {
    return new Response(JSON.stringify(body), {
        status: 429,
        headers: retryAfter ? { 'retry-after': retryAfter } : {},
    })
}

beforeEach(() => {
    jest.clearAllMocks()
    redisGet.mockReset().mockResolvedValue(null)
    redisSet.mockReset().mockResolvedValue(true)
    network.mockReset().mockImplementation(async () => new Response('{}'))
    globalThis.fetch = network
    resetSpotifyGateForTests(async () => ({
        get: (key) => redisGet(key),
        set: (key, value, ttl) => redisSet(key, value, ttl),
    }))
    installSpotifyGate('bot')
})

afterEach(() => {
    resetSpotifyGateForTests()
    globalThis.fetch = realFetch
    jest.useRealTimers()
})

describe('Spotify gate block', () => {
    it('leaves requests to other hosts alone', async () => {
        network.mockResolvedValueOnce(tooMany('3600'))
        await fetch('https://ws.audioscrobbler.com/2.0/')
        expect(isSpotifyBlocked()).toBe(false)
        expect(network).toHaveBeenCalledTimes(1)
    })

    it('answers locally until Retry-After passes after a 429', async () => {
        jest.useFakeTimers({ now: 0 })
        network.mockResolvedValueOnce(tooMany('600'))

        expect((await fetch(SEARCH)).status).toBe(429)
        const local = await fetch(ARTIST)

        expect(network).toHaveBeenCalledTimes(1)
        expect(local.status).toBe(429)
        expect(isGateResponse(local)).toBe(true)
        expect(local.headers.get(GATE_HEADER)).toBe('blocked')
        expect(spotifyBlockRemainingSeconds()).toBe(600)

        jest.setSystemTime(600_001)
        await fetch(ARTIST)
        expect(network).toHaveBeenCalledTimes(2)
    })

    it('logs the block once with the quota reason and what was spent', async () => {
        network.mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(
            tooMany('86100', {
                error: { status: 429, message: 'x' },
                reason: 'QUOTA_EXCEEDED',
            }),
        )
        await fetch(ARTIST)
        await fetch(SEARCH)
        await fetch(SEARCH)

        const blocks = warnLogMock.mock.calls.filter((c) =>
            String(c[0].message).includes('answered 429'),
        )
        expect(blocks).toHaveLength(1)
        expect(blocks[0][0].data).toEqual(
            expect.objectContaining({
                process: 'bot',
                endpoint: '/v1/search?type=track',
                reason: 'QUOTA_EXCEEDED',
                retryAfter: '86100',
                callsThisHour: {
                    '/v1/artists/:id': 1,
                    '/v1/search?type=track': 1,
                },
            }),
        )
        expect(JSON.stringify(blocks)).not.toContain('beauty')
    })

    it('blocks 60 seconds when the 429 has no Retry-After', async () => {
        jest.useFakeTimers({ now: 0 })
        network.mockResolvedValueOnce(tooMany())
        await fetch(SEARCH)
        expect(spotifyBlockRemainingSeconds()).toBe(60)
    })

    it('stores the block in Redis with the remaining block as TTL, capped at 24 h', async () => {
        jest.useFakeTimers({ now: 0 })
        network.mockResolvedValueOnce(tooMany('1e20'))
        await fetch(SEARCH)
        await jest.advanceTimersByTimeAsync(0)
        expect(redisSet).toHaveBeenCalledWith(
            'spotify:blockedUntil',
            String(24 * 60 * 60_000),
            24 * 60 * 60,
        )
    })

    it('picks up a block another process stored, without a request', async () => {
        redisGet.mockResolvedValue(String(Date.now() + 120_000))
        resetSpotifyGateForTests(async () => ({
            get: (key) => redisGet(key),
            set: (key, value, ttl) => redisSet(key, value, ttl),
        }))
        installSpotifyGate('backend')

        const res = await fetch(SEARCH)
        expect(isGateResponse(res)).toBe(true)
        expect(network).not.toHaveBeenCalled()
    })

    it('reads Redis again after 30 s, so a later block elsewhere is seen', async () => {
        jest.useFakeTimers({ now: 1_000 })
        resetSpotifyGateForTests(async () => ({
            get: (key) => redisGet(key),
            set: (key, value, ttl) => redisSet(key, value, ttl),
        }))
        installSpotifyGate('bot')
        const blockReads = () =>
            redisGet.mock.calls.filter(
                ([key]) => key === 'spotify:blockedUntil',
            ).length
        await fetch(SEARCH)
        const reads = blockReads()

        redisGet.mockResolvedValue(String(200_000))
        jest.setSystemTime(31_001)
        const res = await fetch(SEARCH)
        expect(blockReads()).toBe(reads + 1)
        expect(isGateResponse(res)).toBe(true)
    })

    it('ignores a stored value outside the 24 h window', async () => {
        redisGet.mockResolvedValue(String(Date.now() + 48 * 60 * 60_000))
        await awaitSpotifyBlockHydration()
        expect(isSpotifyBlocked()).toBe(false)
    })

    it('searches normally when Redis fails on read or write', async () => {
        redisGet.mockRejectedValue(new Error('down'))
        redisSet.mockRejectedValue(new Error('down'))
        await fetch(SEARCH)
        expect(network).toHaveBeenCalledTimes(1)

        network.mockResolvedValueOnce(tooMany('60'))
        await fetch(SEARCH)
        expect(isSpotifyBlocked()).toBe(true)
    })

    it('does not stall a request past 500 ms when Redis hangs', async () => {
        jest.useFakeTimers({ now: 0 })
        redisGet.mockReturnValue(new Promise(() => {}))
        resetSpotifyGateForTests(async () => ({
            get: (key) => redisGet(key),
            set: (key, value, ttl) => redisSet(key, value, ttl),
        }))
        installSpotifyGate('bot')

        const pending = fetch(SEARCH)
        await jest.advanceTimersByTimeAsync(500)
        await pending
        expect(network).toHaveBeenCalledTimes(1)
    })
})

describe('Spotify gate budget', () => {
    it(`allows ${WINDOW_CAP} requests per 30 s, then answers locally`, async () => {
        jest.useFakeTimers({ now: 0 })
        for (let i = 0; i < WINDOW_CAP; i++) await fetch(SEARCH)
        const refused = await fetch(SEARCH)

        expect(network).toHaveBeenCalledTimes(WINDOW_CAP)
        expect(refused.headers.get(GATE_HEADER)).toBe('budget')
        expect(refused.headers.get('retry-after')).toBe('30')
        // Room again once the window moves; a budget refusal is no block.
        expect(isSpotifyBlocked()).toBe(false)
        jest.setSystemTime(30_000)
        await fetch(SEARCH)
        expect(network).toHaveBeenCalledTimes(WINDOW_CAP + 1)
    })

    it('gives low priority calls less room than the rest', async () => {
        for (let i = 0; i < LOW_PRIORITY_CAP; i++) {
            await withLowSpotifyPriority(() => fetch(SEARCH))
        }
        const low = await withLowSpotifyPriority(() => fetch(SEARCH))
        const normal = await fetch(SEARCH)

        expect(isGateResponse(low)).toBe(true)
        expect(isGateResponse(normal)).toBe(false)
    })

    it('makes every call low priority in a process installed that way', async () => {
        resetSpotifyGateForTests(async () => ({
            get: async () => null,
            set: async () => true,
        }))
        installSpotifyGate('backend', { priority: 'low' })
        for (let i = 0; i < LOW_PRIORITY_CAP; i++) await fetch(SEARCH)
        expect(isGateResponse(await fetch(SEARCH))).toBe(true)
    })
})

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8' },
    })
}

describe('Spotify gate cache', () => {
    const stored = new Map<string, string>()

    beforeEach(() => {
        stored.clear()
        redisGet.mockImplementation(async (key) => stored.get(key) ?? null)
        redisSet.mockImplementation(async (key, value) => {
            stored.set(key, value)
            return true
        })
    })

    it('answers a repeated search from the cache without the network', async () => {
        network.mockImplementation(async () =>
            json({
                tracks: { items: [{ id: 'a', available_markets: ['BR'] }] },
            }),
        )
        const first = await (await fetch(SEARCH)).json()
        await new Promise((resolve) => setImmediate(resolve))
        const again = await fetch(
            'https://api.spotify.com/v1/search?type=track&q=Beauty%20And%20A%20%20Beat',
        )

        expect(network).toHaveBeenCalledTimes(1)
        expect(first).toEqual({
            tracks: { items: [{ id: 'a', available_markets: ['BR'] }] },
        })
        expect(await again.json()).toEqual({ tracks: { items: [{ id: 'a' }] } })
        expect(redisSet).toHaveBeenCalledWith(
            expect.stringMatching(/^spotify:resp:v1:/),
            expect.any(String),
            12 * 60 * 60,
        )
    })

    it('serves a cached answer while Spotify is blocked', async () => {
        network.mockResolvedValueOnce(json({ id: 'artist' }))
        await fetch(ARTIST)
        await new Promise((resolve) => setImmediate(resolve))
        network.mockResolvedValueOnce(tooMany('600'))
        await fetch(SEARCH)
        expect(isSpotifyBlocked()).toBe(true)

        const res = await fetch(ARTIST)
        expect(isGateResponse(res)).toBe(false)
        expect(await res.json()).toEqual({ id: 'artist' })
    })

    it('shares one network call between identical requests in flight', async () => {
        let answer: (r: Response) => void = () => {}
        network.mockImplementationOnce(
            () => new Promise<Response>((resolve) => (answer = resolve)),
        )
        const a = fetch(SEARCH)
        const b = fetch(SEARCH)
        await new Promise((resolve) => setImmediate(resolve))
        answer(json({ ok: 1 }))

        expect(await (await a).json()).toEqual({ ok: 1 })
        expect(await (await b).json()).toEqual({ ok: 1 })
        expect(network).toHaveBeenCalledTimes(1)
    })

    it('lets waiters go after 5 s and gives the key to the next request', async () => {
        jest.useFakeTimers({ now: 0 })
        const answers: ((r: Response) => void)[] = []
        network.mockImplementation(
            () => new Promise<Response>((resolve) => answers.push(resolve)),
        )
        const leader = fetch(SEARCH)
        const waiter = fetch(SEARCH)
        await jest.advanceTimersByTimeAsync(5_000)
        // The waiter gave up and sent its own request.
        expect(network).toHaveBeenCalledTimes(2)
        const next = fetch(SEARCH)
        const another = fetch(SEARCH)
        await jest.advanceTimersByTimeAsync(0)
        // The next one leads a new flight that the one after it shares.
        expect(network).toHaveBeenCalledTimes(3)

        for (const answer of answers) answer(json({ ok: 1 }))
        await Promise.all([leader, waiter, next, another])
        expect(network).toHaveBeenCalledTimes(3)
    })

    it('never keeps errors, 429s or anything under /v1/me', async () => {
        network.mockResolvedValueOnce(json({ error: 'x' }, 500))
        await fetch(SEARCH)
        network.mockResolvedValueOnce(json({ items: [] }))
        await fetch('https://api.spotify.com/v1/me/top/artists')
        network.mockResolvedValueOnce(tooMany('1'))
        await fetch(SEARCH)
        await new Promise((resolve) => setImmediate(resolve))
        expect(network).toHaveBeenCalledTimes(3)
        expect(redisSet).not.toHaveBeenCalledWith(
            expect.stringMatching(/^spotify:resp:/),
            expect.anything(),
            expect.anything(),
        )
    })

    it('counts hits in the hourly summary', async () => {
        network.mockResolvedValue(json({ ok: 1 }))
        await fetch(SEARCH)
        await new Promise((resolve) => setImmediate(resolve))
        await fetch(SEARCH)
        logSpotifyUsage()
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    total: 1,
                    cacheHits: 1,
                    cacheMisses: 1,
                }),
            }),
        )
    })
})

describe('logSpotifyUsage', () => {
    it('logs the hour by endpoint with refusals, then starts over', async () => {
        await fetch(SEARCH)
        await fetch(ARTIST)
        await fetch(ARTIST)
        network.mockResolvedValueOnce(tooMany('60'))
        await fetch(SEARCH)
        await fetch(SEARCH)

        logSpotifyUsage()
        expect(infoLogMock).toHaveBeenCalledWith({
            message: 'Spotify API usage in the last hour',
            data: {
                process: 'bot',
                total: 4,
                byEndpoint: {
                    '/v1/artists/:id': 2,
                    '/v1/search?type=track': 2,
                },
                refusedBlocked: 1,
                refusedBudget: 0,
                cacheHits: 0,
                cacheShared: 0,
                cacheMisses: 5,
            },
        })

        infoLogMock.mockClear()
        logSpotifyUsage()
        expect(infoLogMock).not.toHaveBeenCalled()
    })
})

describe('helpers', () => {
    it('folds ids and keeps only the search type', () => {
        expect(
            spotifyEndpointOf(
                new URL(
                    'https://api.spotify.com/v1/artists/4uLU6hMCjMI75M1A2tKUQC/top-tracks?market=US',
                ),
            ),
        ).toBe('/v1/artists/:id/top-tracks')
        expect(spotifyEndpointOf(new URL(SEARCH))).toBe('/v1/search?type=track')
    })

    it('reads Retry-After as seconds or an HTTP date', () => {
        expect(retryAfterMs('120', 0)).toBe(120_000)
        expect(retryAfterMs(new Date(90_000).toUTCString(), 0)).toBe(90_000)
        expect(retryAfterMs('soon', 0)).toBe(60_000)
        expect(retryAfterMs('1e20', 0)).toBe(24 * 60 * 60_000)
    })
})
