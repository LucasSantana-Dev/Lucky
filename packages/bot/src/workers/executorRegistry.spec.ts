import { registerExecutor, getExecutor } from './executorRegistry'
import type {
    BatchJobExecutor,
    BatchJobType,
} from '@lucky/shared/services/batch'

function fakeExecutor(jobType: BatchJobType): BatchJobExecutor {
    return {
        jobType,
        estimateMinutes: () => 1,
        execute: async () => ({}),
    }
}

describe('executorRegistry', () => {
    it('returns null for an unregistered type', () => {
        expect(getExecutor('purge_batch')).toBeNull()
    })

    it('registers and retrieves an executor by job type', () => {
        const exec = fakeExecutor('bulk_ban')
        registerExecutor(exec)
        expect(getExecutor('bulk_ban')).toBe(exec)
    })

    it('overwrites a previously-registered executor for the same type', () => {
        const first = fakeExecutor('bulk_kick')
        const second = fakeExecutor('bulk_kick')
        registerExecutor(first)
        registerExecutor(second)
        expect(getExecutor('bulk_kick')).toBe(second)
    })
})
