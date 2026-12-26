import { z } from 'zod'
import { parseRetryAfterMs } from '@lucky/shared/utils/httpRetryStrategy'
import { debugLog, errorLog, warnLog } from '@lucky/shared/utils'
import { delay, withTimeout } from '@lucky/shared/utils/async'
import { recordWithCooldown, emitAlert } from '@lucky/shared/utils/alerts'

export interface DiscordUser {
    id: string
    username: string
    discriminator: string
    global_name?: string | null
    avatar: string | null
    email?: string | null
    verified?: boolean
}

export interface DiscordGuild {
    id: string
    name: string
    icon: string | null
    owner: boolean
    permissions: string
    permissions_new?: string
    features: string[]
}

export class DiscordApiError extends Error {
    constructor(
        message: string,
        public readonly statusCode: number,
        public readonly endpoint: string,
    ) {
        super(message)
        this.name = 'DiscordApiError'
    }
}

interface TokenResponse {
    access_token: string
    token_type: string
    expires_in: number
    refresh_token: string
    scope: string
    /** Present when the `bot` scope was granted: the guild the bot was added to. */
    guild?: { id: string }
}

// Zod validation schemas for Discord API responses
const tokenResponseSchema = z.object({
    access_token: z.string().min(1),
    token_type: z.string().min(1),
    expires_in: z.number().int().positive(),
    refresh_token: z.string().min(1),
    // Empty for a bot add (landing flow, #2750): Discord returns `scope: ''`
    // with the guild, so requiring a non-empty scope dropped every attributed add.
    scope: z.string(),
    guild: z.object({ id: z.string().min(1) }).optional(),
})

const discordUserSchema = z.object({
    id: z.string().min(1),
    username: z.string().min(1),
    discriminator: z.string(),
    global_name: z.string().nullable().optional(),
    avatar: z.string().nullable(),
    email: z.string().nullable().optional(),
    verified: z.boolean().optional(),
})

class DiscordOAuthService {
    private readonly apiBaseUrl = 'https://discord.com/api/v10'
    private readonly restTimeoutMs = 10_000
    private readonly maxRateLimitRetries = 1

    /** Keep the existing 3s wait budget. A longer Discord cooldown rules
     * out this retry, since shortening it would hit the same limit again.
     */
    private guildRetryDelayMs(response: Response): number | null {
        const header = response.headers.get('retry-after')?.trim() ?? ''
        // Discord also sends fractional seconds. Parse those before the
        // shared HTTP-date parser can mistake them for calendar dates.
        const ms = /^\d*\.\d+$/.test(header)
            ? Math.ceil(Number(header) * 1000)
            : parseRetryAfterMs(header)
        // Keep the 1s fallback for missing, malformed or elapsed deadlines.
        if (!ms) return 1000
        return ms > 3000 ? null : ms
    }

    private normalizePermissionValue(value: unknown): string | null {
        if (typeof value === 'string') {
            const normalized = value.trim()
            // A real Discord permissions bitfield is never negative; a
            // leading '-' means malformed/hostile data. Rejecting it here
            // (rather than accepting it) matters because a negative bigint
            // has every bit set under `&`, which would make
            // hasAdminPermission/getPermissionsBitfield callers treat a
            // malformed value as "has every permission" (#2451 review).
            return normalized.length > 0 && !normalized.startsWith('-')
                ? normalized
                : null
        }

        if (
            typeof value === 'number' &&
            Number.isFinite(value) &&
            value >= 0 &&
            Number.isInteger(value)
        ) {
            return String(value)
        }

        return null
    }

    private parsePermissionBits(
        permissions: string | null | undefined,
    ): bigint | null {
        const normalized = this.normalizePermissionValue(permissions)
        if (!normalized) {
            return null
        }

        try {
            return BigInt(normalized)
        } catch {
            return null
        }
    }

    private normalizeGuildPayload(payload: unknown): DiscordGuild[] {
        if (!Array.isArray(payload)) {
            return []
        }

        const guilds: DiscordGuild[] = []

        for (const rawGuild of payload) {
            if (typeof rawGuild !== 'object' || rawGuild === null) {
                continue
            }

            const guild = rawGuild as Record<string, unknown>
            if (
                typeof guild.id !== 'string' ||
                typeof guild.name !== 'string'
            ) {
                continue
            }

            const permissions = this.normalizePermissionValue(guild.permissions)
            const permissionsNew = this.normalizePermissionValue(
                guild.permissions_new,
            )

            guilds.push({
                id: guild.id,
                name: guild.name,
                icon: typeof guild.icon === 'string' ? guild.icon : null,
                owner: guild.owner === true,
                permissions: permissions ?? permissionsNew ?? '0',
                permissions_new: permissionsNew ?? undefined,
                features: Array.isArray(guild.features)
                    ? guild.features.filter(
                          (feature): feature is string =>
                              typeof feature === 'string',
                      )
                    : [],
            })
        }

        return guilds
    }

    private getClientId(): string {
        const clientId = process.env.CLIENT_ID
        if (!clientId) {
            throw new Error('CLIENT_ID is not configured')
        }
        return clientId
    }

    private getClientSecret(): string {
        const clientSecret = process.env.CLIENT_SECRET
        if (!clientSecret) {
            throw new Error('CLIENT_SECRET is not configured')
        }
        return clientSecret
    }

    private getRedirectUri(): string {
        return (
            process.env.WEBAPP_REDIRECT_URI ??
            'http://localhost:3000/api/auth/callback'
        )
    }

    private validateTokenResponse(
        data: unknown,
        endpoint: string,
    ): TokenResponse {
        const result = tokenResponseSchema.safeParse(data)
        if (!result.success) {
            const errors = result.error.issues
                .map((e) => `${e.path.join('.')}: ${e.message}`)
                .join('; ')
            throw new DiscordApiError(
                `Invalid token response from Discord API: ${errors}`,
                400,
                endpoint,
            )
        }
        return result.data
    }

    private validateUserResponse(data: unknown, endpoint: string): DiscordUser {
        const result = discordUserSchema.safeParse(data)
        if (!result.success) {
            const errors = result.error.issues
                .map((e) => `${e.path.join('.')}: ${e.message}`)
                .join('; ')
            throw new DiscordApiError(
                `Invalid user response from Discord API: ${errors}`,
                400,
                endpoint,
            )
        }
        return result.data
    }

    async exchangeCodeForToken(
        code: string,
        redirectUri?: string,
    ): Promise<TokenResponse> {
        try {
            const response = await fetch(`${this.apiBaseUrl}/oauth2/token`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    client_id: this.getClientId(),
                    client_secret: this.getClientSecret(),
                    grant_type: 'authorization_code',
                    code,
                    redirect_uri: redirectUri ?? this.getRedirectUri(),
                }),
                signal: AbortSignal.timeout(10_000),
            })

            if (!response.ok) {
                const errorText = await response.text()
                throw new DiscordApiError(
                    `Token exchange failed: ${response.status} ${errorText}`,
                    response.status,
                    '/oauth2/token',
                )
            }

            const tokenData = this.validateTokenResponse(
                await response.json(),
                '/oauth2/token',
            )
            debugLog({ message: 'Successfully exchanged code for token' })
            return tokenData
        } catch (error) {
            errorLog({ message: 'Error exchanging code for token:', error })
            throw error
        }
    }

    async getUserInfo(accessToken: string): Promise<DiscordUser> {
        try {
            const response = await fetch(`${this.apiBaseUrl}/users/@me`, {
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                },
                signal: AbortSignal.timeout(10_000),
            })

            if (!response.ok) {
                const errorText = await response.text()
                throw new DiscordApiError(
                    `Failed to fetch user info: ${response.status} ${errorText}`,
                    response.status,
                    '/users/@me',
                )
            }

            const userData = this.validateUserResponse(
                await response.json(),
                '/users/@me',
            )
            debugLog({
                message: 'Successfully fetched user info',
                data: { userId: userData.id },
            })
            return userData
        } catch (error) {
            errorLog({ message: 'Error fetching user info:', error })
            throw error
        }
    }

    async getUserGuilds(accessToken: string): Promise<DiscordGuild[]> {
        const endpoint = '/users/@me/guilds'

        try {
            for (let attempt = 0; ; attempt++) {
                // Bound the fetch so a hung Discord connection surfaces as a
                // logged timeout instead of an invisible pending request.
                const response = await withTimeout(
                    fetch(`${this.apiBaseUrl}${endpoint}`, {
                        headers: { Authorization: `Bearer ${accessToken}` },
                        signal: AbortSignal.timeout(10_000),
                    }),
                    this.restTimeoutMs,
                    `discord ${endpoint}`,
                )

                // Honour Discord's Retry-After on 429 with a bounded backoff
                // before falling through to the error path.
                if (response.status === 429) {
                    // Count every 429 regardless of whether retries remain.
                    if (
                        recordWithCooldown('discord-429', 60_000, 5, 5 * 60_000)
                    ) {
                        void emitAlert({
                            title: '🚨 Discord API 429 cascade',
                            description:
                                '5+ Discord API rate-limits in 60 seconds',
                            color: 'danger',
                            fields: [{ name: 'Endpoint', value: endpoint }],
                        })
                    }
                    const retryAfterMs = this.guildRetryDelayMs(response)
                    if (
                        attempt < this.maxRateLimitRetries &&
                        retryAfterMs !== null
                    ) {
                        warnLog({
                            message:
                                'Discord rate-limited the user guilds fetch; backing off',
                            data: {
                                endpoint,
                                attempt: attempt + 1,
                                retryAfterMs,
                            },
                        })
                        await delay(retryAfterMs)
                        continue
                    }
                }

                if (!response.ok) {
                    const errorText = await response.text()
                    throw new DiscordApiError(
                        `Failed to fetch user guilds: ${response.status} ${errorText}`,
                        response.status,
                        endpoint,
                    )
                }

                const guilds = this.normalizeGuildPayload(await response.json())
                debugLog({
                    message: 'Successfully fetched user guilds',
                    data: { count: guilds.length },
                })
                return guilds
            }
        } catch (error) {
            errorLog({ message: 'Error fetching user guilds:', error })
            throw error
        }
    }

    hasAdminPermission(
        permissions: string | null | undefined,
        permissionsNew?: string | null,
    ): boolean {
        const permissionsBigInt =
            this.parsePermissionBits(permissionsNew) ??
            this.parsePermissionBits(permissions)

        if (permissionsBigInt === null) {
            return false
        }

        const administratorPermission = BigInt(0x8)
        const manageGuildPermission = BigInt(0x20)

        return (
            (permissionsBigInt & administratorPermission) ===
                administratorPermission ||
            (permissionsBigInt & manageGuildPermission) ===
                manageGuildPermission
        )
    }

    /**
     * The raw Discord permissions bitfield the user holds in the guild
     * (union of their roles' permissions), as a numeric string. Used to cap
     * what a non-admin dashboard user can grant a role (#2451): distinct
     * from `hasAdminPermission`, which also treats MANAGE_GUILD as
     * dashboard-admin-equivalent for broader access purposes.
     */
    getPermissionsBitfield(
        permissions: string | null | undefined,
        permissionsNew?: string | null,
    ): string {
        const permissionsBigInt =
            this.parsePermissionBits(permissionsNew) ??
            this.parsePermissionBits(permissions)

        return permissionsBigInt !== null ? permissionsBigInt.toString() : '0'
    }

    filterAdminGuilds(guilds: DiscordGuild[]): DiscordGuild[] {
        return guilds.filter((guild) =>
            this.hasAdminPermission(guild.permissions, guild.permissions_new),
        )
    }

    async refreshToken(refreshToken: string): Promise<TokenResponse> {
        try {
            const response = await fetch(`${this.apiBaseUrl}/oauth2/token`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    client_id: this.getClientId(),
                    client_secret: this.getClientSecret(),
                    grant_type: 'refresh_token',
                    refresh_token: refreshToken,
                }),
                signal: AbortSignal.timeout(10_000),
            })

            if (!response.ok) {
                const errorText = await response.text()
                throw new DiscordApiError(
                    `Token refresh failed: ${response.status} ${errorText}`,
                    response.status,
                    '/oauth2/token',
                )
            }

            const tokenData = this.validateTokenResponse(
                await response.json(),
                '/oauth2/token',
            )
            debugLog({ message: 'Successfully refreshed token' })
            return tokenData
        } catch (error) {
            errorLog({ message: 'Error refreshing token:', error })
            throw error
        }
    }
}

export const discordOAuthService = new DiscordOAuthService()
