import {
    describe,
    test,
    expect,
    beforeEach,
    afterEach,
    jest,
} from '@jest/globals'

jest.mock('../../../src/utils/discordClientAccessor', () => ({
    getClient: jest.fn(() => null),
    getBotToken: jest.fn(() => 'bot-token'),
}))

jest.mock('../../../src/services/MetricsCache', () => ({
    metricsService: { clearCache: jest.fn(), getGuildMetrics: jest.fn() },
}))

import {
    fetchWithRateLimitRetry,
    guildBotStatusService,
} from '../../../src/services/GuildBotStatusService'
import { metricsService } from '../../../src/services/MetricsCache'

function jsonResponse(status: number, body: unknown): Response {
    const text = JSON.stringify(body)
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: new Headers(),
        text: async () => text,
        json: async () => body,
    } as unknown as Response
}

const rateLimited = (retryAfter: number) =>
    jsonResponse(429, {
        message: 'You are being rate limited.',
        retry_after: retryAfter,
        global: false,
    })

describe('fetchWithRateLimitRetry', () => {
    let mockFetch: jest.Mock<typeof fetch>

    beforeEach(() => {
        mockFetch = jest.fn<typeof fetch>()
        global.fetch = mockFetch as typeof fetch
    })

    test('waits out a short 429 and returns the retried answer', async () => {
        mockFetch
            .mockResolvedValueOnce(rateLimited(0.562))
            .mockResolvedValueOnce(jsonResponse(200, [{ id: '1' }]))
        const sleep = jest.fn(async (_ms: number) => {})

        const { response } = await fetchWithRateLimitRetry(
            'https://discord.test/guilds',
            {},
            sleep,
        )

        expect(response.status).toBe(200)
        expect(mockFetch).toHaveBeenCalledTimes(2)
        expect(sleep).toHaveBeenCalledWith(562)
    })

    test('gives up after two retries and hands back the 429 body', async () => {
        mockFetch.mockResolvedValue(rateLimited(0.1))
        const sleep = jest.fn(async (_ms: number) => {})

        const { response, body } = await fetchWithRateLimitRetry(
            'https://discord.test/guilds',
            {},
            sleep,
        )

        expect(response.status).toBe(429)
        expect(body).toContain('rate limited')
        expect(mockFetch).toHaveBeenCalledTimes(3)
        expect(sleep).toHaveBeenCalledTimes(2)
    })

    test('does not retry a 429 that names no delay', async () => {
        mockFetch.mockResolvedValue({
            ok: false,
            status: 429,
            headers: new Headers(),
            text: async () => 'rate limited',
        } as unknown as Response)
        const sleep = jest.fn(async (_ms: number) => {})

        const { response } = await fetchWithRateLimitRetry(
            'https://discord.test/guilds',
            {},
            sleep,
        )

        expect(response.status).toBe(429)
        expect(mockFetch).toHaveBeenCalledTimes(1)
        expect(sleep).not.toHaveBeenCalled()
    })

    test('uses the retry-after header when the body has no delay', async () => {
        mockFetch
            .mockResolvedValueOnce({
                ok: false,
                status: 429,
                headers: new Headers({ 'retry-after': '1' }),
                text: async () => '',
            } as unknown as Response)
            .mockResolvedValueOnce(jsonResponse(200, []))
        const sleep = jest.fn(async (_ms: number) => {})

        await fetchWithRateLimitRetry('https://discord.test/guilds', {}, sleep)

        expect(sleep).toHaveBeenCalledWith(1000)
    })

    test('does not wait when Discord asks for a long pause', async () => {
        mockFetch.mockResolvedValue(rateLimited(30))
        const sleep = jest.fn(async (_ms: number) => {})

        const { response } = await fetchWithRateLimitRetry(
            'https://discord.test/guilds',
            {},
            sleep,
        )

        expect(response.status).toBe(429)
        expect(mockFetch).toHaveBeenCalledTimes(1)
        expect(sleep).not.toHaveBeenCalled()
    })
})

describe('guildBotStatusService bot guild ids', () => {
    let mockFetch: jest.Mock<typeof fetch>
    let now: number

    beforeEach(() => {
        guildBotStatusService.clearBotGuildCache()
        mockFetch = jest.fn<typeof fetch>()
        global.fetch = mockFetch as typeof fetch
        now = 1_000_000
        jest.spyOn(Date, 'now').mockImplementation(() => now)
    })

    afterEach(() => {
        jest.restoreAllMocks()
    })

    test('keeps the last good list when a refresh fails', async () => {
        mockFetch.mockResolvedValueOnce(jsonResponse(200, [{ id: 'g1' }]))
        expect(await guildBotStatusService.hasBotInGuild('g1')).toBe(true)

        now += 61_000
        mockFetch.mockResolvedValueOnce(jsonResponse(500, { message: 'down' }))

        expect(await guildBotStatusService.hasBotInGuild('g1')).toBe(true)
        expect(mockFetch).toHaveBeenCalledTimes(2)
    })

    test('does not reuse a list that was invalidated', async () => {
        mockFetch.mockResolvedValueOnce(jsonResponse(200, [{ id: 'g1' }]))
        expect(await guildBotStatusService.hasBotInGuild('g1')).toBe(true)

        guildBotStatusService.clearBotGuildCache()
        mockFetch.mockResolvedValueOnce(jsonResponse(500, { message: 'down' }))

        expect(await guildBotStatusService.hasBotInGuild('g1')).toBe(false)
    })

    test('finds the bot in a guild past the first page of 200', async () => {
        const firstPage = Array.from({ length: 200 }, (_, i) => ({
            id: `g${i}`,
        }))
        mockFetch
            .mockResolvedValueOnce(jsonResponse(200, firstPage))
            .mockResolvedValueOnce(jsonResponse(200, [{ id: 'g200' }]))

        expect(await guildBotStatusService.hasBotInGuild('g200')).toBe(true)
        expect(String(mockFetch.mock.calls[1][0])).toContain('after=g199')
    })

    test('takes member counts from the list, with no request per guild', async () => {
        process.env.CLIENT_ID = 'client-id'
        mockFetch.mockResolvedValueOnce(
            jsonResponse(200, [
                { id: 'g1', approximate_member_count: 42 },
                { id: 'g2' },
            ]),
        )
        const guild = (id: string) => ({
            id,
            name: id,
            icon: null,
            owner: true,
            permissions: '8',
            features: [],
        })

        const result = await guildBotStatusService.enrichGuildsWithBotStatus([
            guild('g1'),
            guild('g2'),
            guild('g3'),
        ])

        expect(result.map((g) => [g.id, g.hasBot, g.memberCount])).toEqual([
            ['g1', true, 42],
            ['g2', true, null],
            ['g3', false, null],
        ])
        expect(mockFetch).toHaveBeenCalledTimes(1)
        expect(metricsService.getGuildMetrics).not.toHaveBeenCalled()
    })
})
