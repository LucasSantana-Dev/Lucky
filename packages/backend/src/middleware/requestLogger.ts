import type { Request, Response, NextFunction } from 'express'
import { infoLog, warnLog, errorLog } from '@lucky/shared/utils'

// '/api/health' is the container HEALTHCHECK target, probed every 30 s (#2670).
const SKIP_PATHS = ['/health', '/api/health', '/metrics', '/favicon.ico']

export function requestLogger(
    req: Request,
    res: Response,
    next: NextFunction,
): void {
    if (
        SKIP_PATHS.some((p) => req.path === p || req.path.startsWith(`${p}/`))
    ) {
        next()
        return
    }

    const start = Date.now()

    res.on('finish', () => {
        const duration = Date.now() - start
        const status = res.statusCode
        const method = req.method
        // Path only: query strings carry OAuth codes and link states, which
        // must not end up in logs.
        const url = req.originalUrl.split('?')[0]

        const logParams = {
            message: `${method} ${url} ${status} ${duration}ms`,
            correlationId: req.requestId,
        }

        if (status >= 500) {
            errorLog(logParams)
        } else if (status === 404 && res.locals?.expectedNotFound === true) {
            // A lookup route whose normal "nothing mapped" answer is 404
            // (e.g. forum thread slugs, #2978) is not a warning.
            infoLog(logParams)
        } else if (status >= 400) {
            warnLog(logParams)
        } else {
            infoLog(logParams)
        }
    })

    next()
}
