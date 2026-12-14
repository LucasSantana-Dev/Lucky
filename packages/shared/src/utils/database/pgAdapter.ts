import { PrismaPg } from '@prisma/adapter-pg'

const DEFAULT_POOL_MAX = 10
const MAX_POOL_MAX = 100

/** Pool size from DATABASE_POOL_MAX; invalid or non-positive or above 100 values fall back to 10. */
export function resolvePoolMax(raw = process.env.DATABASE_POOL_MAX): number {
    if (raw === undefined || !/^\d+$/.test(raw)) return DEFAULT_POOL_MAX
    const parsed = Number(raw)
    return parsed > 0 && parsed <= MAX_POOL_MAX ? parsed : DEFAULT_POOL_MAX
}

// How long a query may wait for a free pooled connection. pg waits forever
// by default, so when a burst (autoplay refills, the daily cleanup) took all
// connections, every other caller hung with it instead of failing and
// letting its own fallback run.
export const POOL_WAIT_TIMEOUT_MS = 15_000

/** Builds the Prisma pg adapter with an explicit pool size and wait limit. */
export function createPgAdapter(connectionString: string): PrismaPg {
    return new PrismaPg({
        connectionString,
        max: resolvePoolMax(),
        connectionTimeoutMillis: POOL_WAIT_TIMEOUT_MS,
    })
}
