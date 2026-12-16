import * as Sentry from '@sentry/react'
import { useEffect } from 'react'
import {
    createRoutesFromChildren,
    matchRoutes,
    useLocation,
    useNavigationType,
} from 'react-router-dom'
import { STALE_CHUNK_RELOAD_KEY } from './staleChunkReload'

const STALE_CHUNK_MESSAGE =
    /Failed to fetch dynamically imported module|Importing a module script failed|Unable to preload CSS|error loading dynamically imported module/
const NETWORK_FAILURE_MESSAGE = /Unable to connect to the server/
const RELOAD_WINDOW_MS = 10_000

type EventLike = {
    message?: string
    exception?: { values?: Array<{ type?: string; value?: string }> }
}

/**
 * True for events that are noise, not defects: a lazy-chunk import error in
 * the seconds after staleChunkReload triggered a reload (LUCKY-9J), and the
 * client-side network failure from the API client (LUCKY-99). The same chunk
 * error outside that window still reports. A throwing storage counts as no
 * stamp.
 */
export function shouldDropEvent(
    event: EventLike,
    storage: Pick<Storage, 'getItem'>,
    now: number,
): boolean {
    // Linked errors (causes) are prepended, so the outermost thrown error is
    // the last entry; only it decides whether the event is noise.
    const values = event.exception?.values ?? []
    const message = values.at(-1)?.value ?? ''
    if (NETWORK_FAILURE_MESSAGE.test(message)) return true
    if (!STALE_CHUNK_MESSAGE.test(message)) return false
    try {
        const at = Number(storage.getItem(STALE_CHUNK_RELOAD_KEY)) || 0
        const age = now - at
        return at > 0 && age >= 0 && age < RELOAD_WINDOW_MS
    } catch {
        return false
    }
}

/** window.sessionStorage itself throws when storage is blocked (Safari, sandboxed iframes). */
function safeSessionStorage(): Pick<Storage, 'getItem'> {
    try {
        return window.sessionStorage
    } catch {
        return { getItem: () => null }
    }
}

/**
 * Initialize the Sentry browser SDK. Safe to call once at module top before
 * React mounts (idempotent; no-op when SENTRY_DSN is missing).
 *
 * Wires:
 *   - Error reporting (uncaught + unhandled promise rejections)
 *   - browserTracingIntegration with React Router v7 instrumentation so
 *     route changes become transactions
 *
 * All sample rates and the DSN are configurable via Vite env vars so we
 * can tune ramp-up without code changes.
 */
export function initSentry(): void {
    const dsn = import.meta.env.VITE_SENTRY_DSN
    if (!dsn) return

    Sentry.init({
        dsn,
        environment:
            import.meta.env.VITE_SENTRY_ENVIRONMENT ?? import.meta.env.MODE,
        release:
            import.meta.env.VITE_SENTRY_RELEASE ??
            import.meta.env.VITE_COMMIT_SHA,
        integrations: [
            Sentry.reactRouterV7BrowserTracingIntegration({
                useEffect,
                useLocation,
                useNavigationType,
                createRoutesFromChildren,
                matchRoutes,
            }),
        ],
        beforeSend: (event) =>
            shouldDropEvent(event, safeSessionStorage(), Date.now())
                ? null
                : event,
        tracesSampleRate: Number(
            import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE ?? 0.1,
        ),
        tracePropagationTargets: [
            'localhost',
            /^\//,
            /^https:\/\/lucassantana\.tech\//,
            /^https:\/\/luk-homeserver\.com\.br\//,
        ],
    })

    watchCspViolations()
}

let cspWatcherInstalled = false

/**
 * Forward CSP violation reports to Sentry so the Report-Only measurement
 * window (#1283) has data without a dedicated report-uri endpoint. Each
 * distinct directive+URI pair is reported once per page load. Installs the
 * listener at most once, keeping initSentry idempotent.
 */
function watchCspViolations(): void {
    if (cspWatcherInstalled) return
    cspWatcherInstalled = true

    const seen = new Set<string>()
    window.addEventListener('securitypolicyviolation', (event) => {
        const key = `${event.violatedDirective}|${event.blockedURI}`
        if (seen.has(key)) return
        seen.add(key)

        Sentry.captureMessage(
            `CSP ${event.disposition}: ${event.violatedDirective} blocked ${event.blockedURI}`,
            {
                level: 'warning',
                tags: { cspDirective: event.violatedDirective },
                extra: {
                    blockedURI: event.blockedURI,
                    documentURI: event.documentURI,
                    sourceFile: event.sourceFile,
                    lineNumber: event.lineNumber,
                    disposition: event.disposition,
                },
            },
        )
    })
}

/**
 * Forward an error to Sentry without surfacing it to the user. Use from
 * catch blocks where the existing UI already shows an error state.
 */
export function captureFrontendException(
    error: unknown,
    context?: Record<string, unknown>,
): void {
    Sentry.captureException(error, context ? { extra: context } : undefined)
}

/**
 * Report a handled error: forward it to Sentry and echo it to the console
 * for local visibility (capture is a no-op without a DSN, e.g. in dev).
 * Use instead of bare console.error in catch blocks — the frontend
 * `no-console` lint rule enforces this.
 */
export function reportError(
    message: string,
    error: unknown,
    context?: Record<string, unknown>,
): void {
    captureFrontendException(error, { message, ...context })
    // eslint-disable-next-line no-console -- the one sanctioned console echo
    console.error(message, error)
}
