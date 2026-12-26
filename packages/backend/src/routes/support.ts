import type { Express, Response, Request, NextFunction } from 'express'
import { createHash } from 'crypto'
import type { Readable, Writable } from 'stream'
import multer, { type Multer } from 'multer'
import { z } from 'zod'
import { invalidateSupportOverview } from '../services/adminMetrics/cache'
import { writeLimiter, supportLimiter } from '../middleware/rateLimit'
import { asyncHandler } from '../middleware/asyncHandler'
import { AppError } from '../errors/AppError'
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth'
import { requireAdmin, requireAdminViewer } from '../middleware/requireAdmin'
import { SupportReportService } from '@lucky/shared/services'
import { validateSupportImage } from '@lucky/shared/utils/support'
import { getSupportUrl } from '@lucky/shared/config/config'
import { errorLog, debugLog } from '@lucky/shared/utils'
import { snowflakeId } from '../schemas/common'

// Configure multer for single file uploads with 5MB size limit.
// fieldNestingDepth defaults to Infinity, so the 2.2.0 bump alone does NOT
// mitigate the deeply-nested-field-name DoS (GHSA-72gw-mp4g-v24j) — the limit
// must be set explicitly. This endpoint only sends flat fields (context, cid,
// guildId, category, sid), so reject any nesting outright. Typed as a variable
// (not an inline literal) because @types/multer@2.1.0 lags the runtime and has
// no fieldNestingDepth field yet; the option is honored by multer >= 2.2.0.
const uploadLimits = {
    fileSize: 5 * 1024 * 1024, // 5 MB
    files: 1,
    // The form sends 5 fields and 1 file. The longest valid value is context:
    // 4000 characters, at most 12,000 bytes in UTF-8.
    fields: 8,
    fieldSize: 16 * 1024,
    parts: 9,
    fieldNestingDepth: 0,
}

// Errors raised while reading the multipart body are the client's. They are
// recorded at their source so storage failures still reach the 500 handler.
const bodyReadStarted = new WeakSet<Request>()
const bodyReadErrors = new WeakSet<Error>()

function readBody(req: Request, parser: Writable): void {
    const record = (err: Error) => bodyReadErrors.add(err)
    bodyReadStarted.add(req)
    // Prepended: multer's own listeners may answer before later ones run.
    parser.prependListener('error', record)
    parser.on('file', (_name: string, file: Readable) => {
        file.prependListener('error', record)
    })
    req.pipe(parser)
}

// A runtime multer option that @types/multer does not list yet.
const uploadOptions = {
    storage: multer.memoryStorage(),
    limits: uploadLimits,
    streamHandler: readBody,
}
const upload: Multer = multer(uploadOptions)

/**
 * Wraps multer's single-image parse so upload errors map to AppError statuses
 * (oversized → 413, other multer errors → 400) instead of leaking a raw
 * MulterError to the generic 500 handler. multer aborts >5MB uploads itself,
 * before validateSupportImage runs, so this is where the 413 originates.
 */
function uploadSingleImage(
    req: Request,
    res: Response,
    next: NextFunction,
): void {
    upload.single('image')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                next(AppError.payloadTooLarge('Image exceeds 5 MB limit'))
                return
            }
            next(AppError.badRequest(`Upload error: ${err.message}`))
            return
        }
        // Before the body is read, the only failure is an unusable header.
        if (
            err &&
            (!bodyReadStarted.has(req) || bodyReadErrors.has(err as Error))
        ) {
            next(AppError.badRequest('Invalid upload'))
            return
        }
        if (err) {
            next(err instanceof Error ? err : new Error(String(err)))
            return
        }
        next()
    })
}

const DISCORD_API = 'https://discord.com/api/v10'

const startsWith = (buf: Buffer, sig: readonly number[], offset = 0) =>
    buf.length >= offset + sig.length &&
    sig.every((byte, i) => buf[offset + i] === byte)

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))

/**
 * The multipart Content-Type is client-controlled, so confirm the bytes are
 * really the declared image format before persisting or serving them back.
 */
const IMAGE_SIGNATURES: Record<string, (buf: Buffer) => boolean> = {
    'image/png': (buf) =>
        startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'image/jpeg': (buf) => startsWith(buf, [0xff, 0xd8, 0xff]),
    'image/gif': (buf) =>
        startsWith(buf, ascii('GIF87a')) || startsWith(buf, ascii('GIF89a')),
    'image/webp': (buf) =>
        startsWith(buf, ascii('RIFF')) && startsWith(buf, ascii('WEBP'), 8),
}

export function imageBytesMatchMime(buf: Buffer, mimetype: string): boolean {
    if (!Object.hasOwn(IMAGE_SIGNATURES, mimetype)) return false
    return IMAGE_SIGNATURES[mimetype](buf)
}

/**
 * Hash the client IP into a non-reversible token for rate-limiting purposes.
 * Never store raw IPs per the SupportReport model.
 */
function hashClientIp(ip: string | undefined): string {
    const sanitized = ip ?? ''
    return createHash('sha256').update(sanitized).digest('hex').slice(0, 32)
}

/**
 * Attempt to notify a Discord staff channel about a new support report.
 * Wrapped in try/catch; failures do not fail the report submission.
 */
async function notifyStaffChannel(
    reportId: string,
    context: string,
): Promise<void> {
    const channelId = process.env.SUPPORT_STAFF_CHANNEL_ID
    const token = process.env.DISCORD_TOKEN

    if (!channelId || !token) {
        debugLog({
            message: 'support staff notification skipped',
            data: {
                reason: !channelId
                    ? 'SUPPORT_STAFF_CHANNEL_ID not configured'
                    : 'DISCORD_TOKEN not configured',
            },
        })
        return
    }

    try {
        const supportUrl = getSupportUrl()
        const adminLink = supportUrl
            ? `${supportUrl.replace(/\/$/, '')}/admin/support/${reportId}`
            : null

        const contextPreview =
            context.length > 100 ? `${context.slice(0, 97)}...` : context

        const content = [
            '📋 New Support Report',
            `ID: \`${reportId}\``,
            `Context: ${contextPreview}`,
            adminLink ? `[View in Dashboard](${adminLink})` : null,
        ]
            .filter(Boolean)
            .join('\n')

        const resp = await fetch(
            `${DISCORD_API}/channels/${channelId}/messages`,
            {
                method: 'POST',
                headers: {
                    Authorization: `Bot ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    content: content.slice(0, 1900),
                    // User-submitted context is untrusted: suppress all mentions
                    // so a report body can't ping @everyone/@here/roles in staff.
                    allowed_mentions: { parse: [] },
                }),
                signal: AbortSignal.timeout(10_000),
            },
        )

        if (!resp.ok) {
            const text = await resp.text().catch(() => '')
            errorLog({
                message: 'support staff channel notification failed',
                data: { status: resp.status, reportId, text },
            })
        }
    } catch (err) {
        errorLog({
            message: 'support staff channel notification error',
            data: {
                reportId,
                error: err instanceof Error ? err.message : String(err),
            },
        })
    }
}

// Zod schema for POST /api/support body
const createSupportSchema = z.object({
    // Multipart encoding expands textarea line feeds to CRLF, and text pasted
    // from a terminal carries control characters. Clean both before validating
    // and storing the report. NUL cannot stay: PostgreSQL text cannot store it.
    context: z
        .string()
        .transform((value) =>
            value
                .replace(/\r\n?|[\f\v]/g, '\n')
                // ANSI CSI sequences go whole, leaving no "[31m" behind.
                // eslint-disable-next-line no-control-regex
                .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
                // Every other control character except tab and line feed.
                // eslint-disable-next-line no-control-regex
                .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ''),
        )
        .pipe(z.string().min(1, 'Context required').max(4000)),
    // correlationId: minted as 8 URL-safe chars; allow headroom, not free text
    cid: z
        .string()
        .max(64)
        .regex(/^[\w-]+$/)
        .optional(),
    guildId: snowflakeId.optional(),
    category: z.string().max(64).optional(), // errorCategory
    // Client-generated dedup key (#1319): same key → same report, one ping.
    sid: z
        .string()
        .min(8)
        .max(64)
        .regex(/^[\w-]+$/)
        .optional(),
})

// Zod schema for query params on GET list
const listSupportSchema = z.object({
    status: z.string().optional(),
    cursor: z.string().optional(),
    take: z.coerce.number().int().min(1).max(100).optional(),
})

const nextStatus = z.enum(['new', 'read', 'triaged', 'backlog', 'resolved'])
const updateSchema = z
    .object({
        status: nextStatus,
        expectedRevision: z.number().int().min(0).max(2147483646),
        expectedStatus: z.union([
            nextStatus,
            z.enum(['promoted', 'dismissed']),
        ]),
    })
    .strict()

// Zod schema for id param
const idParamSchema = z.object({
    id: z.string().min(1),
})

export function setupSupportRoutes(app: Express): void {
    const service = new SupportReportService()

    /**
     * POST /api/support — Create a support report (public, rate-limited)
     * Multipart form data: context (required), image (optional), cid, guildId, category
     */
    app.post(
        '/api/support',
        supportLimiter,
        uploadSingleImage,
        asyncHandler(async (req, res: Response) => {
            // Validate body fields
            const parseResult = createSupportSchema.safeParse(req.body)
            if (!parseResult.success) {
                const field = String(
                    parseResult.error.issues[0]?.path[0] ?? 'context',
                )
                throw AppError.badRequest(
                    field === 'context'
                        ? 'context is required (max 4000 characters)'
                        : `Invalid ${field}`,
                )
            }

            const { context, cid, guildId, category, sid } = parseResult.data

            // Validate image if present
            if (req.file) {
                const validation = validateSupportImage({
                    size: req.file.size,
                    mimetype: req.file.mimetype,
                })
                if (!validation.valid) {
                    // Map validation error to appropriate HTTP status
                    if (
                        validation.error?.includes('exceeds 5 MB') ||
                        validation.error?.includes('too large')
                    ) {
                        throw AppError.payloadTooLarge(
                            validation.error || 'File too large',
                        )
                    } else {
                        throw AppError.unsupportedMediaType(
                            validation.error || 'Invalid image',
                        )
                    }
                }
                if (!imageBytesMatchMime(req.file.buffer, req.file.mimetype)) {
                    throw AppError.badRequest(
                        'Image content does not match its declared type',
                    )
                }
            }

            // Hash client IP for rate-limiting key
            const rateLimitKey = hashClientIp(req.ip)

            // Create the report
            const result = await service.create({
                context,
                image: req.file?.buffer ?? null,
                imageMimeType: req.file?.mimetype,
                correlationId: cid,
                guildId,
                surface: 'web',
                errorCategory: category,
                rateLimitKey,
                submissionKey: sid,
            })

            // Replayed submission (#1319): the original report already
            // pinged staff — return its id without a second notification.
            if (result.deduped) {
                res.json({ id: result.id })
                return
            }

            // Attempt staff notification (best-effort, never fails the request)
            notifyStaffChannel(result.id, context).catch(() => {
                // Already logged inside notifyStaffChannel
            })

            res.status(201).json({ id: result.id })
        }),
    )

    /**
     * GET /api/admin/support — List support reports (admin-gated)
     */
    app.get(
        '/api/admin/support',
        requireAuth,
        requireAdminViewer,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const parseResult = listSupportSchema.safeParse(req.query)
            if (!parseResult.success) {
                throw AppError.badRequest('Invalid query parameters')
            }

            const { status, cursor, take } = parseResult.data

            const reports = await service.list({
                status,
                cursor,
                take,
            })

            res.json(reports)
        }),
    )

    app.patch(
        '/api/admin/support/:id/status',
        requireAuth,
        requireAdmin,
        writeLimiter,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const params = idParamSchema.safeParse(req.params)
            const body = updateSchema.safeParse(req.body)
            if (!params.success || !body.success)
                throw AppError.badRequest('Invalid support status update')
            const { status, expectedStatus, expectedRevision } = body.data
            if (status === expectedStatus)
                throw AppError.badRequest('Status must change')
            if (
                !(await service.updateStatus(
                    params.data.id,
                    expectedStatus,
                    status,
                    expectedRevision,
                ))
            )
                throw AppError.conflict('Report changed or no longer available')
            invalidateSupportOverview()
            res.status(204).end()
        }),
    )

    /**
     * GET /api/admin/support/:id — Get a single support report (admin-gated)
     */
    app.get(
        '/api/admin/support/:id',
        requireAuth,
        requireAdminViewer,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const parseResult = idParamSchema.safeParse(req.params)
            if (!parseResult.success) {
                throw AppError.badRequest('Invalid ID')
            }

            const report = await service.get(parseResult.data.id)
            if (!report) {
                throw AppError.notFound('Report not found')
            }

            // Return metadata only; use /image endpoint to fetch bytes
            const { image, ...metadata } = report
            res.json({
                ...metadata,
                hasImage: !!image,
            })
        }),
    )

    /**
     * GET /api/admin/support/:id/image — Stream image bytes (admin-gated)
     */
    app.get(
        '/api/admin/support/:id/image',
        requireAuth,
        requireAdminViewer,
        asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
            const parseResult = idParamSchema.safeParse(req.params)
            if (!parseResult.success) {
                throw AppError.badRequest('Invalid ID')
            }

            const report = await service.get(parseResult.data.id)
            if (!report || !report.image) {
                throw AppError.notFound('Image not found')
            }

            // Binary image bytes from a validated upload (mime restricted to
            // png/jpeg/webp at write time). Serve with the stored content-type
            // and nosniff so the browser can't reinterpret the payload as
            // anything executable, and stream as a raw Buffer via res.end.
            const imageBuffer = Buffer.isBuffer(report.image)
                ? report.image
                : Buffer.from(report.image as Uint8Array)
            res.setHeader(
                'Content-Type',
                report.imageMimeType || 'application/octet-stream',
            )
            res.setHeader('X-Content-Type-Options', 'nosniff')
            res.setHeader('Content-Disposition', 'inline')
            res.end(imageBuffer)
        }),
    )
}
