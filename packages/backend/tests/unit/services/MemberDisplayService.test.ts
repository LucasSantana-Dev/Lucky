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
const OTHER_GUILD = '333333333333333333'
const OTHER_USER = '444444444444444444'
const MEMBER = { user: { id: USER, username: 'luk' } }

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
        text: async () => JSON.stringify(body),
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

    test.each([403, 500, 503])(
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

    test.each([
        ['the body over the header', { retry_after: 5 }, '45', 5_000],
        ['a fractional body value', { retry_after: 2.5 }, null, 2_500],
        ['the header without a body value', {}, '45', 45_000],
        [
            'at most 60 seconds from the body',
            { retry_after: 3600 },
            null,
            60_000,
        ],
        ['at most 60 seconds from the header', {}, '3600', 60_000],
        [
            '1 second for a negative body value',
            { retry_after: -5 },
            null,
            1_000,
        ],
        ['1 second for a negative header', {}, '-5', 1_000],
        ['1 second for a malformed header', {}, 'soon', 1_000],
    ])('pauses for %s after a 429', async (_, body, header, pauseMs) => {
        jest.useFakeTimers()
        fetchReturns(body, 429, header)
        await memberDisplayService.get(GUILD, USER)

        const fn = fetchReturns(MEMBER)
        jest.advanceTimersByTime(pauseMs - 1)
        await memberDisplayService.get(OTHER_GUILD, USER)
        expect(fn).not.toHaveBeenCalled()

        jest.advanceTimersByTime(1)
        await memberDisplayService.get(OTHER_GUILD, USER)
        expect(fn).toHaveBeenCalledTimes(1)
    })

    test('pauses every guild for 1 second after a 429 with no delay', async () => {
        jest.useFakeTimers()
        fetchReturns({}, 429)
        expect(await memberDisplayService.get(GUILD, USER)).toBeNull()

        const fn = fetchReturns(MEMBER)
        jest.advanceTimersByTime(999)
        expect(
            await memberDisplayService.get(OTHER_GUILD, OTHER_USER),
        ).toBeNull()
        expect(fn).not.toHaveBeenCalled()

        jest.advanceTimersByTime(1)
        expect(await memberDisplayService.get(GUILD, USER)).toMatchObject({
            name: 'luk',
        })
        expect(fn).toHaveBeenCalledTimes(1)
    })

    test('keeps the longer pause when an in-flight lookup gets a shorter 429', async () => {
        jest.useFakeTimers()
        const limited = (seconds: number) => ({
            status: 429,
            headers: { get: () => null },
            text: async () => JSON.stringify({ retry_after: seconds }),
        })
        global.fetch = jest
            .fn<() => Promise<unknown>>()
            .mockResolvedValueOnce(limited(30))
            .mockResolvedValueOnce(limited(2)) as unknown as typeof fetch
        await Promise.all([
            memberDisplayService.get(GUILD, USER),
            memberDisplayService.get(OTHER_GUILD, OTHER_USER),
        ])

        const fn = fetchReturns(MEMBER)
        jest.advanceTimersByTime(29_999)
        await memberDisplayService.get(OTHER_GUILD, USER)
        expect(fn).not.toHaveBeenCalled()
    })

    test('pauses by the header when the 429 body cannot be read', async () => {
        jest.useFakeTimers()
        global.fetch = jest.fn(async () => ({
            status: 429,
            headers: { get: () => '45' },
            text: async () => {
                throw new Error('aborted')
            },
        })) as unknown as typeof fetch
        await memberDisplayService.get(GUILD, USER)

        const fn = fetchReturns(MEMBER)
        jest.advanceTimersByTime(44_999)
        await memberDisplayService.get(OTHER_GUILD, USER)
        expect(fn).not.toHaveBeenCalled()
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
