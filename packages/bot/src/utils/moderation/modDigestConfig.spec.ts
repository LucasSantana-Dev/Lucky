import { ModDigestConfigService } from './modDigestConfig'

jest.mock('@lucky/shared/utils/database/prismaClient', () => ({
    getPrismaClient: jest.fn(),
}))

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
}))

import { getPrismaClient } from '@lucky/shared/utils/database/prismaClient'

const mockPrisma = {
    modDigestConfig: {
        upsert: jest.fn(),
        findUnique: jest.fn(),
        delete: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
    },
} as any

function createService() {
    return new ModDigestConfigService()
}

describe('ModDigestConfigService.enable', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        ;(getPrismaClient as jest.Mock).mockReturnValue(mockPrisma)
    })

    it('creates a new config row', async () => {
        const service = createService()
        mockPrisma.modDigestConfig.upsert.mockResolvedValue({
            id: 'test-id-1',
            guildId: 'guild-1',
            channelId: 'channel-1',
            lastSentAt: null,
            createdAt: BigInt(1000),
            updatedAt: new Date(),
        })

        const config = await service.enable({
            guildId: 'guild-1',
            channelId: 'channel-1',
        })

        expect(config.guildId).toBe('guild-1')
        expect(config.channelId).toBe('channel-1')
        expect(config.enabled).toBe(true)
        expect(config.lastSentAt).toBeNull()
        expect(mockPrisma.modDigestConfig.upsert).toHaveBeenCalledWith({
            where: { guildId: 'guild-1' },
            update: expect.any(Object),
            create: expect.any(Object),
        })
    })

    it('persists the supplied lastSentAt and createdAt atomically', async () => {
        const service = createService()
        mockPrisma.modDigestConfig.upsert.mockResolvedValue({
            id: 'test-id-1',
            guildId: 'guild-1',
            channelId: 'channel-1',
            lastSentAt: BigInt(1234),
            createdAt: BigInt(5678),
            updatedAt: new Date(),
        })

        const config = await service.enable({
            guildId: 'guild-1',
            channelId: 'channel-1',
            lastSentAt: 1234,
            createdAt: 5678,
        })

        expect(config.lastSentAt).toBe(1234)
        expect(config.createdAt).toBe(5678)
    })
})

describe('ModDigestConfigService.disable', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        ;(getPrismaClient as jest.Mock).mockReturnValue(mockPrisma)
    })

    it('deletes the config row', async () => {
        const service = createService()
        mockPrisma.modDigestConfig.delete.mockResolvedValue({})

        const result = await service.disable('guild-1')

        expect(result).toBe(true)
        expect(mockPrisma.modDigestConfig.delete).toHaveBeenCalledWith({
            where: { guildId: 'guild-1' },
        })
    })

    it('returns false when no config exists (P2025)', async () => {
        const service = createService()
        const p2025Error = new Error(
            'An operation failed because it depends on one or more records that were required but not found. Record to delete does not exist.',
        )
        ;(p2025Error as any).code = 'P2025'
        mockPrisma.modDigestConfig.delete.mockRejectedValue(p2025Error)

        const result = await service.disable('guild-1')

        expect(result).toBe(false)
        expect(mockPrisma.modDigestConfig.delete).toHaveBeenCalledWith({
            where: { guildId: 'guild-1' },
        })
    })
})

describe('ModDigestConfigService.get', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        ;(getPrismaClient as jest.Mock).mockReturnValue(mockPrisma)
    })

    it('returns config data converted from BigInt to number', async () => {
        const service = createService()
        mockPrisma.modDigestConfig.findUnique.mockResolvedValue({
            id: 'test-id-1',
            guildId: 'g',
            channelId: 'c',
            enabled: true,
            lastSentAt: BigInt(123),
            createdAt: BigInt(1),
            updatedAt: new Date(),
        })

        const config = await service.get('g')

        expect(config?.guildId).toBe('g')
        expect(config?.channelId).toBe('c')
        expect(config?.lastSentAt).toBe(123)
        expect(config?.createdAt).toBe(1)
    })

    it('returns null when no config exists', async () => {
        const service = createService()
        mockPrisma.modDigestConfig.findUnique.mockResolvedValue(null)

        const config = await service.get('missing')

        expect(config).toBeNull()
    })

    it('handles null lastSentAt', async () => {
        const service = createService()
        mockPrisma.modDigestConfig.findUnique.mockResolvedValue({
            id: 'test-id-1',
            guildId: 'g',
            channelId: 'c',
            enabled: true,
            lastSentAt: null,
            createdAt: BigInt(1),
            updatedAt: new Date(),
        })

        const config = await service.get('g')

        expect(config?.lastSentAt).toBeNull()
    })
})

describe('ModDigestConfigService.listEnabledGuildIds', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        ;(getPrismaClient as jest.Mock).mockReturnValue(mockPrisma)
    })

    it('returns list of enabled guild IDs', async () => {
        const service = createService()
        mockPrisma.modDigestConfig.findMany.mockResolvedValue([
            { guildId: 'guild-a' },
            { guildId: 'guild-b' },
        ])

        const ids = await service.listEnabledGuildIds()

        expect(ids).toEqual(['guild-a', 'guild-b'])
        expect(mockPrisma.modDigestConfig.findMany).toHaveBeenCalledWith({
            select: { guildId: true },
        })
    })

    it('returns empty array on failure', async () => {
        const service = createService()
        mockPrisma.modDigestConfig.findMany.mockRejectedValue(
            new Error('db error'),
        )

        const ids = await service.listEnabledGuildIds()

        expect(ids).toEqual([])
    })
})

describe('ModDigestConfigService.markSent', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        ;(getPrismaClient as jest.Mock).mockReturnValue(mockPrisma)
    })

    it('updates lastSentAt when config exists', async () => {
        const service = createService()
        mockPrisma.modDigestConfig.update.mockResolvedValue({
            id: 'test-id-1',
            guildId: 'g',
            channelId: 'c',
            enabled: true,
            lastSentAt: BigInt(999),
            createdAt: BigInt(1),
            updatedAt: new Date(),
        })

        await service.markSent('g', 999)

        expect(mockPrisma.modDigestConfig.update).toHaveBeenCalledWith({
            where: { guildId: 'g' },
            data: {
                lastSentAt: BigInt(999),
                updatedAt: expect.any(Date),
            },
        })
    })

    it('silently succeeds when config is missing', async () => {
        const service = createService()
        const err = new Error('Record to update not found')
        ;(err as any).code = 'P2025'
        mockPrisma.modDigestConfig.update.mockRejectedValue(err)

        await expect(service.markSent('g', 999)).resolves.toBeUndefined()
        expect(mockPrisma.modDigestConfig.update).toHaveBeenCalledTimes(1)
    })

    it('throws on other update errors', async () => {
        const service = createService()
        const err = new Error('other db error')
        mockPrisma.modDigestConfig.update.mockRejectedValue(err)

        await expect(service.markSent('g', 999)).rejects.toThrow(
            'other db error',
        )
    })
})
