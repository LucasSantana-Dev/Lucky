import { describe, test, expect, beforeEach, jest } from '@jest/globals'

const mockGetClient = jest.fn<() => unknown>()
const mockGetBotToken = jest.fn<() => string | null>()
jest.mock('../../../src/utils/discordClientAccessor', () => ({
    getClient: () => mockGetClient(),
    getBotToken: () => mockGetBotToken(),
}))

import { memberDisplayService } from '../../../src/services/MemberDisplayService'

const GUILD = '111111111111111111'
const USER = '222222222222222222'

function fetchReturns(body: unknown, ok = true) {
    const fn = jest.fn(async () => ({ ok, json: async () => body }))
    global.fetch = fn as unknown as typeof fetch
    return fn
}

describe('memberDisplayService', () => {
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

    test('returns null for a member Discord does not find', async () => {
        fetchReturns({}, false)
        expect(await memberDisplayService.get(GUILD, USER)).toBeNull()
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
