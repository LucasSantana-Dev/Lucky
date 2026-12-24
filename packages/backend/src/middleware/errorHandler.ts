import type { Request, Response, NextFunction } from 'express'
import { errorLog, captureException } from '@lucky/shared/utils'
import { AppError } from '../errors/AppError'
import { ValidationError } from '@lucky/shared/errors'

const CLIENT_ERROR_MESSAGES: Record<number, string> = {
    413: 'Request body too large',
    415: 'Unsupported media type',
}

/**
 * True for the 4xx errors the body parser raises. `expose` is the http-errors
 * mark for them. A bare `status` is not enough: upstream API clients set it to
 * the remote response's status.
 */
export function isBodyParserError(
    err: Error,
): err is Error & { status: number } {
    const { expose, status } = err as { expose?: unknown; status?: unknown }
    return (
        expose === true &&
        typeof status === 'number' &&
        status >= 400 &&
        status < 500
    )
}

// The router raises this for a route param with invalid percent-encoding.
function isParamDecodeError(err: Error): err is URIError & { status: 400 } {
    return (
        err instanceof URIError && (err as { status?: unknown }).status === 400
    )
}

export function errorHandler(
    err: Error,
    req: Request,
    res: Response,
    _next: NextFunction,
): void {
    if (err instanceof AppError) {
        const body: Record<string, unknown> = { error: err.message }
        if (err.details) {
            body.details = err.details
        }
        res.status(err.statusCode).json(body)
        return
    }

    if (err instanceof ValidationError) {
        const body: Record<string, unknown> = { error: err.message }
        if (err.details) {
            body.details = err.details
        }
        res.status(400).json(body)
        return
    }

    // The parser's own message quotes the input, so it is never echoed.
    if (isBodyParserError(err) || isParamDecodeError(err)) {
        res.status(err.status).json({
            error: CLIENT_ERROR_MESSAGES[err.status] ?? 'Bad request',
        })
        return
    }

    // Strip the query string: it can carry secrets (OAuth code/state, tokens)
    // that must not leak into logs or Sentry telemetry.
    const path = req.originalUrl.split('?')[0]

    errorLog({
        message: `Unhandled error on ${req.method} ${path}:`,
        error: err,
    })
    captureException(err, {
        context: 'backend-unhandled-route-error',
        method: req.method,
        url: path,
    })
    res.status(500).json({ error: 'Internal server error' })
}
