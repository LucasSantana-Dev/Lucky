import { getPrismaClient } from '@lucky/shared/utils'

export type Db = ReturnType<typeof getPrismaClient>

/** count(*) and friends come back from $queryRaw as bigint. */
export function num(value: unknown): number {
    if (value === null || value === undefined) return 0
    if (typeof value === 'number') return value
    if (typeof value === 'bigint') return Number(value)
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
}

export function ratio(part: number, total: number): number {
    return total > 0 ? part / total : 0
}

export function iso(value: Date | string | null | undefined): string | null {
    if (!value) return null
    return (value instanceof Date ? value : new Date(value)).toISOString()
}
