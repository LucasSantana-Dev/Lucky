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

async function timed(
    name: string,
    run: () => Promise<string | null>,
): Promise<AdminCheck> {
    const started = Date.now()
    try {
        const detail = await run()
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
            if (!redisClient.isHealthy()) throw new Error('not connected')
            await redisClient.get('admin:ping')
            return null
        }),
        db.globalFeatureToggle.findMany({ select: { enabled: true } }),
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
