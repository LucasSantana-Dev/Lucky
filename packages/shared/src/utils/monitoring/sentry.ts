import * as Sentry from '@sentry/node'
import { infoLog } from '../general/log'
import { registerLogSink } from '../general/log/sink'

// Registers this module's Sentry calls with the logger instead of the logger
// importing Sentry. Function declarations below are hoisted, so this runs
// with all four already defined, as soon as this module is loaded.
registerLogSink({
    captureException,
    captureMessage,
    addBreadcrumb,
    logToSentry,
})

export interface InitializeSentryOptions {
    appName?: string
    serviceName?: string
    environment?: string
    release?: string
    serverName?: string
    tracesSampleRate?: number
    tags?: Record<string, string>
}

function isDevelopmentEnvironment(): boolean {
    return (process.env.NODE_ENV ?? 'development') === 'development'
}

export function isSentryEnabled(): boolean {
    if (process.env.SENTRY_ENABLED === 'false') {
        return false
    }

    if (!process.env.SENTRY_DSN) {
        return false
    }

    return !isDevelopmentEnvironment()
}

function getSanitizedExtra(
    extras?: Record<string, unknown>,
): Record<string, unknown> | undefined {
    if (!extras) {
        return undefined
    }

    const sanitizedExtras = { ...extras }

    delete sanitizedExtras.password
    delete sanitizedExtras.token
    delete sanitizedExtras.secret

    return sanitizedExtras
}

function resolveSampleRate(
    explicitValue: number | undefined,
    envValue: string | undefined,
    fallbackValue: number,
): number {
    if (explicitValue !== undefined) {
        return explicitValue
    }

    if (envValue) {
        const parsedValue = Number(envValue)

        if (!Number.isNaN(parsedValue)) {
            return parsedValue
        }
    }

    return fallbackValue
}

function getSentryEnvironment(options: InitializeSentryOptions): string {
    return (
        options.environment ??
        process.env.SENTRY_ENVIRONMENT ??
        process.env.NODE_ENV ??
        'development'
    )
}

function getSentryMetadata(options: InitializeSentryOptions): {
    appName: string | undefined
    serviceName: string | undefined
    release: string | undefined
    serverName: string | undefined
} {
    return {
        appName: options.appName ?? process.env.SENTRY_APP_NAME,
        serviceName: options.serviceName ?? process.env.SENTRY_SERVICE_NAME,
        release: options.release ?? process.env.SENTRY_RELEASE,
        serverName:
            options.serverName ??
            process.env.SENTRY_SERVER_NAME ??
            process.env.HOSTNAME,
    }
}

function getSentryTags(
    options: InitializeSentryOptions,
    appName: string | undefined,
    serviceName: string | undefined,
): Record<string, string> {
    return {
        ...(appName ? { app: appName } : {}),
        ...(serviceName ? { service: serviceName } : {}),
        ...options.tags,
    }
}

function logSentrySkip(message: string): void {
    infoLog({ message })
}

/**
 * Capture an exception in Sentry
 * @param error The error to capture
 * @param extras Additional data to include with the exception
 * @param fingerprint Optional stable grouping key. It replaces Sentry's default
 *   grouping (exception type, message, stack), so every error passed with the
 *   same array merges into one issue regardless of message or stack. Use it
 *   only for well-defined root-cause classes (#2876); omit it to keep default
 *   grouping.
 * @returns The Sentry event id, or `undefined` when Sentry is disabled. Lets
 * callers (e.g. the "Report this" button on command errors, #2477) carry the
 * event id as user-visible context without a separate Sentry lookup.
 */
export function captureException(
    error: Error,
    extras?: Record<string, unknown>,
    fingerprint?: string[],
): string | undefined {
    if (!isSentryEnabled()) {
        return undefined
    }

    return Sentry.captureException(error, {
        extra: getSanitizedExtra(extras),
        ...(fingerprint ? { fingerprint } : {}),
    })
}

/**
 * Capture a message in Sentry
 * @param message The message to capture
 * @param level The severity level
 * @param extras Additional data to include with the message
 */
export function captureMessage(
    message: string,
    level: Sentry.SeverityLevel = 'info',
    extras?: Record<string, unknown>,
): void {
    if (!isSentryEnabled()) {
        return
    }

    Sentry.captureMessage(message, {
        level,
        extra: getSanitizedExtra(extras),
    })
}

// Above this many keys, entries whose window has passed are dropped.
const MAX_THROTTLE_KEYS = 100
const throttledCaptures = new Map<string, { at: number; windowMs: number }>()

function dropExpiredThrottleKeys(now: number): void {
    for (const [key, { at, windowMs }] of throttledCaptures) {
        if (now - at >= windowMs) throttledCaptures.delete(key)
    }
}

/**
 * Capture a message in Sentry at most once per `windowMs` for a given `key`,
 * so a sustained failure (e.g. a Redis outage hit on every request) raises one
 * alert instead of flooding Sentry. Returns true when the message was captured.
 * @param key Throttle bucket — repeats within the window for the same key are dropped
 * @param message The message to capture
 * @param level The severity level
 * @param extras Additional data to include (sanitized before send)
 * @param windowMs Minimum gap between captures for this key (default 60s)
 */
export function captureMessageThrottled(
    key: string,
    message: string,
    level: Sentry.SeverityLevel = 'warning',
    extras?: Record<string, unknown>,
    windowMs = 60_000,
): boolean {
    // Check enablement first: a disabled call must not touch the throttle map,
    // otherwise it pollutes the window and could suppress the first real capture
    // if Sentry is re-enabled before the window elapses. Also keeps the return
    // contract honest (true only when actually captured).
    if (!isSentryEnabled()) {
        return false
    }
    const now = Date.now()
    const last = throttledCaptures.get(key)?.at
    if (last !== undefined && now - last < windowMs) {
        return false
    }
    throttledCaptures.set(key, { at: now, windowMs })
    if (throttledCaptures.size > MAX_THROTTLE_KEYS) dropExpiredThrottleKeys(now)
    captureMessage(message, level, extras)
    return true
}

/**
 * Prometheus scrapes and container health checks. In 14 days they were 96% of
 * the server traces (300k of 312k), each one recorded with its queries.
 */
const PROBE_PATHS = new Set(['/metrics', '/healthz', '/api/health'])

function isProbeRequest(attributes?: Record<string, unknown>): boolean {
    return (
        attributes?.['sentry.op'] === 'http.server' &&
        PROBE_PATHS.has(String(attributes['url.path']))
    )
}

/** Redis spans carry the whole key, and a session key holds the session id. */
const SESSION_KEY = /webapp:session:[^\s"',]+/g

function redactSessionKeys(value: string): string {
    return value.replace(SESSION_KEY, 'webapp:session:[redacted]')
}

/**
 * Initialize Sentry monitoring with appropriate configuration
 */
export function initializeSentry(options: InitializeSentryOptions = {}): void {
    if (!process.env.SENTRY_DSN) {
        if (process.env.NODE_ENV === 'production') {
            logSentrySkip('Sentry DSN not configured, skipping initialization')
        }
        return
    }

    if (process.env.SENTRY_ENABLED === 'false') {
        logSentrySkip('Sentry explicitly disabled, skipping initialization')
        return
    }

    if (isDevelopmentEnvironment()) {
        return
    }

    const environment = getSentryEnvironment(options)
    const tracesSampleRate = resolveSampleRate(
        options.tracesSampleRate,
        process.env.SENTRY_TRACES_SAMPLE_RATE,
        0.1,
    )
    const { appName, serviceName, release, serverName } =
        getSentryMetadata(options)

    Sentry.init({
        dsn: process.env.SENTRY_DSN,
        environment,
        release,
        serverName,
        tracesSampler: ({ attributes, inheritOrSampleWith }) =>
            isProbeRequest(attributes)
                ? 0
                : inheritOrSampleWith(tracesSampleRate),
        beforeSendSpan(span) {
            span.name = redactSessionKeys(span.name)
            for (const [key, value] of Object.entries(span.attributes ?? {})) {
                if (typeof value === 'string') {
                    span.attributes[key] = redactSessionKeys(value)
                }
            }
            return span
        },
        integrations: [],
        // The ~1160 infoLog/warnLog/debugLog calls only became BREADCRUMBS, and a
        // breadcrumb shows up attached to an error event: with no error, none of it
        // existed in Sentry. With this, a log becomes a record of its own, queryable on
        // its own. Sentry 11 removed `enableLogs`: logs are on by default.
        initialScope: {
            tags: getSentryTags(options, appName, serviceName),
        },
        beforeSend(event) {
            event.extra = getSanitizedExtra(event.extra)
            return event
        },
        // `beforeSend` does NOT run for logs: logs have their own hook. Without this,
        // attributes would skip the sanitisation error events already get, and enabling
        // logs would have opened a fresh path for sensitive data to leave.
        beforeSendLog(log) {
            log.attributes = getSanitizedExtra(
                log.attributes as Record<string, unknown> | undefined,
            ) as typeof log.attributes
            return log
        },
    })

    infoLog({
        message: 'Sentry monitoring initialized',
        data: {
            environment,
            release,
            serverName,
            appName,
            serviceName,
        },
    })
}

export async function flushSentry(timeout = 2000): Promise<boolean> {
    if (!isSentryEnabled()) {
        return false
    }

    return Sentry.flush(timeout)
}

/**
 * Add breadcrumb for debugging
 */
export function addBreadcrumb(
    message: string,
    category?: string,
    level?: 'debug' | 'info' | 'warning' | 'error' | 'fatal',
    data?: Record<string, unknown>,
): void {
    if (!isSentryEnabled()) {
        return
    }

    Sentry.addBreadcrumb({
        message,
        category: category ?? 'general',
        level: level ?? 'info',
        data,
    })
}

/**
 * Monitor command execution
 */
export function monitorCommandExecution(
    commandName: string,
    userId: string,
    guildId?: string,
): void {
    addBreadcrumb(`Command executed: ${commandName}`, 'command', 'info')

    if (isSentryEnabled()) {
        Sentry.setContext('command', {
            name: commandName,
            userId,
            guildId,
        })
    }
}

/**
 * Monitor interaction handling
 */
export function monitorInteractionHandling(
    interactionType: string,
    userId: string,
    guildId?: string,
): void {
    addBreadcrumb(
        `Interaction handled: ${interactionType}`,
        'interaction',
        'info',
    )

    if (isSentryEnabled()) {
        Sentry.setContext('interaction', {
            type: interactionType,
            userId,
            guildId,
        })
    }
}

/**
 * Emits a structured LOG to Sentry, separate from the error event.
 *
 * It exists so the shared logger has a single exit point, instead of each of the ~1160
 * call sites knowing about the SDK. Silent by construction: telemetry that takes the
 * process down would be worse than no telemetry.
 */
export function logToSentry(
    level: 'debug' | 'info' | 'warn' | 'error',
    message: string,
    attributes?: Record<string, unknown>,
): void {
    try {
        Sentry.logger[level](message, attributes)
    } catch {
        // swallowed on purpose: see the note above
    }
}

/**
 * Runs `fn` in an ISOLATED Sentry scope carrying whoever triggered the interaction.
 *
 * The isolation is not a detail: `Sentry.setUser` on the global scope applies process-wide,
 * and the bot serves many guilds at the same time. Without it, one user's error would be
 * stamped with another user's id, which is worse than having no user at all: wrong data
 * wearing the face of right data.
 *
 * **Only the `id` travels.** No username, nickname, avatar or email, and `sendDefaultPii`
 * stays `false`. A Discord id already shows up in any mention, and it is what Sentry needs
 * to count how many distinct PEOPLE an error hit, which was the question left unanswered
 * while every issue read `Users: 0`.
 *
 * If this ever has to be anonymous, the swap is one line: pass a hash of the id instead.
 * Unique counts still hold; per-user investigation does not.
 */
export function withSentryRequestScope<T>(
    ctx: { userId?: string; guildId?: string; correlationId?: string },
    fn: () => T,
): T {
    return Sentry.withIsolationScope(() => {
        if (ctx.userId) Sentry.setUser({ id: ctx.userId })
        if (ctx.guildId) Sentry.setTag('guildId', ctx.guildId)
        if (ctx.correlationId) Sentry.setTag('correlationId', ctx.correlationId)
        return fn()
    })
}
