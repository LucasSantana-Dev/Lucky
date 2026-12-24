import express, {
    type Express,
    type NextFunction,
    type Request,
    type Response,
} from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import { existsSync } from 'node:fs'
import path from 'path'
import { setupSessionMiddleware } from './session'
import { requestId } from './requestId'
import { requestLogger } from './requestLogger'
import { metricsMiddleware } from './metrics'
import { apiLimiter } from './rateLimit'
import { isBodyParserError } from './errorHandler'
import { getFrontendOrigins } from '../utils/frontendOrigin'
import { TOPGG_WEBHOOK_PATH } from '../utils/topggSignature'
import { AppError } from '../errors/AppError'

function isPublicHttpsOrigin(origin: string): boolean {
    try {
        const parsed = new URL(origin)
        const host = parsed.hostname.toLowerCase()
        return (
            parsed.protocol === 'https:' &&
            host !== 'localhost' &&
            host !== '127.0.0.1'
        )
    } catch {
        return false
    }
}

// lucky-api stays only while the old host redirects to the one origin
// (decisions/2026-12-09-one-origin-site-and-api.md); drop it with the host.
const FIRST_PARTY_DASHBOARD_HOSTS = new Set([
    'lucky.lucassantana.tech',
    'lucky-api.lucassantana.tech',
])

// Same matching as the router: any case, optional trailing slash.
const CSP_REPORT_PATH = /^\/api\/security\/csp-report\/?$/i

export function setupMiddleware(app: Express): void {
    const configuredOrigins = getFrontendOrigins()
    const isProduction = process.env.NODE_ENV === 'production'

    if (isProduction) {
        app.set('trust proxy', 1)
    }

    app.use(
        helmet({
            // Same enforced CSP as the serving edge (nginx) — the backend serves the SPA index.html fallback in
            // production (server.ts), so it must carry the same policy.
            // Flipped from Report-Only to enforce (PR 2 of #1283) after a
            // measurement window with zero violations across Sentry + the
            // /api/security/csp-report sink. report-uri stays on so blocked
            // resources keep reporting. See
            // decisions/2026-06-11-security-headers-placement.md
            contentSecurityPolicy: {
                useDefaults: false,
                reportOnly: false,
                directives: {
                    'default-src': ["'self'"],
                    'script-src': [
                        "'self'",
                        'https://static.cloudflareinsights.com',
                    ],
                    'style-src': ["'self'", "'unsafe-inline'"],
                    'font-src': ["'self'", 'data:'],
                    'img-src': [
                        "'self'",
                        'data:',
                        'blob:',
                        'https://cdn.discordapp.com',
                        'https://cdn.discord.com',
                        // Track cover art in the dashboard queue (LUCKY-7B); same
                        // hosts as COVER_HOSTS in the bot's recapCovers.ts.
                        'https://i.ytimg.com',
                        'https://img.youtube.com',
                        'https://i.scdn.co',
                        'https://mosaic.scdn.co',
                        'https://image-cdn-ak.spotifycdn.com',
                        'https://image-cdn-fa.spotifycdn.com',
                        'https://*.sndcdn.com',
                        'https://*.mzstatic.com',
                        // Deezer album art and artist photos: Deezer is the
                        // main catalog since #3613, so most covers live here.
                        'https://cdn-images.dzcdn.net',
                        'https://e-cdns-images.dzcdn.net',
                    ],
                    'connect-src': [
                        "'self'",
                        'https://api.luk-homeserver.com.br',
                        'https://*.sentry.io',
                        // Cloudflare Insights beacon sends data here; script
                        // loads from static.cloudflareinsights.com (script-src).
                        'https://cloudflareinsights.com',
                    ],
                    'worker-src': ["'self'", 'blob:'],
                    'frame-ancestors': ["'none'"],
                    'base-uri': ["'self'"],
                    'form-action': ["'self'"],
                    'object-src': ["'none'"],
                    'report-uri': ['/api/security/csp-report'],
                },
            },
            // TLS terminates at the Cloudflare Tunnel, which owns HSTS;
            // this app only ever sees plain HTTP behind the proxy
            hsts: false,
            frameguard: { action: 'deny' },
            referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
            // API images (e.g. support-report attachments) are embedded by
            // the web origin; same-origin CORP would block those loads
            crossOriginResourcePolicy: { policy: 'cross-origin' },
        }),
    )

    // In production a configured origin is trusted only over https and off
    // localhost, so an unset WEBAPP_FRONTEND_URL (default localhost:5173) or a
    // stray http entry never becomes a credentialed origin.
    const trustedConfiguredOrigins = isProduction
        ? configuredOrigins.filter(isPublicHttpsOrigin)
        : configuredOrigins

    const isAllowedOrigin = (origin: string): boolean => {
        if (trustedConfiguredOrigins.includes(origin)) {
            return true
        }

        try {
            const parsed = new URL(origin)
            const host = parsed.hostname.toLowerCase()

            // Localhost is only trusted off-production (local dev); never allow
            // it as a credentialed cross-origin in prod.
            if (
                !isProduction &&
                (host === 'localhost' || host === '127.0.0.1')
            ) {
                return true
            }

            // Only the dashboard's own hosts, over https. A wildcard on the
            // whole domain would hand credentialed API access to any sibling
            // subdomain (an XSS or takeover there becomes a session here), and a
            // page served over plain http can be rewritten in transit. Other
            // first-party origins go in WEBAPP_FRONTEND_URL (comma-separated).
            // Multi-tenant dev platforms stay out: ADR 2026-06-05-csrf-posture.
            return (
                parsed.protocol === 'https:' &&
                parsed.port === '' &&
                FIRST_PARTY_DASHBOARD_HOSTS.has(host)
            )
        } catch {
            return false
        }
    }

    app.use(
        cors({
            origin: (origin, callback) => {
                if (!origin || isAllowedOrigin(origin)) {
                    callback(null, true)
                    return
                }

                callback(AppError.forbidden('Not allowed by CORS'))
            },
            credentials: true,
            methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
            allowedHeaders: ['Content-Type', 'Authorization'],
            // The panel reads when the portrait unlock ends (cross-origin).
            exposedHeaders: ['X-Portrait-Unlocked-Until'],
        }),
    )

    app.use(requestId)
    app.use(requestLogger)
    app.use(metricsMiddleware)
    // The top.gg v1 webhook signs an HMAC over the EXACT bytes it sent, so the
    // handler needs the unparsed body. express.json() consumes the stream, and
    // re-serialising req.body would not reproduce those bytes (key order,
    // whitespace, unicode escapes). Capture is scoped to the one path that
    // needs it so no other request retains a second copy of its body.
    const parseJson = express.json({
        verify: (req, _res, buf) => {
            // Exact pathname, not a prefix: a public URL that merely
            // starts with this path has no route behind it and should not
            // retain a second copy of its body. The optional trailing
            // slash is included because Express (non-strict routing)
            // routes it to the same handler, and capturing nothing there
            // would fail verification on a delivery that did arrive.
            const requestPath = (req as { originalUrl?: string }).originalUrl
                ?.split('?')[0]
                ?.replace(/\/+$/, '')
            if (requestPath === TOPGG_WEBHOOK_PATH) {
                ;(req as { rawBody?: Buffer }).rawBody = Buffer.from(buf)
            }
        },
    })
    app.use((req: Request, res: Response, next: NextFunction): void => {
        // The CSP report route parses its own body under a smaller cap.
        if (CSP_REPORT_PATH.test(req.path)) {
            next()
            return
        }
        parseJson(req, res, next)
    })
    // A rejected body skips every route and its limiter, so count it here.
    app.use(
        (err: Error, req: Request, res: Response, next: NextFunction): void => {
            if (!isBodyParserError(err)) {
                next(err)
                return
            }
            void apiLimiter(req, res, (limiterError?: unknown) =>
                next(limiterError ?? err),
            )
        },
    )
    // No global urlencoded parser: no route reads form-encoded bodies, so a
    // forged urlencoded form post arrives with no fields even if it got past
    // the origin check. Uploads (support, reaction-role images) parse
    // multipart/form-data with route-scoped multer instead.
    app.use(cookieParser())
    setupSessionMiddleware(app)

    if (isProduction) {
        const monorepoPublicPath = path.join(
            process.cwd(),
            'packages',
            'backend',
            'public',
        )
        const localPublicPath = path.join(process.cwd(), 'public')
        const staticPath = existsSync(monorepoPublicPath)
            ? monorepoPublicPath
            : localPublicPath

        app.use(express.static(staticPath))
    }
}
