import { z } from 'zod'
import { ADMIN_PERIODS, ADMIN_SCOPES } from '@lucky/shared/constants'
import { AppError } from '../../errors/AppError'

export const adminQuerySchema = z
    .object({
        period: z.enum(ADMIN_PERIODS).default('7d'),
        scope: z.enum(ADMIN_SCOPES).default('external'),
    })
    .strict()

export type AdminQuery = z.infer<typeof adminQuerySchema>

export function parseAdminQuery(query: unknown): AdminQuery {
    const parsed = adminQuerySchema.safeParse(query)
    if (!parsed.success) {
        throw AppError.badRequest('Invalid query parameters')
    }
    return parsed.data
}
