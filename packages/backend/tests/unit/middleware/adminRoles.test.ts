import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    jest,
} from '@jest/globals'
import {
    requireAdminRole,
    requireAdminViewer,
    requireMaintainer,
    resetAdminRoleCacheForTests,
    resolveAdminRole,
    resolveAdminRoleWithin,
    adminRoleCacheSizeForTests,
} from '../../../src/middleware/requireAdmin'

const MAINTAINER_ROLE = '600000000000000001'
const SUPPORT_ROLE = '600000000000000002'
const CONTRIBUTOR_ROLE = '600000000000000003'
const DEV = '123456789'
const USER = '200000000000000001'

type Member = { roles: string[] } | 404 | 500 | 'throw'

let members: Record<string, Member>
let fetchMock: jest.SpiedFunction<typeof fetch>
const originalEnv = { ...process.env }

function installFetch() {
    fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation((async (
        url: unknown,
    ) => {
        const target = String(url)
        if (target.endsWith('/roles')) {
            return new Response(
                JSON.stringify([
                    { id: MAINTAINER_ROLE, name: 'Maintainer' },
                    { id: SUPPORT_ROLE, name: 'support' },
                    { id: CONTRIBUTOR_ROLE, name: 'Contributor' },
                ]),
                { status: 200 },
            )
        }
        const userId = target.split('/members/')[1]
        const member = members[userId]
        if (member === 'throw') throw new Error('network')
        if (member === undefined || member === 404) {
            return new Response('{}', { status: 404 })
        }
        if (member === 500) return new Response('{}', { status: 500 })
        return new Response(JSON.stringify(member), { status: 200 })
    }) as typeof fetch)
}

beforeEach(() => {
    process.env = { ...originalEnv, DISCORD_TOKEN: 'test-bot-token' }
    delete process.env.ADMIN_MAINTAINER_ROLES
    delete process.env.ADMIN_SUPPORT_ROLES
    members = {}
    resetAdminRoleCacheForTests()
    installFetch()
})

afterEach(() => {
    fetchMock.mockRestore()
    process.env = { ...originalEnv }
})

describe('resolveAdminRole', () => {
    it('developers resolve without calling Discord', async () => {
        expect(await resolveAdminRole(DEV)).toBe('developer')
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('matches default role names case-insensitively', async () => {
        members[USER] = { roles: [SUPPORT_ROLE] }
        expect(await resolveAdminRole(USER)).toBe('support')
    })

    it('highest role wins', async () => {
        members[USER] = { roles: [SUPPORT_ROLE, MAINTAINER_ROLE] }
        expect(await resolveAdminRole(USER)).toBe('maintainer')
    })

    it('Contributor alone gets no access', async () => {
        members[USER] = { roles: [CONTRIBUTOR_ROLE] }
        expect(await resolveAdminRole(USER)).toBeNull()
    })

    it('a member without roles is null', async () => {
        members[USER] = { roles: [] }
        expect(await resolveAdminRole(USER)).toBeNull()
    })

    it('matches by role id and by custom name from env', async () => {
        process.env.ADMIN_MAINTAINER_ROLES = SUPPORT_ROLE
        process.env.ADMIN_SUPPORT_ROLES = 'Contributor'
        members[USER] = { roles: [SUPPORT_ROLE] }
        expect(await resolveAdminRole(USER)).toBe('maintainer')
        members['200000000000000002'] = { roles: [CONTRIBUTOR_ROLE] }
        expect(await resolveAdminRole('200000000000000002')).toBe('support')
    })

    it('a non-member (404) is null', async () => {
        expect(await resolveAdminRole(USER)).toBeNull()
    })

    it('fails closed on a Discord error and on a thrown request', async () => {
        members[USER] = 500
        expect(await resolveAdminRole(USER)).toBeNull()
        members['200000000000000009'] = 'throw'
        expect(await resolveAdminRole('200000000000000009')).toBeNull()
    })

    it('never calls Discord with an id that is not a snowflake', async () => {
        expect(await resolveAdminRole('../guilds/1')).toBeNull()
        expect(await resolveAdminRole('abc')).toBeNull()
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('concurrent cold lookups for one user share one request', async () => {
        members[USER] = { roles: [SUPPORT_ROLE] }
        const results = await Promise.all([
            resolveAdminRole(USER),
            resolveAdminRole(USER),
            resolveAdminRole(USER),
        ])
        expect(results).toEqual(['support', 'support', 'support'])
        expect(fetchMock).toHaveBeenCalledTimes(2) // member + roles, once
    })

    it('is null without a bot token', async () => {
        delete process.env.DISCORD_TOKEN
        members[USER] = { roles: [SUPPORT_ROLE] }
        expect(await resolveAdminRole(USER)).toBeNull()
    })

    it('caches members for 5 minutes and roles for 10', async () => {
        members[USER] = { roles: [SUPPORT_ROLE] }
        const t0 = 1_000_000
        await resolveAdminRole(USER, t0)
        await resolveAdminRole(USER, t0 + 4 * 60_000)
        expect(fetchMock).toHaveBeenCalledTimes(2) // member + roles
        members[USER] = { roles: [MAINTAINER_ROLE] }
        // member entry expired, role list still cached
        expect(await resolveAdminRole(USER, t0 + 5 * 60_000 + 1)).toBe(
            'maintainer',
        )
        expect(fetchMock).toHaveBeenCalledTimes(3)
    })

    it('caches negatives, and failures only for 30 seconds', async () => {
        const t0 = 5_000_000
        await resolveAdminRole(USER, t0) // 404
        await resolveAdminRole(USER, t0 + 4 * 60_000)
        expect(fetchMock).toHaveBeenCalledTimes(1)

        const flaky = '200000000000000005'
        members[flaky] = 500
        await resolveAdminRole(flaky, t0)
        members[flaky] = { roles: [SUPPORT_ROLE] }
        expect(await resolveAdminRole(flaky, t0 + 10_000)).toBeNull()
        expect(await resolveAdminRole(flaky, t0 + 31_000)).toBe('support')
    })
})

describe('member cache cap', () => {
    it('stays bounded and still serves recent entries', async () => {
        const idOf = (n: number) => String(300000000000000000 + n)
        for (let n = 0; n < 1_100; n += 1) await resolveAdminRole(idOf(n))
        expect(adminRoleCacheSizeForTests()).toBeLessThanOrEqual(1_000)
        const calls = fetchMock.mock.calls.length
        await resolveAdminRole(idOf(1_099)) // newest: still cached
        expect(fetchMock.mock.calls.length).toBe(calls)
    })
})

describe('resolveAdminRoleWithin', () => {
    it('gives up after the timeout without remembering a negative', async () => {
        members[USER] = { roles: [SUPPORT_ROLE] }
        let release: () => void = () => undefined
        const gate = new Promise<void>((resolve) => {
            release = resolve
        })
        fetchMock.mockImplementation((async (url: unknown) => {
            await gate
            const target = String(url)
            return target.endsWith('/roles')
                ? new Response(
                      JSON.stringify([{ id: SUPPORT_ROLE, name: 'Support' }]),
                      { status: 200 },
                  )
                : new Response(JSON.stringify({ roles: [SUPPORT_ROLE] }), {
                      status: 200,
                  })
        }) as typeof fetch)
        expect(await resolveAdminRoleWithin(USER, 20)).toBeNull()
        release()
        // the lookup finished in the background and cached the real answer
        expect(await resolveAdminRole(USER)).toBe('support')
    })

    it('returns the role when Discord answers in time', async () => {
        members[USER] = { roles: [MAINTAINER_ROLE] }
        expect(await resolveAdminRoleWithin(USER, 1_000)).toBe('maintainer')
    })
})

describe('role middleware', () => {
    function run(
        mw: ReturnType<typeof requireAdminRole>,
        userId: string | undefined,
        method = 'GET',
    ) {
        const res = {
            statusCode: 200,
            body: undefined as unknown,
            status(code: number) {
                this.statusCode = code
                return this
            },
            json(body: unknown) {
                this.body = body
                return this
            },
        }
        const next = jest.fn()
        return mw(
            { userId, method } as never,
            res as never,
            next as never,
        ).then(() => ({ res, next }))
    }

    it('401 without a user', async () => {
        const { res, next } = await run(requireAdminViewer, undefined)
        expect(res.statusCode).toBe(401)
        expect(next).not.toHaveBeenCalled()
    })

    it('developer passes any method', async () => {
        const { next } = await run(requireMaintainer, DEV, 'POST')
        expect(next).toHaveBeenCalledTimes(1)
    })

    it('support passes viewer GET but not maintainer routes', async () => {
        members[USER] = { roles: [SUPPORT_ROLE] }
        expect((await run(requireAdminViewer, USER)).next).toHaveBeenCalled()
        const denied = await run(requireMaintainer, USER)
        expect(denied.res.statusCode).toBe(403)
        expect(denied.next).not.toHaveBeenCalled()
    })

    it('maintainer passes maintainer GET but never a write', async () => {
        members[USER] = { roles: [MAINTAINER_ROLE] }
        expect((await run(requireMaintainer, USER)).next).toHaveBeenCalled()
        const write = await run(requireMaintainer, USER, 'PATCH')
        expect(write.res.statusCode).toBe(403)
        expect(
            (await run(requireAdminViewer, USER, 'POST')).res.statusCode,
        ).toBe(403)
    })

    it('a user with no role gets 403', async () => {
        const { res } = await run(requireAdminViewer, USER)
        expect(res.statusCode).toBe(403)
    })
})
