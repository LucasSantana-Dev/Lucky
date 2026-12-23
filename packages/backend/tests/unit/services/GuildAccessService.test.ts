import { beforeEach, describe, expect, jest, test } from '@jest/globals'
import type { DiscordGuild } from '../../../src/services/DiscordOAuthService'
import type { SessionData } from '../../../src/services/SessionService'
import type { AsyncMockFn } from '../../fixtures/mock-types'
import type { EffectiveAccessMap } from '@lucky/shared/services'

const mockGetUserGuilds = jest.fn<(token: string) => Promise<DiscordGuild[]>>()
const mockHasAdminPermission =
    jest.fn<
        (a: string | null | undefined, b: string | null | undefined) => boolean
    >()
const mockGetPermissionsBitfield =
    jest.fn<
        (a: string | null | undefined, b: string | null | undefined) => string
    >()

class MockDiscordApiError extends Error {
    constructor(
        public readonly statusCode: number,
        message = 'Discord API error',
    ) {
        super(message)
        this.name = 'DiscordApiError'
    }
}

const mockHasBotInGuild = jest.fn<(guildId: string) => Promise<boolean>>()
const mockGetGuildMemberContext =
    jest.fn<
        (
            guildId: string,
            userId: string,
        ) => Promise<{ nickname: string | null; roleIds: string[] } | null>
    >()
const mockPrefetchBotGuilds = jest.fn<() => void>()
const mockEnrichGuildsWithBotStatus =
    jest.fn<
        (
            guilds: DiscordGuild[],
        ) => Promise<
            Array<DiscordGuild & { hasBot: boolean; botInviteUrl?: string }>
        >
    >()

const mockResolveEffectiveAccess =
    jest.fn<
        (
            guildId: string,
            roleIds: string[],
            isAdmin: boolean,
        ) => Promise<EffectiveAccessMap>
    >()
const mockHasAnyAccess = jest.fn<(access: Record<string, string>) => boolean>()
const mockHasAccess =
    jest.fn<
        (
            access: Record<string, string>,
            module: string,
            requiredMode: string,
        ) => boolean
    >()

class MockGuildRoleGrantStorageError extends Error {}

jest.mock('../../../src/services/DiscordOAuthService', () => ({
    DiscordApiError: MockDiscordApiError,
    discordOAuthService: {
        getUserGuilds: (...args: [string]) => mockGetUserGuilds(...args),
        hasAdminPermission: (
            ...args: [string | null | undefined, string | null | undefined]
        ) => mockHasAdminPermission(...args),
        getPermissionsBitfield: (
            ...args: [string | null | undefined, string | null | undefined]
        ) => mockGetPermissionsBitfield(...args),
    },
}))

jest.mock('../../../src/services/GuildService', () => ({
    guildService: {
        hasBotInGuild: (...args: [string]) => mockHasBotInGuild(...args),
        fetchGuildMemberContext: (...args: [string, string]) =>
            mockGetGuildMemberContext(...args),
        prefetchBotGuilds: () => mockPrefetchBotGuilds(),
        enrichGuildsWithBotStatus: (...args: [DiscordGuild[]]) =>
            mockEnrichGuildsWithBotStatus(...args),
    },
}))

jest.mock('@lucky/shared/services', () => ({
    GuildRoleGrantStorageError: MockGuildRoleGrantStorageError,
    guildRoleAccessService: {
        resolveEffectiveAccess: (...args: [string, string[], boolean]) =>
            mockResolveEffectiveAccess(...args),
        hasAnyAccess: (...args: [Record<string, string>]) =>
            mockHasAnyAccess(...args),
        hasAccess: (...args: [Record<string, string>, string, string]) =>
            mockHasAccess(...args),
    },
}))

import {
    guildAccessService,
    STALE_GUILD_LIST_MS,
} from '../../../src/services/GuildAccessService'

const EMPTY_ACCESS: EffectiveAccessMap = {
    overview: 'none',
    settings: 'none',
    moderation: 'none',
    automation: 'none',
    music: 'none',
    integrations: 'none',
}

const MANAGE_ALL_ACCESS: EffectiveAccessMap = {
    overview: 'manage',
    settings: 'manage',
    moderation: 'manage',
    automation: 'manage',
    music: 'manage',
    integrations: 'manage',
}

async function expectRbacStorageUnavailable(operation: Promise<unknown>) {
    await expect(operation).rejects.toMatchObject({
        statusCode: 503,
        message:
            'RBAC storage is unavailable. Run database migrations and retry.',
    })
}

const SESSION: SessionData = {
    userId: 'user-1',
    accessToken: 'access-token',
    refreshToken: 'refresh-token',
    expiresAt: Date.now() + 60_000,
    user: {
        id: 'user-1',
        username: 'lukso',
        discriminator: '0',
        avatar: null,
    },
}

function makeGuild(
    id: string,
    options: Partial<DiscordGuild> = {},
): DiscordGuild {
    return {
        id,
        name: `Guild ${id}`,
        icon: null,
        owner: false,
        permissions: '0',
        features: [],
        ...options,
    }
}

describe('GuildAccessService', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        guildAccessService.resetCachesForTests()
        mockHasAdminPermission.mockImplementation(() => false)
        mockGetPermissionsBitfield.mockImplementation(
            (permissions) => permissions ?? '0',
        )
        mockHasAnyAccess.mockImplementation((access) =>
            Object.values(access).some((value) => value !== 'none'),
        )
        mockHasAccess.mockImplementation((access, module, requiredMode) => {
            const value = access[module]
            if (requiredMode === 'view') {
                return value === 'view' || value === 'manage'
            }
            return value === 'manage'
        })
        mockEnrichGuildsWithBotStatus.mockImplementation(
            async (guilds: DiscordGuild[]) =>
                guilds.map((guild) => ({
                    ...guild,
                    hasBot: guild.id !== '303',
                    botInviteUrl:
                        guild.id === '303'
                            ? 'https://discord.com/oauth2/authorize'
                            : undefined,
                })),
        )
    })

    test('listAuthorizedGuilds returns admin guilds and RBAC-authorized guilds', async () => {
        const guilds = [
            makeGuild('101', { owner: true }),
            makeGuild('202'),
            makeGuild('303'),
            makeGuild('404'),
        ]

        mockGetUserGuilds.mockResolvedValue(guilds)
        mockHasBotInGuild.mockImplementation(
            async (guildId: string) => guildId === '202' || guildId === '404',
        )
        mockGetGuildMemberContext.mockImplementation(async (guildId: string) =>
            guildId === '202'
                ? { nickname: 'Mods', roleIds: ['role-mod'] }
                : { nickname: null, roleIds: [] },
        )
        mockResolveEffectiveAccess.mockImplementation(
            async (guildId: string, _roles: string[], isAdmin: boolean) => {
                if (isAdmin) {
                    return {
                        overview: 'manage',
                        settings: 'manage',
                        moderation: 'manage',
                        automation: 'manage',
                        music: 'manage',
                        integrations: 'manage',
                    }
                }

                if (guildId === '202') {
                    return {
                        ...EMPTY_ACCESS,
                        moderation: 'view',
                    }
                }

                return EMPTY_ACCESS
            },
        )

        const result = await guildAccessService.listAuthorizedGuilds(SESSION)

        expect(mockGetUserGuilds).toHaveBeenCalledWith('access-token')
        expect(mockGetGuildMemberContext).toHaveBeenCalledTimes(2)
        expect(mockGetGuildMemberContext).toHaveBeenCalledWith('202', 'user-1')
        expect(mockGetGuildMemberContext).toHaveBeenCalledWith('404', 'user-1')
        expect(mockEnrichGuildsWithBotStatus).toHaveBeenCalledWith([
            guilds[0],
            guilds[1],
        ])
        expect(result).toHaveLength(2)
        expect(result.map((guild) => guild.id)).toEqual(['101', '202'])
        expect(result[0].canManageRbac).toBe(true)
        expect(result[1].canManageRbac).toBe(false)
        expect(result[1].effectiveAccess.moderation).toBe('view')
    })

    test('listAuthorizedGuilds skips guilds that fail context resolution', async () => {
        const guilds = [makeGuild('101', { owner: true }), makeGuild('202')]
        const adminAccess = MANAGE_ALL_ACCESS

        mockGetUserGuilds.mockResolvedValue(guilds)
        mockHasBotInGuild.mockImplementation(async (guildId: string) => {
            if (guildId === '202') {
                throw new Error('Discord guild fetch failed')
            }
            return true
        })
        mockResolveEffectiveAccess.mockResolvedValue(adminAccess)

        const result = await guildAccessService.listAuthorizedGuilds(SESSION)

        expect(result.map((guild) => guild.id)).toEqual(['101'])
        expect(mockEnrichGuildsWithBotStatus).toHaveBeenCalledWith([guilds[0]])
    })

    test('loads the bot guild list while Discord answers the user list', async () => {
        let answer: (guilds: DiscordGuild[]) => void = () => {}
        mockGetUserGuilds.mockReturnValue(
            new Promise((resolve) => {
                answer = resolve
            }),
        )
        mockEnrichGuildsWithBotStatus.mockResolvedValue([])

        const listing = guildAccessService.listAuthorizedGuilds(SESSION)
        await Promise.resolve()

        expect(mockPrefetchBotGuilds).toHaveBeenCalledTimes(1)
        answer([])
        await expect(listing).resolves.toEqual([])
    })

    test('listAuthorizedGuilds maps Discord 401 errors to unauthorized AppError', async () => {
        mockGetUserGuilds.mockRejectedValue(
            new MockDiscordApiError(401, 'invalid token'),
        )

        await expect(
            guildAccessService.listAuthorizedGuilds(SESSION),
        ).rejects.toMatchObject({
            statusCode: 401,
            message: 'Discord session expired. Please sign in again.',
        })
    })

    test('listAuthorizedGuilds maps Discord 403 errors to forbidden AppError', async () => {
        mockGetUserGuilds.mockRejectedValue({
            statusCode: 403,
            message: 'missing scope',
        })

        await expect(
            guildAccessService.listAuthorizedGuilds(SESSION),
        ).rejects.toMatchObject({
            statusCode: 403,
            message:
                'Discord OAuth scope is missing. Re-authenticate and try again.',
        })
    })

    test('listAuthorizedGuilds maps Discord upstream failures to 502 AppError', async () => {
        const uncachedSession = {
            ...SESSION,
            accessToken: 'fresh-token-for-upstream-error',
        }
        mockGetUserGuilds.mockRejectedValue({
            status: 429,
            message: 'rate limited',
        })

        await expect(
            guildAccessService.listAuthorizedGuilds(uncachedSession),
        ).rejects.toMatchObject({
            statusCode: 502,
            message: 'Discord API is temporarily unavailable. Please retry.',
        })
    })

    test('listAuthorizedGuilds serves repeat calls from the in-memory cache without re-hitting Discord', async () => {
        const cachedGuild = makeGuild('515', { owner: true })
        mockResolveEffectiveAccess.mockResolvedValue(MANAGE_ALL_ACCESS)
        mockGetUserGuilds.mockResolvedValue([cachedGuild])

        const first = await guildAccessService.listAuthorizedGuilds(SESSION)
        const second = await guildAccessService.listAuthorizedGuilds(SESSION)

        // Discord is hit once; the second call is served from the TTL cache,
        // which is exactly what protects the dashboard from a 429 storm.
        expect(mockGetUserGuilds).toHaveBeenCalledTimes(1)
        expect(first[0]).toMatchObject({ id: cachedGuild.id })
        expect(second[0]).toMatchObject({
            id: cachedGuild.id,
            canManageRbac: true,
        })
    })

    describe('with a guild list older than 30 s', () => {
        const guild = makeGuild('616', { owner: true })
        const STALE = { allowStaleGuildList: true }
        const resolve = (options?: { allowStaleGuildList: boolean }) =>
            guildAccessService.resolveGuildContext(SESSION, guild.id, options)
        const flush = () => new Promise((done) => setImmediate(done))
        let now: number

        beforeEach(async () => {
            now = Date.now()
            jest.spyOn(Date, 'now').mockImplementation(() => now)
            mockResolveEffectiveAccess.mockResolvedValue(MANAGE_ALL_ACCESS)
            mockGetUserGuilds.mockResolvedValueOnce([guild])
            await resolve()
            now += 31_000
        })

        afterEach(() => {
            jest.mocked(Date.now).mockRestore()
        })

        test('answers the player at once and uses the new list next', async () => {
            let answer: (guilds: DiscordGuild[]) => void = () => undefined
            mockGetUserGuilds.mockReturnValueOnce(
                new Promise((done) => {
                    answer = done
                }),
            )

            await expect(resolve(STALE)).resolves.toMatchObject({
                guildId: guild.id,
            })
            expect(mockGetUserGuilds).toHaveBeenCalledTimes(2)

            // The member was removed: only that one answer was stale.
            answer([])
            await flush()
            await expect(resolve(STALE)).resolves.toBeNull()
            expect(mockGetUserGuilds).toHaveBeenCalledTimes(2)
        })

        test('waits for Discord everywhere else', async () => {
            mockGetUserGuilds.mockResolvedValueOnce([])

            await expect(resolve()).resolves.toBeNull()
        })

        test('waits for Discord after 5 minutes', async () => {
            now += STALE_GUILD_LIST_MS
            mockGetUserGuilds.mockResolvedValueOnce([])

            await expect(resolve(STALE)).resolves.toBeNull()
        })

        test('keeps the player working while Discord is down', async () => {
            mockGetUserGuilds.mockRejectedValue({ status: 503 })

            await expect(resolve(STALE)).resolves.not.toBeNull()
            await flush()
            await expect(resolve(STALE)).resolves.not.toBeNull()
        })

        test('forgets the list when Discord refuses the login', async () => {
            mockGetUserGuilds.mockRejectedValue({ status: 401 })

            await resolve(STALE)
            await flush()
            await expect(resolve(STALE)).rejects.toMatchObject({
                statusCode: 401,
            })
        })
    })

    test('listAuthorizedGuilds rethrows unexpected guild-fetch errors', async () => {
        const unknownError = new Error('boom')
        mockGetUserGuilds.mockRejectedValue(unknownError)

        await expect(
            guildAccessService.listAuthorizedGuilds(SESSION),
        ).rejects.toBe(unknownError)
    })

    test('listAuthorizedGuilds skips guild when access resolution throws', async () => {
        const guilds = [makeGuild('101', { owner: true }), makeGuild('202')]
        const adminAccess = MANAGE_ALL_ACCESS

        mockGetUserGuilds.mockResolvedValue(guilds)
        mockHasBotInGuild.mockResolvedValue(true)
        mockResolveEffectiveAccess.mockImplementation(
            async (guildId: string) => {
                if (guildId === '202') {
                    throw new Error('policy lookup failed')
                }
                return adminAccess
            },
        )

        const result = await guildAccessService.listAuthorizedGuilds(SESSION)

        expect(result).toHaveLength(1)
        expect(result[0].id).toBe('101')
    })

    test('listAuthorizedGuilds returns 503 when RBAC storage is unavailable', async () => {
        const guild = makeGuild('919')

        mockGetUserGuilds.mockResolvedValue([guild])
        mockHasBotInGuild.mockResolvedValue(true)
        mockGetGuildMemberContext.mockResolvedValue({
            nickname: 'Helper',
            roleIds: ['role-helper'],
        })
        mockResolveEffectiveAccess.mockRejectedValue(
            new MockGuildRoleGrantStorageError('missing table'),
        )

        await expectRbacStorageUnavailable(
            guildAccessService.listAuthorizedGuilds(SESSION),
        )
    })

    test('listAuthorizedGuilds returns retryable error when all context lookups fail', async () => {
        const guilds = [makeGuild('101'), makeGuild('202')]

        mockGetUserGuilds.mockResolvedValue(guilds)
        mockHasBotInGuild.mockResolvedValue(true)
        mockResolveEffectiveAccess.mockRejectedValue(
            new Error('rbac dependency unavailable'),
        )

        await expect(
            guildAccessService.listAuthorizedGuilds(SESSION),
        ).rejects.toMatchObject({
            statusCode: 502,
            message: 'Unable to resolve server access right now. Please retry.',
        })
    })

    test('resolveGuildContext maps member context lookup failures to 502 AppError', async () => {
        const guild = makeGuild('808')

        mockGetUserGuilds.mockResolvedValue([guild])
        mockHasBotInGuild.mockResolvedValue(true)
        mockGetGuildMemberContext.mockRejectedValue(
            new Error('member context unavailable'),
        )

        await expect(
            guildAccessService.resolveGuildContext(SESSION, guild.id),
        ).rejects.toMatchObject({
            statusCode: 502,
            message: 'Unable to resolve server access right now. Please retry.',
        })

        expect(mockResolveEffectiveAccess).not.toHaveBeenCalled()
    })

    test('dedupes concurrent guild fetches for the same session', async () => {
        const guilds = [makeGuild('202')]
        const deferred = new Promise<DiscordGuild[]>((resolve) => {
            setTimeout(() => resolve(guilds), 0)
        })

        mockGetUserGuilds.mockReturnValue(deferred)
        mockHasBotInGuild.mockResolvedValue(true)
        mockGetGuildMemberContext.mockResolvedValue({
            nickname: null,
            roleIds: [],
        })
        mockResolveEffectiveAccess.mockResolvedValue({
            ...EMPTY_ACCESS,
            overview: 'view',
        })
        mockEnrichGuildsWithBotStatus.mockResolvedValue([
            {
                ...guilds[0],
                hasBot: true,
            },
        ])

        const [authorizedGuilds, context] = await Promise.all([
            guildAccessService.listAuthorizedGuilds(SESSION),
            guildAccessService.resolveGuildContext(SESSION, '202'),
        ])

        expect(authorizedGuilds).toHaveLength(1)
        expect(context?.guildId).toBe('202')
        expect(mockGetUserGuilds).toHaveBeenCalledTimes(1)
    })

    test('resolveGuildContext does not require bot lookup for admin guilds', async () => {
        const adminGuild = makeGuild('909', { owner: true })
        const adminAccess = MANAGE_ALL_ACCESS

        mockGetUserGuilds.mockResolvedValue([adminGuild])
        mockResolveEffectiveAccess.mockResolvedValue(adminAccess)

        const context = await guildAccessService.resolveGuildContext(
            SESSION,
            adminGuild.id,
        )

        expect(context).toMatchObject({
            guildId: adminGuild.id,
            isAdmin: true,
            hasBot: false,
            botPresenceChecked: false,
            canManageRbac: true,
        })
        expect(mockHasBotInGuild).not.toHaveBeenCalled()
        expect(mockGetGuildMemberContext).not.toHaveBeenCalled()
    })

    test('listAuthorizedGuilds returns retryable error when all member-context lookups fail', async () => {
        const guilds = [makeGuild('101'), makeGuild('202')]

        mockGetUserGuilds.mockResolvedValue(guilds)
        mockHasBotInGuild.mockResolvedValue(true)
        mockGetGuildMemberContext.mockRejectedValue(
            new Error('member context unavailable'),
        )

        await expect(
            guildAccessService.listAuthorizedGuilds(SESSION),
        ).rejects.toMatchObject({
            statusCode: 502,
            message: 'Unable to resolve server access right now. Please retry.',
        })

        expect(mockResolveEffectiveAccess).not.toHaveBeenCalled()
    })

    test('listAuthorizedGuilds throws when enriched guild has no context', async () => {
        const guild = makeGuild('101', { owner: true })
        const adminAccess = MANAGE_ALL_ACCESS

        mockGetUserGuilds.mockResolvedValue([guild])
        mockHasBotInGuild.mockResolvedValue(true)
        mockResolveEffectiveAccess.mockResolvedValue(adminAccess)
        mockEnrichGuildsWithBotStatus.mockResolvedValueOnce([
            { ...guild, id: 'unknown-guild', hasBot: true },
        ])

        await expect(
            guildAccessService.listAuthorizedGuilds(SESSION),
        ).rejects.toThrow('Missing authorized context for guild unknown-guild')
    })

    test('resolveGuildContext returns null when guild is not in user guild list', async () => {
        mockGetUserGuilds.mockResolvedValue([makeGuild('101')])

        const context = await guildAccessService.resolveGuildContext(
            SESSION,
            '999',
        )

        expect(context).toBeNull()
    })

    test('resolveGuildContext returns null when guild has no effective access', async () => {
        mockGetUserGuilds.mockResolvedValue([makeGuild('505')])
        mockHasBotInGuild.mockResolvedValue(true)
        mockGetGuildMemberContext.mockResolvedValue({
            nickname: 'Guest',
            roleIds: ['role-guest'],
        })
        mockResolveEffectiveAccess.mockResolvedValue(EMPTY_ACCESS)

        const context = await guildAccessService.resolveGuildContext(
            SESSION,
            '505',
        )

        expect(context).toBeNull()
    })

    test('resolveGuildContext returns member nickname/roles for authorized guild', async () => {
        const guild = makeGuild('606', { permissions: '19' })
        const moderationViewAccess: EffectiveAccessMap = {
            ...EMPTY_ACCESS,
            moderation: 'view',
        }

        mockGetUserGuilds.mockResolvedValue([guild])
        mockHasBotInGuild.mockResolvedValue(true)
        mockGetGuildMemberContext.mockResolvedValue({
            nickname: 'Moderator',
            roleIds: ['role-mod'],
        })
        mockResolveEffectiveAccess.mockResolvedValue(moderationViewAccess)

        const context = await guildAccessService.resolveGuildContext(
            SESSION,
            guild.id,
        )

        expect(context).toMatchObject({
            guildId: guild.id,
            owner: false,
            isAdmin: false,
            hasBot: true,
            botPresenceChecked: true,
            roleIds: ['role-mod'],
            nickname: 'Moderator',
            // The raw Discord permissions bitfield the member holds, used to
            // cap role-permission grants (#2451) - distinct from isAdmin.
            permissions: '19',
            canManageRbac: false,
            effectiveAccess: moderationViewAccess,
        })
    })

    test('resolveGuildContext returns 503 when RBAC storage is unavailable', async () => {
        const guild = makeGuild('929')

        mockGetUserGuilds.mockResolvedValue([guild])
        mockHasBotInGuild.mockResolvedValue(true)
        mockGetGuildMemberContext.mockResolvedValue({
            nickname: 'Moderator',
            roleIds: ['role-mod'],
        })
        mockResolveEffectiveAccess.mockRejectedValue(
            new MockGuildRoleGrantStorageError('missing table'),
        )

        await expectRbacStorageUnavailable(
            guildAccessService.resolveGuildContext(SESSION, guild.id),
        )
    })

    test('resolveGuildContext short-circuits admin access without bot/member lookups', async () => {
        const guild = makeGuild('909', { owner: true })
        const adminAccess = MANAGE_ALL_ACCESS

        mockGetUserGuilds.mockResolvedValue([guild])
        mockHasBotInGuild.mockRejectedValue(new Error('discord unreachable'))
        mockResolveEffectiveAccess.mockResolvedValue(adminAccess)

        const context = await guildAccessService.resolveGuildContext(
            SESSION,
            guild.id,
        )

        expect(context).toMatchObject({
            guildId: guild.id,
            isAdmin: true,
            hasBot: false,
            botPresenceChecked: false,
            roleIds: [],
            nickname: null,
            effectiveAccess: adminAccess,
            canManageRbac: true,
        })
        expect(mockHasBotInGuild).not.toHaveBeenCalled()
        expect(mockGetGuildMemberContext).not.toHaveBeenCalled()
    })

    test('resolveGuildContext reuses the cached guild list populated by an earlier call', async () => {
        const guild = makeGuild('919', { owner: true })
        mockResolveEffectiveAccess.mockResolvedValue(MANAGE_ALL_ACCESS)

        // First call populates the in-memory guild cache.
        mockGetUserGuilds.mockResolvedValueOnce([guild])
        await guildAccessService.listAuthorizedGuilds(SESSION)

        // resolveGuildContext is served from the cache — Discord is not hit
        // again, so no further 429 is possible on the second request.
        await expect(
            guildAccessService.resolveGuildContext(SESSION, guild.id),
        ).resolves.toMatchObject({
            guildId: guild.id,
            isAdmin: true,
        })
        expect(mockGetUserGuilds).toHaveBeenCalledTimes(1)
    })

    describe('member context cache (#3286)', () => {
        const memberGuilds = [makeGuild('111'), makeGuild('222')]

        beforeEach(() => {
            mockGetUserGuilds.mockResolvedValue(memberGuilds)
            mockHasBotInGuild.mockResolvedValue(true)
            mockResolveEffectiveAccess.mockResolvedValue(MANAGE_ALL_ACCESS)
            mockGetGuildMemberContext.mockResolvedValue({
                nickname: null,
                roleIds: ['role-mod'],
            })
        })

        test('a second dashboard load within the TTL makes no new member lookups', async () => {
            await guildAccessService.listAuthorizedGuilds(SESSION)
            await guildAccessService.listAuthorizedGuilds(SESSION)

            expect(mockGetGuildMemberContext).toHaveBeenCalledTimes(
                memberGuilds.length,
            )
            // Effective access is still resolved per load, so grant changes
            // apply without waiting for the member cache to expire.
            expect(mockResolveEffectiveAccess).toHaveBeenCalledTimes(
                memberGuilds.length * 2,
            )
        })

        test('resolveGuildContext reuses member context cached by listAuthorizedGuilds', async () => {
            await guildAccessService.listAuthorizedGuilds(SESSION)
            const context = await guildAccessService.resolveGuildContext(
                SESSION,
                '111',
            )

            expect(context).toMatchObject({ roleIds: ['role-mod'] })
            expect(mockGetGuildMemberContext).toHaveBeenCalledTimes(
                memberGuilds.length,
            )
        })

        test('member context is looked up again once the TTL expires', async () => {
            const now = Date.now()
            const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(now)
            await guildAccessService.listAuthorizedGuilds(SESSION)

            nowSpy.mockReturnValue(now + 31_000)
            await guildAccessService.listAuthorizedGuilds(SESSION)
            nowSpy.mockRestore()

            expect(mockGetGuildMemberContext).toHaveBeenCalledTimes(
                memberGuilds.length * 2,
            )
        })

        test('does not share cached member context across users', async () => {
            await guildAccessService.listAuthorizedGuilds(SESSION)
            await guildAccessService.listAuthorizedGuilds({
                ...SESSION,
                userId: 'user-2',
                accessToken: 'other-token',
                user: { ...SESSION.user, id: 'user-2' },
            })

            expect(mockGetGuildMemberContext).toHaveBeenCalledTimes(
                memberGuilds.length * 2,
            )
        })

        test('caches a member with no roles and no nickname', async () => {
            mockGetGuildMemberContext.mockResolvedValue({
                nickname: null,
                roleIds: [],
            })

            await guildAccessService.listAuthorizedGuilds(SESSION)
            await guildAccessService.listAuthorizedGuilds(SESSION)

            expect(mockGetGuildMemberContext).toHaveBeenCalledTimes(
                memberGuilds.length,
            )
        })

        test('does not cache a failed member lookup', async () => {
            mockGetGuildMemberContext.mockResolvedValue(null)

            await guildAccessService.listAuthorizedGuilds(SESSION)
            await guildAccessService.listAuthorizedGuilds(SESSION)

            expect(mockGetGuildMemberContext).toHaveBeenCalledTimes(
                memberGuilds.length * 2,
            )
            expect(mockResolveEffectiveAccess).toHaveBeenCalledWith(
                '111',
                [],
                false,
            )
        })

        test('shares one in-flight member lookup between concurrent callers', async () => {
            mockGetUserGuilds.mockResolvedValue([makeGuild('111')])
            let release: (() => void) | undefined
            mockGetGuildMemberContext.mockImplementation(
                () =>
                    new Promise((resolve) => {
                        release = () =>
                            resolve({ nickname: null, roleIds: ['role-mod'] })
                    }),
            )

            const list = guildAccessService.listAuthorizedGuilds(SESSION)
            const single = guildAccessService.resolveGuildContext(
                SESSION,
                '111',
            )
            await new Promise((resolve) => setImmediate(resolve))
            release?.()
            const [guilds, context] = await Promise.all([list, single])

            expect(mockGetGuildMemberContext).toHaveBeenCalledTimes(1)
            expect(guilds).toHaveLength(1)
            expect(context).toMatchObject({ roleIds: ['role-mod'] })
        })

        test('bounds concurrent member lookups for users in many guilds', async () => {
            const manyGuilds = Array.from({ length: 20 }, (_, index) =>
                makeGuild(String(1000 + index)),
            )
            mockGetUserGuilds.mockResolvedValue(manyGuilds)
            let inFlight = 0
            let peak = 0
            mockGetGuildMemberContext.mockImplementation(async () => {
                inFlight += 1
                peak = Math.max(peak, inFlight)
                await new Promise((resolve) => setImmediate(resolve))
                inFlight -= 1
                return { nickname: null, roleIds: ['role-mod'] }
            })

            const result =
                await guildAccessService.listAuthorizedGuilds(SESSION)

            expect(result).toHaveLength(manyGuilds.length)
            expect(peak).toBeGreaterThan(1)
            expect(peak).toBeLessThanOrEqual(5)
        })
    })

    test('hasAccess delegates to guild role access service', () => {
        const access: EffectiveAccessMap = {
            ...EMPTY_ACCESS,
            settings: 'manage',
        }

        guildAccessService.hasAccess(
            {
                guildId: '777',
                owner: false,
                isAdmin: false,
                hasBot: true,
                botPresenceChecked: true,
                roleIds: [],
                nickname: null,
                effectiveAccess: access,
                canManageRbac: false,
                permissions: '0',
            },
            'settings',
            'manage',
        )

        expect(mockHasAccess).toHaveBeenCalledWith(access, 'settings', 'manage')
    })
})
