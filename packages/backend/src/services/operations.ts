import { redisClient } from '@lucky/shared/services'
import {
    OPS_LIVE_SESSIONS_KEY,
    type OpsLiveSessionsSnapshot,
} from '@lucky/shared/constants'

/**
 * Read-only sources for the admin panel's Operations section. Nothing here is
 * stored: live sessions are the bot's own short-lived Redis snapshot, and
 * recent errors are asked of whichever error tracker OPS_ERROR_SOURCE names.
 * Moving hosts or trackers is a config change, not a migration.
 */

export type LiveSessionsReading =
    | { available: true; snapshot: OpsLiveSessionsSnapshot }
    | { available: false; reason: 'no_snapshot' | 'unreadable' }

export async function readLiveSessions(): Promise<LiveSessionsReading> {
    let raw: string | null
    try {
        raw = await redisClient.get(OPS_LIVE_SESSIONS_KEY)
    } catch {
        return { available: false, reason: 'unreadable' }
    }
    if (!raw) return { available: false, reason: 'no_snapshot' }
    try {
        const snapshot = JSON.parse(raw) as OpsLiveSessionsSnapshot
        if (!Array.isArray(snapshot?.sessions)) {
            return { available: false, reason: 'unreadable' }
        }
        return { available: true, snapshot }
    } catch {
        return { available: false, reason: 'unreadable' }
    }
}

// ---------------------------------------------------------------------------
// Recent errors

export type OpsIssue = {
    id: string
    shortId: string
    title: string
    culprit: string
    level: string
    count: number
    userCount: number
    firstSeen: string
    lastSeen: string
    permalink: string
}

export type ErrorsReading =
    | { source: string; available: true; issues: OpsIssue[] }
    | {
          source: string
          available: false
          reason: 'not_configured' | 'request_failed'
      }

export interface ErrorSource {
    readonly name: string
    recentIssues(): Promise<ErrorsReading>
}

class NoErrorSource implements ErrorSource {
    readonly name = 'none'
    async recentIssues(): Promise<ErrorsReading> {
        return { source: this.name, available: false, reason: 'not_configured' }
    }
}

type SentryConfig = {
    apiUrl: string
    token: string
    org: string
    project: string
    fetchImpl: typeof fetch
}

type SentryIssue = {
    id?: string
    shortId?: string
    title?: string
    culprit?: string
    level?: string
    count?: string | number
    userCount?: number
    firstSeen?: string
    lastSeen?: string
    permalink?: string
}

const SENTRY_TIMEOUT_MS = 8_000

export class SentryErrorSource implements ErrorSource {
    readonly name = 'sentry'

    constructor(private readonly config: SentryConfig) {}

    async recentIssues(): Promise<ErrorsReading> {
        const { apiUrl, token, org, project, fetchImpl } = this.config
        const url = new URL(
            `/api/0/projects/${encodeURIComponent(org)}/${encodeURIComponent(project)}/issues/`,
            apiUrl,
        )
        url.searchParams.set('query', 'is:unresolved lastSeen:-24h')
        url.searchParams.set('statsPeriod', '24h')
        url.searchParams.set('sort', 'freq')
        url.searchParams.set('limit', '10')
        try {
            const response = await fetchImpl(url, {
                headers: { Authorization: `Bearer ${token}` },
                signal: AbortSignal.timeout(SENTRY_TIMEOUT_MS),
            })
            if (!response.ok) {
                return {
                    source: this.name,
                    available: false,
                    reason: 'request_failed',
                }
            }
            const body = (await response.json()) as unknown
            if (!Array.isArray(body)) {
                return {
                    source: this.name,
                    available: false,
                    reason: 'request_failed',
                }
            }
            return {
                source: this.name,
                available: true,
                issues: (body as SentryIssue[]).map(toOpsIssue),
            }
        } catch {
            return {
                source: this.name,
                available: false,
                reason: 'request_failed',
            }
        }
    }
}

function toOpsIssue(issue: SentryIssue): OpsIssue {
    return {
        id: String(issue.id ?? ''),
        shortId: issue.shortId ?? '',
        title: issue.title ?? '',
        culprit: issue.culprit ?? '',
        level: issue.level ?? 'error',
        count: Number(issue.count ?? 0) || 0,
        userCount: issue.userCount ?? 0,
        firstSeen: issue.firstSeen ?? '',
        lastSeen: issue.lastSeen ?? '',
        permalink: issue.permalink ?? '',
    }
}

/**
 * OPS_ERROR_SOURCE picks the tracker: "sentry" (the default when
 * SENTRY_API_TOKEN is set) or "none". Sentry needs SENTRY_API_TOKEN (read
 * scope event:read), SENTRY_ORG and SENTRY_PROJECT; SENTRY_API_URL defaults
 * to https://sentry.io (set the regional host, e.g. https://us.sentry.io, if
 * needed).
 */
const envValue = (env: NodeJS.ProcessEnv, key: string): string =>
    env[key]?.trim() ?? ''

export function createErrorSource(
    env: NodeJS.ProcessEnv = process.env,
    fetchImpl: typeof fetch = fetch,
): ErrorSource {
    const token = envValue(env, 'SENTRY_API_TOKEN')
    const choice = (
        envValue(env, 'OPS_ERROR_SOURCE') || (token ? 'sentry' : 'none')
    ).toLowerCase()
    const org = envValue(env, 'SENTRY_ORG')
    const project = envValue(env, 'SENTRY_PROJECT')
    if (choice !== 'sentry' || !token || !org || !project) {
        return new NoErrorSource()
    }
    return new SentryErrorSource({
        apiUrl: envValue(env, 'SENTRY_API_URL') || 'https://sentry.io',
        token,
        org,
        project,
        fetchImpl,
    })
}

// One reading a minute is plenty for a human looking at a panel, and keeps
// the tracker's rate limit out of reach.
const ERRORS_CACHE_MS = 60_000
let cached: { at: number; reading: ErrorsReading } | null = null

export async function readRecentErrors(
    source: ErrorSource = createErrorSource(),
    now = Date.now(),
): Promise<ErrorsReading> {
    if (
        cached &&
        cached.reading.source === source.name &&
        now - cached.at < ERRORS_CACHE_MS
    ) {
        return cached.reading
    }
    const reading = await source.recentIssues()
    cached = { at: now, reading }
    return reading
}

export function resetOperationsCacheForTests(): void {
    cached = null
}
