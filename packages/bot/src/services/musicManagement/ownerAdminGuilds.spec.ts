jest.mock('./internalGuilds', () => ({
    getInternalGuildIds: () => new Set(['111111111111111111']),
}))

import {
    ADMIN_TTL_MS,
    FAILED_FETCH_TTL_MS,
    NOT_A_MEMBER_TTL_MS,
    getDeveloperUserIds,
    isOwnerAdminGuild,
    refreshOwnerAdminGuilds,
    resetOwnerAdminGuildsForTests,
    type OwnerAdminGuild,
} from './ownerAdminGuilds'

const OWNER = '222222222222222222'
const OTHER = '333333333333333333'
const ADMIN = BigInt(8)

const member = (admin: boolean) => ({
    permissions: { has: (flag: bigint) => admin && flag === ADMIN },
})

function guild(
    id: string,
    {
        ownerId = OTHER,
        cached,
        fetch,
    }: {
        ownerId?: string
        cached?: ReturnType<typeof member>
        fetch?: jest.Mock
    } = {},
): OwnerAdminGuild {
    return {
        id,
        ownerId,
        members: {
            cache: {
                get: (userId: string) =>
                    userId === OWNER ? cached : undefined,
            },
            fetch,
        },
    }
}

describe('ownerAdminGuilds', () => {
    const saved = process.env.DEVELOPER_USER_IDS
    beforeEach(() => {
        process.env.DEVELOPER_USER_IDS = `${OWNER}, not-an-id`
        resetOwnerAdminGuildsForTests()
    })
    afterAll(() => {
        if (saved === undefined) delete process.env.DEVELOPER_USER_IDS
        else process.env.DEVELOPER_USER_IDS = saved
    })

    it('reads only valid ids from DEVELOPER_USER_IDS', () => {
        expect(getDeveloperUserIds()).toEqual(new Set([OWNER]))
    })

    it('counts an internal server whatever the env says', () => {
        delete process.env.DEVELOPER_USER_IDS
        expect(isOwnerAdminGuild(guild('111111111111111111'))).toBe(true)
    })

    it('counts a server the owner owns', () => {
        expect(isOwnerAdminGuild(guild('g1', { ownerId: OWNER }))).toBe(true)
    })

    it('counts a server where the cached owner member is admin', () => {
        expect(isOwnerAdminGuild(guild('g1', { cached: member(true) }))).toBe(
            true,
        )
    })

    it('does not count a server where the owner is not admin', () => {
        expect(isOwnerAdminGuild(guild('g1', { cached: member(false) }))).toBe(
            false,
        )
    })

    it('counts nothing external without DEVELOPER_USER_IDS', () => {
        delete process.env.DEVELOPER_USER_IDS
        expect(
            isOwnerAdminGuild(
                guild('g1', { ownerId: OWNER, cached: member(true) }),
            ),
        ).toBe(false)
        process.env.DEVELOPER_USER_IDS = 'garbage'
        expect(isOwnerAdminGuild(guild('g1', { ownerId: OWNER }))).toBe(false)
    })

    it('treats a missing guild as not the owner', () => {
        expect(isOwnerAdminGuild(null)).toBe(false)
    })

    it('fetches an uncached owner member once and keeps the answer for the TTL', async () => {
        const fetch = jest.fn().mockResolvedValue(member(true))
        const g = guild('g1', { fetch })
        const now = Date.now()
        expect(isOwnerAdminGuild(g, now)).toBe(false)

        await refreshOwnerAdminGuilds([g], now)
        await refreshOwnerAdminGuilds([g], now + 1_000)
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(fetch).toHaveBeenCalledWith(OWNER)
        expect(isOwnerAdminGuild(g, now + 1_000)).toBe(true)
        // Past the TTL the cached answer no longer counts.
        expect(isOwnerAdminGuild(g, Date.now() + ADMIN_TTL_MS)).toBe(false)
    })

    it('keeps "not a member" (Unknown Member) for hours, then asks again', async () => {
        const fetch = jest
            .fn()
            .mockRejectedValue(
                Object.assign(new Error('Unknown Member'), { code: 10007 }),
            )
        const g = guild('g1', { fetch })
        const now = Date.now()
        await expect(refreshOwnerAdminGuilds([g], now)).resolves.toBeUndefined()
        expect(isOwnerAdminGuild(g, now)).toBe(false)
        await refreshOwnerAdminGuilds([g], now + ADMIN_TTL_MS * 2)
        expect(fetch).toHaveBeenCalledTimes(1)
        await refreshOwnerAdminGuilds([g], Date.now() + NOT_A_MEMBER_TTL_MS)
        expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('retries soon after a fetch that failed for another reason', async () => {
        const fetch = jest
            .fn()
            .mockRejectedValueOnce(new Error('Members did not arrive in time'))
            .mockResolvedValueOnce(member(true))
        const g = guild('g1', { fetch })
        const now = Date.now()
        await refreshOwnerAdminGuilds([g], now)
        expect(isOwnerAdminGuild(g, now)).toBe(false)
        await refreshOwnerAdminGuilds([g], now + 1_000)
        expect(fetch).toHaveBeenCalledTimes(1)

        const later = Date.now() + FAILED_FETCH_TTL_MS
        await refreshOwnerAdminGuilds([g], later)
        expect(fetch).toHaveBeenCalledTimes(2)
        expect(isOwnerAdminGuild(g, later)).toBe(true)
    })

    it('does not fetch when the answer is already known', async () => {
        const fetch = jest.fn()
        await refreshOwnerAdminGuilds([
            guild('111111111111111111', { fetch }),
            guild('g1', { ownerId: OWNER, fetch }),
            guild('g2', { cached: member(false), fetch }),
        ])
        expect(fetch).not.toHaveBeenCalled()
    })
})
