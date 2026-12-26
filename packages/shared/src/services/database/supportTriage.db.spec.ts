import { afterAll, expect, it } from '@jest/globals'
import { randomUUID } from 'node:crypto'
import {
    getPrismaClient,
    disconnectPrisma,
} from '../../utils/database/prismaClient.js'
import { SupportReportService } from '../SupportReportService.js'
const { hostname } = new URL(process.env.DATABASE_URL ?? '')
if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname))
    throw new Error('Requires a disposable local database')
afterAll(disconnectPrisma)
it('counts only new reports across triage, a stale write and reopening', async () => {
    const reports = getPrismaClient().supportReport
    const service = new SupportReportService()
    const id = randomUUID()
    const count = () => reports.count({ where: { id, status: 'new' } })
    await reports.create({ data: { id, context: 'synthetic', surface: 'web' } })
    try {
        expect(await count()).toBe(1)
        expect(await service.updateStatus(id, 'new', 'read')).toBe(true)
        expect(await service.updateStatus(id, 'new', 'resolved')).toBe(false)
        for (const [from, to] of [
            ['read', 'triaged'],
            ['triaged', 'backlog'],
            ['backlog', 'resolved'],
        ] as const) {
            expect(await service.updateStatus(id, from, to)).toBe(true)
            expect(await count()).toBe(0)
        }
        expect(await service.updateStatus(id, 'resolved', 'new')).toBe(true)
        expect(await count()).toBe(1)
    } finally {
        await reports.delete({ where: { id } })
    }
})
