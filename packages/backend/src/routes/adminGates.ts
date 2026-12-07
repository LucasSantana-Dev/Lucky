import type { Express, NextFunction, Request, Response } from 'express'
import { requireAuth } from '../middleware/auth'
import {
    requireAdminViewer,
    requireMaintainer,
} from '../middleware/requireAdmin'
import { writeLimiter } from '../middleware/rateLimit'

/** Admin data is per-person and sensitive: no browser, proxy or CDN copy. */
function noStore(_req: Request, res: Response, next: NextFunction): void {
    res.set('Cache-Control', 'no-store, private')
    next()
}

/**
 * Prefix gates for every admin panel API. They run before any route handler,
 * so a route added under these prefixes is closed by default: signed in and
 * holding an admin role (support, maintainer or developer), read-only for
 * everyone but the developer. Routes that need a narrower tier add their own
 * gate on top (see routes/admin.ts). The full matrix is pinned by
 * tests/integration/routes/adminGateMatrix.test.ts.
 *
 * Must be mounted before setupAdminRoutes, setupSupportRoutes and
 * setupToggleRoutes.
 */
export function setupAdminGates(app: Express): void {
    app.use('/api/admin', requireAuth, requireAdminViewer, noStore)
    // Maintainers may read the global toggles; writes stay developer-only (the
    // role gate lets non-developers through on GET/HEAD only).
    app.use(
        '/api/toggles/global',
        requireAuth,
        requireMaintainer,
        noStore,
        writeLimiter,
    )
}
