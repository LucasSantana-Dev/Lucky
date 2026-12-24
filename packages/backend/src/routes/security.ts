import express, {
    type Express,
    type NextFunction,
    type Request,
    type Response,
} from 'express'
import rateLimit from 'express-rate-limit'
import { warnLog } from '@lucky/shared/utils'
import { captureMessageThrottled } from '@lucky/shared/utils/monitoring'
import { cspViolationsTotal } from '../utils/prometheus'

/**
 * Same-origin sink for CSP violation reports (#1283).
 *
 * The CSP `report-uri` directive (set in nginx.conf and by helmet) points browsers here so violations are
 * collected centrally instead of only surfacing in each user's console. Reports
 * are logged (greppable `csp-violation`) and forwarded to Sentry — the ADR's
 * intended destination — without committing the Sentry DSN to nginx.
 *
 * Security posture for an unauthenticated public endpoint: a dedicated strict
 * rate limit, a small body cap, and a field allowlist (never log/forward
 * arbitrary attacker-supplied JSON).
 */

// CSP reports are low-volume on legitimate page loads; cap hard to keep an
// open endpoint from flooding logs or Sentry.
const cspReportLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
})

// Browsers POST violations as `application/csp-report` (legacy report-uri) or
// `application/reports+json` (Reporting API). The global express.json() only
// parses application/json and leaves these untouched, so re-parse here.
const cspBodyParser = express.json({
    type: [
        'application/csp-report',
        'application/reports+json',
        'application/json',
    ],
    limit: '16kb',
})

const MAX_FIELD_LENGTH = 512
// Real browsers send one (or a tiny batch of) report(s) per POST. Cap hard so a
// crafted multi-report payload that fits under the body limit can't fan out into
// hundreds of log/Sentry writes in a single request.
const MAX_REPORTS_PER_REQUEST = 20
// How many of a request's reports are written out in its log record.
const MAX_LOGGED_REPORTS = 5

const str = (value: unknown): string | undefined =>
    typeof value === 'string' ? value.slice(0, MAX_FIELD_LENGTH) : undefined

// document-uri carries the full page URL; its query string can hold tokens/PII.
// Keep only the path-and-origin so secrets don't land in logs or Sentry.
const strNoQuery = (value: unknown): string | undefined =>
    typeof value === 'string'
        ? value.split('?')[0].slice(0, MAX_FIELD_LENGTH)
        : undefined

/**
 * Extract the report payload(s). Legacy report-uri sends `{ "csp-report": {…} }`;
 * the Reporting API sends an array of `{ type, body: {…} }`.
 */
const asRecord = (value: unknown): Record<string, unknown> | undefined =>
    value && typeof value === 'object'
        ? (value as Record<string, unknown>)
        : undefined

const extractReports = (body: unknown): Array<Record<string, unknown>> => {
    if (Array.isArray(body)) {
        return (body as unknown[])
            .map((entry) => {
                const record = asRecord(entry)
                return record && 'body' in record
                    ? asRecord(record.body)
                    : record
            })
            .filter((entry): entry is Record<string, unknown> => !!entry)
            .slice(0, MAX_REPORTS_PER_REQUEST)
    }
    const record = asRecord(body)
    if (record) {
        const wrapped = asRecord(record['csp-report'])
        return wrapped ? [wrapped] : [record]
    }
    return []
}

// Allowlist the fields we record, accepting both the kebab-case (report-uri)
// and camelCase (Reporting API) spellings.
const pickReportFields = (report: Record<string, unknown>) => ({
    documentUri: strNoQuery(report['document-uri'] ?? report['documentURL']),
    violatedDirective: str(
        report['violated-directive'] ??
            report['effective-directive'] ??
            report['effectiveDirective'],
    ),
    blockedUri: str(report['blocked-uri'] ?? report['blockedURL']),
    disposition: str(report['disposition']),
})

const KNOWN_DIRECTIVES = new Set([
    'default-src',
    'script-src',
    'script-src-elem',
    'script-src-attr',
    'style-src',
    'style-src-elem',
    'style-src-attr',
    'img-src',
    'font-src',
    'connect-src',
    'media-src',
    'frame-src',
    'worker-src',
    'object-src',
    'base-uri',
    'form-action',
    'frame-ancestors',
])
// A blocked third-party script, frame or form target can be a real injection
// attempt, so these always reach Sentry. For the rest (fonts, images, styles,
// connections) a foreign URL the app never loads is a browser extension.
const ALWAYS_REPORT_DIRECTIVES = new Set([
    'script-src',
    'script-src-elem',
    'script-src-attr',
    'object-src',
    'frame-src',
    'base-uri',
    'form-action',
    'frame-ancestors',
])

// Normalised origin (scheme + host + port) of a URL; ws/wss count as http/https
// and blob: URLs resolve to the origin they embed. Opaque CSP tokens (inline,
// eval, data, self...) have no origin.
const originOf = (value: string | undefined): string | undefined => {
    if (!value) return undefined
    try {
        let url = new URL(value)
        if (url.protocol === 'blob:') url = new URL(url.pathname)
        const protocol = { 'ws:': 'http:', 'wss:': 'https:' }[url.protocol]
        if (protocol) url.protocol = protocol
        return url.protocol === 'http:' || url.protocol === 'https:'
            ? url.origin
            : undefined
    } catch {
        return undefined
    }
}

// Own origin = same origin as the page, or an opaque token (inline, eval,
// data, self) which can only come from the page itself.
const isOwnOrigin = (fields: ReturnType<typeof pickReportFields>): boolean => {
    const blockedOrigin = originOf(fields.blockedUri)
    if (!blockedOrigin) return true
    return blockedOrigin === originOf(fields.documentUri)
}

// A browser tab opened on an API URL asks for /favicon.ico on the API host; that
// request is redirected to the SPA host, which img-src does not allow, so the
// block is reported (LUCKY-9A). The app never loads it, so it is only noise.
const isFaviconProbe = (
    directive: string,
    fields: ReturnType<typeof pickReportFields>,
): boolean => {
    if (directive !== 'img-src') return false
    try {
        return new URL(fields.blockedUri ?? '').pathname === '/favicon.ico'
    } catch {
        return false
    }
}

export function setupSecurityRoutes(app: Express): void {
    app.post(
        '/api/security/csp-report',
        cspReportLimiter,
        cspBodyParser,
        (req: Request, res: Response) => {
            try {
                const violations: Array<ReturnType<typeof pickReportFields>> =
                    []
                for (const raw of extractReports(req.body)) {
                    const fields = pickReportFields(raw)
                    // Ignore empty/garbage payloads — only act on a real violation.
                    if (!fields.violatedDirective && !fields.blockedUri)
                        continue

                    const directive = (fields.violatedDirective ?? '').split(
                        ' ',
                    )[0]
                    // Bounded set of names for metric labels and Sentry keys.
                    // The raw directive text stays in the logged fields.
                    const name = KNOWN_DIRECTIVES.has(directive)
                        ? directive
                        : 'other'
                    const own = isOwnOrigin(fields)
                    cspViolationsTotal
                        .labels(name, own ? 'own' : 'third_party')
                        .inc()
                    violations.push(fields)
                    if (!own && !ALWAYS_REPORT_DIRECTIVES.has(directive)) {
                        continue
                    }
                    if (own && isFaviconProbe(directive, fields)) continue
                    captureMessageThrottled(
                        `csp:${name}`,
                        `CSP violation: ${name} blocked ${fields.blockedUri ?? 'unknown'}`,
                        'warning',
                        fields,
                    )
                }
                // One record per request, whatever the size of the batch.
                if (violations.length > 0) {
                    warnLog({
                        message: 'csp-violation',
                        data: {
                            // Repeated flat: Sentry drops arrays of objects.
                            ...violations[0],
                            count: violations.length,
                            reports: violations.slice(0, MAX_LOGGED_REPORTS),
                        },
                    })
                }
            } catch {
                // A malformed report must never surface an error to the browser.
            }
            res.status(204).end()
        },
        // Route-scoped error handler: cspBodyParser throws a SyntaxError on
        // malformed JSON *before* the handler runs, which would otherwise reach
        // the global error handler and 500. Swallow it — a public report sink
        // must stay quiet (204) under malformed traffic.
        (_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
            res.status(204).end()
        },
    )
}
