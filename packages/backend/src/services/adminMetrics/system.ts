import {
    type AdminCheck,
    type AdminSystem,
    OPS_LIVE_SESSIONS_KEY,
} from '@lucky/shared/constants'
import { redisClient } from '@lucky/shared/services'
import type { Db } from './db'
import { createErrorSource } from '../operations'

export function resolveBackendVersion(env: NodeJS.ProcessEnv): string {
    const semver = env.npm_package_version?.trim()
    if (semver) return semver
    const sha = env.COMMIT_SHA?.trim()
    return sha ? `commit ${sha.slice(0, 7)}` : 'unknown'
}

const CHECK_TIMEOUT_MS = 3_000

/** Stops waiting after `ms`; the operation itself is not cancelled. */
async function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined
    try {
        return await Promise.race([
            work,
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error('timeout')), ms)
            }),
        ])
    } finally {
        clearTimeout(timer)
    }
}

// Not cancelling is fine here: adminMetrics.system() sits behind the 60 s
// cache with in-flight dedup, so at most one set of probes runs per minute.
async function timed(
    name: string,
    run: () => Promise<string | null>,
): Promise<AdminCheck> {
    const started = Date.now()
    try {
        const detail = await withDeadline(run(), CHECK_TIMEOUT_MS)
        return { name, ok: true, detail, latencyMs: Date.now() - started }
    } catch (error) {
        return {
            name,
            ok: false,
            // The class of failure only: messages can carry hosts or paths.
            detail: error instanceof Error ? error.name : 'error',
            latencyMs: Date.now() - started,
        }
    }
}

export function snapshotAgeSeconds(
    raw: string | null,
    now: Date,
): number | null {
    if (!raw) return null
    try {
        const generatedAt = (JSON.parse(raw) as { generatedAt?: string })
            .generatedAt
        const at = generatedAt ? Date.parse(generatedAt) : NaN
        if (Number.isNaN(at)) return null
        return Math.max(0, Math.round((now.getTime() - at) / 1000))
    } catch {
        return null
    }
}

export async function buildSystem(
    db: Db,
    now: Date,
    env: NodeJS.ProcessEnv = process.env,
): Promise<AdminSystem> {
    let snapshotRaw: string | null = null
    const [postgres, redis, toggles] = await Promise.all([
        timed('postgres', async () => {
            await db.$queryRaw`SELECT 1`
            return null
        }),
        timed('redis', async () => {
            // A raw PING: the wrapper's get() hides failures as null and
            // would count a miss in the cache metrics.
            const client = redisClient.getClient()
            if (!redisClient.isHealthy() || !client) {
                throw new Error('not connected')
            }
            await client.ping()
            return null
        }),
        // Optional detail: a database outage must still return the checks.
        withDeadline(
            db.globalFeatureToggle.findMany({ select: { enabled: true } }),
            CHECK_TIMEOUT_MS,
        ).catch(() => [] as Array<{ enabled: boolean }>),
    ])
    if (redis.ok) {
        try {
            snapshotRaw = await redisClient.get(OPS_LIVE_SESSIONS_KEY)
        } catch {
            snapshotRaw = null
        }
    }
    const age = snapshotAgeSeconds(snapshotRaw, now)
    const snapshot: AdminCheck = {
        name: 'live_snapshot',
        ok: age !== null,
        detail: age === null ? 'no snapshot' : null,
        latencyMs: null,
    }
    return {
        generatedAt: now.toISOString(),
        backend: {
            version: resolveBackendVersion(env),
            release: env.SENTRY_RELEASE || env.COMMIT_SHA || null,
            uptimeSeconds: Math.round(process.uptime()),
            nodeVersion: process.version,
            environment: env.NODE_ENV ?? 'development',
        },
        checks: [postgres, redis, snapshot],
        liveSnapshotAgeSeconds: age,
        errorSource: createErrorSource(env).name,
        globalToggles: {
            total: toggles.length,
            enabled: toggles.filter((t) => t.enabled).length,
        },
    }
}
