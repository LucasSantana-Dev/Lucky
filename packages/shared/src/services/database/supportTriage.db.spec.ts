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
    const history = getPrismaClient().supportReportTransition
    const id = randomUUID()
    const count = () => reports.count({ where: { id, status: 'new' } })
    await reports.create({ data: { id, context: 'synthetic', surface: 'web' } })
    try {
        expect(await count()).toBe(1)
        expect(await service.updateStatus(id, 'new', 'read', 0)).toBe(true)
        expect(await service.updateStatus(id, 'new', 'resolved', 0)).toBe(false)
        let revision = 1
        for (const [from, to] of [
            ['read', 'triaged'],
            ['triaged', 'backlog'],
            ['backlog', 'resolved'],
        ] as const) {
            expect(await service.updateStatus(id, from, to, revision++)).toBe(
                true,
            )
            expect(await count()).toBe(0)
        }
        expect(
            await service.updateStatus(id, 'resolved', 'new', revision),
        ).toBe(true)
        expect(await count()).toBe(1)
        // A tab opened at revision zero still sees 'new' after reopening.
        expect(await service.updateStatus(id, 'new', 'resolved', 0)).toBe(false)
        expect(await count()).toBe(1)
        const changes = await history.findMany({
            where: { reportId: id },
            orderBy: { revision: 'asc' },
        })
        expect(
            changes.map((c) => [c.revision, c.fromStatus, c.toStatus]),
        ).toEqual([
            [1, 'new', 'read'],
            [2, 'read', 'triaged'],
            [3, 'triaged', 'backlog'],
            [4, 'backlog', 'resolved'],
            [5, 'resolved', 'new'],
        ])
        expect(changes.every((c) => c.changedAt instanceof Date)).toBe(true)
    } finally {
        await reports.delete({ where: { id } })
    }
    expect(await history.count({ where: { reportId: id } })).toBe(0)
})
