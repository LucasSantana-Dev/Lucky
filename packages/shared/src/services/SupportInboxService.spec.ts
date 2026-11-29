import { describe, expect, it, jest, beforeEach } from '@jest/globals'

const mockGetPrismaClient = jest.fn()

jest.mock('../utils/database/prismaClient', () => ({
    getPrismaClient: mockGetPrismaClient,
    disconnectPrisma: jest.fn(),
}))

import { SupportInboxService } from './SupportInboxService'

type AnyFn = (...args: unknown[]) => Promise<unknown>

function mockPrisma(rows: {
    reports?: unknown[]
    feedback?: unknown[]
    help?: unknown[]
    guilds?: unknown[]
}) {
    const prisma = {
        supportReport: {
            findMany: jest.fn<AnyFn>().mockResolvedValue(rows.reports ?? []),
        },
        userFeedback: {
            findMany: jest.fn<AnyFn>().mockResolvedValue(rows.feedback ?? []),
        },
        supportHelpMessage: {
            findMany: jest.fn<AnyFn>().mockResolvedValue(rows.help ?? []),
        },
        guild: {
            findMany: jest.fn<AnyFn>().mockResolvedValue(rows.guilds ?? []),
        },
    }
    mockGetPrismaClient.mockReturnValue(prisma)
    return prisma
}

const report = {
    id: 'rep1',
    createdAt: new Date('2026-11-27T10:00:00Z'),
    context: 'page crashed',
    imageMimeType: 'image/png',
    correlationId: 'abc12345',
    guildId: null,
    surface: 'web',
    errorCategory: 'playback-error',
    status: 'triaged',
}
const feedback = {
    id: 'fb1',
    createdAt: new Date('2026-11-28T10:00:00Z'),
    guildId: '506449193762684958',
    category: 'bug',
    text: '/queue broken',
    context: { command: 'queue' },
    status: 'notified',
}
const help = {
    id: 'h1',
    messageId: '111',
    guildId: '222',
    channelId: '333',
    threadName: 'No /remove',
    authorName: 'Draaxus',
    content: 'where is /remove?',
    attachmentCount: 1,
    postedAt: new Date('2026-11-29T10:00:00Z'),
}

describe('SupportInboxService', () => {
    let service: SupportInboxService

    beforeEach(() => {
        jest.clearAllMocks()
        service = new SupportInboxService()
    })

    it('merges the three sources newest first with names, not ids', async () => {
        mockPrisma({
            reports: [report],
            feedback: [feedback],
            help: [help],
            guilds: [{ discordId: '506449193762684958', name: 'Draaxus Hub' }],
        })

        const items = await service.list()

        expect(items.map((i) => i.source)).toEqual([
            'help',
            'feedback',
            'report',
        ])
        expect(items[0]).toMatchObject({
            authorName: 'Draaxus',
            title: 'No /remove',
            attachmentCount: 1,
            link: 'https://discord.com/channels/222/333/111',
        })
        expect(items[1]).toMatchObject({
            guildName: 'Draaxus Hub',
            title: 'bug',
            detail: '/queue',
            status: 'fixed',
        })
        expect(items[2]).toMatchObject({ hasImage: true, status: 'triaged' })
        expect(JSON.stringify(items[1])).not.toContain('506449193762684958')
    })

    it('filters by source', async () => {
        const prisma = mockPrisma({ help: [help] })

        const items = await service.list({ source: 'help' })

        expect(items).toHaveLength(1)
        expect(prisma.supportReport.findMany).not.toHaveBeenCalled()
        expect(prisma.userFeedback.findMany).not.toHaveBeenCalled()
    })

    it('maps status filters per source', async () => {
        const prisma = mockPrisma({})

        await service.list({ status: 'new' })
        expect(prisma.userFeedback.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { status: 'open' } }),
        )
        expect(prisma.supportHelpMessage.findMany).toHaveBeenCalled()

        jest.clearAllMocks()
        await service.list({ status: 'fixed' })
        expect(prisma.supportReport.findMany).not.toHaveBeenCalled()
        expect(prisma.supportHelpMessage.findMany).not.toHaveBeenCalled()
        expect(prisma.userFeedback.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { status: { in: ['fixed', 'notified'] } },
            }),
        )

        jest.clearAllMocks()
        await service.list({ status: 'dismissed' })
        expect(prisma.userFeedback.findMany).not.toHaveBeenCalled()
        expect(prisma.supportHelpMessage.findMany).not.toHaveBeenCalled()
        expect(prisma.supportReport.findMany).toHaveBeenCalled()
    })

    it('caps the merged list at take', async () => {
        mockPrisma({ reports: [report], feedback: [feedback], help: [help] })

        const items = await service.list({ take: 2 })

        expect(items).toHaveLength(2)
    })
})
