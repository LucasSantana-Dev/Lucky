import { describe, it, expect, jest, beforeEach, afterAll } from '@jest/globals'

const mockFindUnique = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>
const mockUpsert = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>
const mockGuildFindUnique = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>
const mockGuildUpsert = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>
const mockFindMany = jest.fn() as jest.MockedFunction<
    (...args: unknown[]) => Promise<unknown>
>
const mockPrismaClient = {
    guildFeatureToggle: {
        findUnique: (...args: unknown[]) => mockGuildFindUnique(...args),
        upsert: (...args: unknown[]) => mockGuildUpsert(...args),
    },
    globalFeatureToggle: {
        findUnique: (...args: unknown[]) => mockFindUnique(...args),
        upsert: (...args: unknown[]) => mockUpsert(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
    },
}

jest.mock('../utils/database/prismaClient', () => ({
    getPrismaClient: () => mockPrismaClient,
}))

jest.mock('../config/featureToggles', () => ({
    getFeatureToggleConfig: () => ({
        COLLABORATIVE_PLAYLIST: {
            name: 'COLLABORATIVE_PLAYLIST',
            description: 'test',
            enabled: true,
        },
        LYRICS: {
            name: 'LYRICS',
            description: 'test',
            enabled: false,
        },
    }),
}))

const mockWarnLog = jest.fn()
jest.mock('../utils/general/log', () => ({
    ...jest.requireActual<object>('../utils/general/log'),
    warnLog: (...args: unknown[]) => mockWarnLog(...args),
}))

describe('FeatureToggleService', () => {
    let service: InstanceType<
        (typeof import('./FeatureToggleService'))['featureToggleService'] extends infer S
            ? S extends object
                ? { new (): S }
                : never
            : never
    >
    const originalFlags = process.env.FLAGS

    beforeEach(async () => {
        jest.resetModules()
        delete process.env.FLAGS
        mockFindUnique.mockReset()
        mockGuildFindUnique.mockReset()
        mockGuildUpsert.mockReset()
        mockUpsert.mockReset()
        mockWarnLog.mockReset()

        const mod = await import('./FeatureToggleService')
        service = mod.featureToggleService as unknown as typeof service
    })

    afterAll(() => {
        if (originalFlags === undefined) {
            delete process.env.FLAGS
        } else {
            process.env.FLAGS = originalFlags
        }
    })

    describe('getDbGlobalOverride', () => {
        it('returns db value when row exists (enabled=true)', async () => {
            mockFindUnique.mockResolvedValue({ enabled: true })
            const result = await (
                service as unknown as {
                    getDbGlobalOverride(name: string): Promise<boolean | null>
                }
            ).getDbGlobalOverride('LYRICS')
            expect(result).toBe(true)
        })

        it('returns db value when row exists (enabled=false)', async () => {
            mockFindUnique.mockResolvedValue({ enabled: false })
            const result = await (
                service as unknown as {
                    getDbGlobalOverride(name: string): Promise<boolean | null>
                }
            ).getDbGlobalOverride('LYRICS')
            expect(result).toBe(false)
        })

        it('returns null when no row found', async () => {
            mockFindUnique.mockResolvedValue(null)
            const result = await (
                service as unknown as {
                    getDbGlobalOverride(name: string): Promise<boolean | null>
                }
            ).getDbGlobalOverride('LYRICS')
            expect(result).toBeNull()
        })

        it('returns null and logs a warning when db throws', async () => {
            mockFindUnique.mockRejectedValue(new Error('DB connection failed'))
            const result = await (
                service as unknown as {
                    getDbGlobalOverride(name: string): Promise<boolean | null>
                }
            ).getDbGlobalOverride('LYRICS')
            expect(result).toBeNull()
            // #1286 B3: the DB failure must be surfaced, not swallowed silently.
            expect(mockWarnLog).toHaveBeenCalledTimes(1)
            expect(mockWarnLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    error: expect.any(Error),
                    data: { name: 'LYRICS' },
                }),
            )
        })
    })

    describe('setGlobalFeatureToggle', () => {
        it('upserts the toggle with correct args', async () => {
            mockUpsert.mockResolvedValue({})
            await service.setGlobalFeatureToggle('COLLABORATIVE_PLAYLIST', true)
            expect(mockUpsert).toHaveBeenCalledWith({
                where: { name: 'COLLABORATIVE_PLAYLIST' },
                update: { enabled: true },
                create: { name: 'COLLABORATIVE_PLAYLIST', enabled: true },
            })
        })

        it('upserts with enabled=false', async () => {
            mockUpsert.mockResolvedValue({})
            await service.setGlobalFeatureToggle('LYRICS', false)
            expect(mockUpsert).toHaveBeenCalledWith(
                expect.objectContaining({
                    update: { enabled: false },
                    create: expect.objectContaining({ enabled: false }),
                }),
            )
        })

        it('propagates db errors', async () => {
            mockUpsert.mockRejectedValue(new Error('DB write failed'))
            await expect(
                service.setGlobalFeatureToggle('COLLABORATIVE_PLAYLIST', true),
            ).rejects.toThrow('DB write failed')
        })
    })

    describe('isEnabled', () => {
        it('delegates to isEnabledGlobal', async () => {
            mockFindUnique.mockResolvedValue(null)
            const result = await service.isEnabled('COLLABORATIVE_PLAYLIST')
            expect(result).toBe(true)
            expect(mockGuildFindUnique).not.toHaveBeenCalled()
        })

        it('uses the global value when the guild has no override', async () => {
            mockGuildFindUnique.mockResolvedValue(null)
            mockFindUnique.mockResolvedValue(null)
            expect(await service.isEnabled('LYRICS', { guildId: 'g1' })).toBe(
                false,
            )
            expect(mockGuildFindUnique).toHaveBeenCalledWith({
                where: { guildId_name: { guildId: 'g1', name: 'LYRICS' } },
                select: { enabled: true },
            })
        })

        it('lets a guild opt in to a feature that is off by default', async () => {
            mockGuildFindUnique.mockResolvedValue({ enabled: true })
            mockFindUnique.mockResolvedValue(null)
            expect(await service.isEnabled('LYRICS', { guildId: 'g1' })).toBe(
                true,
            )
        })

        it('lets a guild opt out of a feature that is on by default', async () => {
            mockGuildFindUnique.mockResolvedValue({ enabled: false })
            expect(
                await service.isEnabled('COLLABORATIVE_PLAYLIST', {
                    guildId: 'g1',
                }),
            ).toBe(false)
        })

        it('treats an explicit global false as a kill switch over a guild opt-in', async () => {
            mockGuildFindUnique.mockResolvedValue({ enabled: true })
            mockFindUnique.mockResolvedValue({ enabled: false })
            expect(await service.isEnabled('LYRICS', { guildId: 'g1' })).toBe(
                false,
            )
        })

        it('falls back to the persisted global value when the guild lookup throws', async () => {
            mockGuildFindUnique.mockRejectedValue(new Error('DB error'))
            mockFindUnique.mockResolvedValue({ enabled: true })
            expect(await service.isEnabled('LYRICS', { guildId: 'g1' })).toBe(
                true,
            )
            expect(mockWarnLog).toHaveBeenCalled()
        })

        it('fails closed when the kill switch is unreadable for an opted-in guild', async () => {
            mockGuildFindUnique.mockResolvedValue({ enabled: true })
            mockFindUnique.mockRejectedValue(new Error('DB error'))
            expect(
                await service.isEnabled('COLLABORATIVE_PLAYLIST', {
                    guildId: 'g1',
                }),
            ).toBe(false)
            expect(mockWarnLog).toHaveBeenCalled()
        })
    })

    describe('setGuildFeatureToggle', () => {
        it('upserts the guild override', async () => {
            mockGuildUpsert.mockResolvedValue({})
            await service.setGuildFeatureToggle('g1', 'LYRICS', true)
            expect(mockGuildUpsert).toHaveBeenCalledWith({
                where: { guildId_name: { guildId: 'g1', name: 'LYRICS' } },
                update: { enabled: true },
                create: { guildId: 'g1', name: 'LYRICS', enabled: true },
            })
        })
    })

    describe('getAllToggles', () => {
        it('returns a Map of all fallback toggles', () => {
            const toggles = service.getAllToggles()
            expect(toggles).toBeInstanceOf(Map)
            expect(toggles.get('COLLABORATIVE_PLAYLIST')).toBe(true)
            expect(toggles.get('LYRICS')).toBe(false)
        })
    })

    describe('getToggle', () => {
        it('returns the fallback value for a toggle', () => {
            expect(service.getToggle('COLLABORATIVE_PLAYLIST')).toBe(true)
            expect(service.getToggle('LYRICS')).toBe(false)
        })
    })

    describe('isEnabledGlobal with DB override', () => {
        it('returns db override (true) without checking Vercel', async () => {
            mockFindUnique.mockResolvedValue({ enabled: true })
            const result = await service.isEnabledGlobal('LYRICS')
            expect(result).toBe(true)
        })

        it('returns db override (false)', async () => {
            mockFindUnique.mockResolvedValue({ enabled: false })
            const result = await service.isEnabledGlobal(
                'COLLABORATIVE_PLAYLIST',
            )
            expect(result).toBe(false)
        })

        it('falls back to fallback toggle when no db override', async () => {
            mockFindUnique.mockResolvedValue(null)
            const result = await service.isEnabledGlobal(
                'COLLABORATIVE_PLAYLIST',
            )
            expect(result).toBe(true)
        })

        it('falls back to fallback toggle when db throws', async () => {
            mockFindUnique.mockRejectedValue(new Error('DB error'))
            const result = await service.isEnabledGlobal(
                'COLLABORATIVE_PLAYLIST',
            )
            expect(result).toBe(true)
        })
    })

    describe('getGlobalStatesStrict', () => {
        it('reads every flag at once, overrides first', async () => {
            mockFindMany.mockResolvedValue([
                { name: 'COLLABORATIVE_PLAYLIST', enabled: false },
            ])
            await expect(
                service.getGlobalStatesStrict([
                    'COLLABORATIVE_PLAYLIST',
                    'MODERATION',
                ]),
            ).resolves.toEqual({
                COLLABORATIVE_PLAYLIST: false,
                MODERATION: true,
            })
            expect(mockFindMany).toHaveBeenCalledTimes(1)
        })

        it('throws when the db cannot be read', async () => {
            mockFindMany.mockRejectedValue(new Error('DB error'))
            await expect(
                service.getGlobalStatesStrict(['COLLABORATIVE_PLAYLIST']),
            ).rejects.toThrow('DB error')
        })
    })

    describe('isEnabledGlobalStrict', () => {
        it('returns the db override, else the fallback', async () => {
            mockFindUnique.mockResolvedValue({ enabled: false })
            await expect(
                service.isEnabledGlobalStrict('COLLABORATIVE_PLAYLIST'),
            ).resolves.toBe(false)
            mockFindUnique.mockResolvedValue(null)
            await expect(
                service.isEnabledGlobalStrict('COLLABORATIVE_PLAYLIST'),
            ).resolves.toBe(true)
        })

        it('throws when the db cannot be read instead of using the fallback', async () => {
            mockFindUnique.mockRejectedValue(new Error('DB error'))
            await expect(
                service.isEnabledGlobalStrict('COLLABORATIVE_PLAYLIST'),
            ).rejects.toThrow('DB error')
        })
    })

    describe('getGlobalToggleStatus', () => {
        it('returns provider as database when db override exists', async () => {
            mockFindUnique.mockResolvedValue({ enabled: true })
            const status = await service.getGlobalToggleStatus(
                'COLLABORATIVE_PLAYLIST',
            )
            expect(status).toEqual({
                enabled: true,
                provider: 'database',
                writable: true,
            })
        })

        it('returns provider as environment when no db override', async () => {
            mockFindUnique.mockResolvedValue(null)
            const status = await service.getGlobalToggleStatus(
                'COLLABORATIVE_PLAYLIST',
            )
            expect(status).toEqual({
                enabled: true,
                provider: 'environment',
                writable: true,
            })
        })
    })

    describe('getGlobalToggleProvider', () => {
        it('always returns database', () => {
            expect(service.getGlobalToggleProvider()).toBe('database')
        })
    })
})
