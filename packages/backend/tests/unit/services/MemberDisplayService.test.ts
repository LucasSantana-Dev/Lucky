import {
    afterEach,
    describe,
    test,
    expect,
    beforeEach,
    jest,
} from '@jest/globals'

const mockGetClient = jest.fn<() => unknown>()
const mockGetBotToken = jest.fn<() => string | null>()
jest.mock('../../../src/utils/discordClientAccessor', () => ({
    getClient: () => mockGetClient(),
    getBotToken: () => mockGetBotToken(),
}))

import { memberDisplayService } from '../../../src/services/MemberDisplayService'

const GUILD = '111111111111111111'
const USER = '222222222222222222'

function fetchReturns(
    body: unknown,
    status = 200,
    retryAfter: string | null = null,
) {
    const fn = jest.fn(async () => ({
        ok: status >= 200 && status < 300,
        status,
        headers: {
            get: (name: string) =>
                name.toLowerCase() === 'retry-after' ? retryAfter : null,
        },
        json: async () => body,
    }))
    global.fetch = fn as unknown as typeof fetch
    return fn
}

describe('memberDisplayService', () => {
    afterEach(() => {
        jest.useRealTimers()
    })

    beforeEach(() => {
        memberDisplayService.clear()
        mockGetClient.mockReturnValue(null)
        mockGetBotToken.mockReturnValue('token')
    })

    test('prefers the server nickname and its avatar', async () => {
        fetchReturns({
            nick: 'Lukinha',
            avatar: 'g1',
            user: {
                id: USER,
                username: 'luk',
                global_name: 'Luk',
                avatar: 'u1',
            },
        })
        expect(await memberDisplayService.get(GUILD, USER)).toEqual({
            name: 'Lukinha',
            avatarUrl: `https://cdn.discordapp.com/guilds/${GUILD}/users/${USER}/avatars/g1.png?size=64`,
        })
    })

    test('falls back to the global name, then the username', async () => {
        fetchReturns({
            user: {
                id: USER,
                username: 'luk',
                global_name: null,
                avatar: 'u1',
            },
        })
        expect(await memberDisplayService.get(GUILD, USER)).toEqual({
            name: 'luk',
            avatarUrl: `https://cdn.discordapp.com/avatars/${USER}/u1.png?size=64`,
        })
    })

    test('keeps a result so a refresh does not refetch', async () => {
        const fn = fetchReturns({ user: { id: USER, username: 'luk' } })
        await memberDisplayService.get(GUILD, USER)
        await memberDisplayService.get(GUILD, USER)
        expect(fn).toHaveBeenCalledTimes(1)
    })

    test('caches a missing member only after a 404', async () => {
        const fn = fetchReturns({}, 404)
        expect(await memberDisplayService.get(GUILD, USER)).toBeNull()
        expect(await memberDisplayService.get(GUILD, USER)).toBeNull()
        expect(fn).toHaveBeenCalledTimes(1)
    })

    test('rechecks a missing member after ten minutes', async () => {
        jest.useFakeTimers()
        const fn = fetchReturns({}, 404)
        await memberDisplayService.get(GUILD, USER)

        jest.advanceTimersByTime(10 * 60 * 1000 - 1)
        await memberDisplayService.get(GUILD, USER)
        expect(fn).toHaveBeenCalledTimes(1)

        jest.advanceTimersByTime(2)
        const retryFn = fetchReturns({ user: { id: USER, username: 'luk' } })
        expect(await memberDisplayService.get(GUILD, USER)).not.toBeNull()
        expect(retryFn).toHaveBeenCalledTimes(1)
    })

    test.each([403, 429, 500, 503])(
        'temporarily caches HTTP %i failures for 30 seconds',
        async (status) => {
            jest.useFakeTimers()
            const fn = fetchReturns({}, status)
            expect(await memberDisplayService.get(GUILD, USER)).toBeNull()
            expect(await memberDisplayService.get(GUILD, USER)).toBeNull()
            expect(fn).toHaveBeenCalledTimes(1)

            jest.advanceTimersByTime(30_001)
            const retryFn = fetchReturns({
                user: { id: USER, username: 'luk' },
            })
            expect(await memberDisplayService.get(GUILD, USER)).toMatchObject({
                name: 'luk',
            })
            expect(retryFn).toHaveBeenCalledTimes(1)
        },
    )

    test('honors the Retry-After header for HTTP 429', async () => {
        jest.useFakeTimers()
        const fn = fetchReturns({}, 429, '45')
        expect(await memberDisplayService.get(GUILD, USER)).toBeNull()
        expect(await memberDisplayService.get(GUILD, USER)).toBeNull()
        expect(fn).toHaveBeenCalledTimes(1)

        jest.advanceTimersByTime(30_000)
        await memberDisplayService.get(GUILD, USER)
        expect(fn).toHaveBeenCalledTimes(1)

        jest.advanceTimersByTime(15_001)
        const retryFn = fetchReturns({ user: { id: USER, username: 'luk' } })
        expect(await memberDisplayService.get(GUILD, USER)).toMatchObject({
            name: 'luk',
        })
        expect(retryFn).toHaveBeenCalledTimes(1)
    })

    test('accepts an HTTP-date Retry-After header', async () => {
        jest.useFakeTimers({ now: new Date('2026-01-01T00:00:00.000Z') })
        const retryAt = new Date('2026-01-01T00:00:45.000Z').toUTCString()
        const fn = fetchReturns({}, 429, retryAt)
        await memberDisplayService.get(GUILD, USER)

        jest.advanceTimersByTime(45_001)
        const retryFn = fetchReturns({ user: { id: USER, username: 'luk' } })
        expect(await memberDisplayService.get(GUILD, USER)).toMatchObject({
            name: 'luk',
        })
        expect(fn).toHaveBeenCalledTimes(1)
        expect(retryFn).toHaveBeenCalledTimes(1)
    })

    test('retries after a network error or incomplete response', async () => {
        const fn = fetchReturns({})
        fn.mockRejectedValueOnce(new Error('timeout'))
        expect(await memberDisplayService.get(GUILD, USER)).toBeNull()
        expect(await memberDisplayService.get(GUILD, USER)).toBeNull()

        const retryFn = fetchReturns({ user: { id: USER, username: 'luk' } })
        expect(await memberDisplayService.get(GUILD, USER)).not.toBeNull()
        expect(retryFn).toHaveBeenCalledTimes(1)
    })

    test('retries once a bot token becomes available', async () => {
        mockGetBotToken.mockReturnValueOnce(null)
        const fn = fetchReturns({ user: { id: USER, username: 'luk' } })
        expect(await memberDisplayService.get(GUILD, USER)).toBeNull()
        expect(await memberDisplayService.get(GUILD, USER)).not.toBeNull()
        expect(fn).toHaveBeenCalledTimes(1)
    })

    test('evicts only the oldest entry when the cache fills', async () => {
        const fn = fetchReturns({}, 404)
        const id = (index: number) => String(BigInt(USER) + BigInt(index))

        for (let i = 0; i <= 2000; i++) {
            await memberDisplayService.get(GUILD, id(i))
        }

        await memberDisplayService.get(GUILD, id(1))
        await memberDisplayService.get(GUILD, id(2000))
        expect(fn).toHaveBeenCalledTimes(2001)

        await memberDisplayService.get(GUILD, id(0))
        expect(fn).toHaveBeenCalledTimes(2002)
    })

    test('uses the bot cache before the API', async () => {
        const fn = fetchReturns({})
        mockGetClient.mockReturnValue({
            guilds: {
                cache: new Map([
                    [
                        GUILD,
                        {
                            members: {
                                cache: new Map([
                                    [
                                        USER,
                                        {
                                            displayName: 'Cached',
                                            displayAvatarURL: () =>
                                                'https://cdn/c.png',
                                        },
                                    ],
                                ]),
                            },
                        },
                    ],
                ]),
            },
        })
        expect(await memberDisplayService.get(GUILD, USER)).toEqual({
            name: 'Cached',
            avatarUrl: 'https://cdn/c.png',
        })
        expect(fn).not.toHaveBeenCalled()
    })

    test('ignores ids that are not snowflakes', async () => {
        const fn = fetchReturns({})
        expect(await memberDisplayService.get(GUILD, 'nope')).toBeNull()
        expect(fn).not.toHaveBeenCalled()
    })
})
