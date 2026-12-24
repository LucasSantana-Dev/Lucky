import type { Client } from 'discord.js'
import {
    ADD_STATE_PREFIX,
    BOT_INVITE_PERMISSIONS,
} from '@lucky/shared/constants'
import { resolveEnvRedirectUri } from '../utils/oauthRedirectUri'
import { debugLog, errorLog } from '@lucky/shared/utils'
import { delay } from '@lucky/shared/utils/async'
import type { DiscordGuild } from './DiscordOAuthService'
import {
    getClient as getDiscordClient,
    getBotToken,
} from '../utils/discordClientAccessor'
import { metricsService } from './MetricsCache'

const DISCORD_API_BASE_URL = 'https://discord.com/api/v10'
const BOT_GUILD_CACHE_TTL_MS = 60_000
// A 429 on /users/@me/guilds asks for well under a second (LUCKY-8Y:
// 0.56 s right after a deploy, with the panel and the admin page sharing the
// route bucket and a cold cache). Waiting that out beats failing the page.
const RATE_LIMIT_RETRIES = 2
const MAX_RATE_LIMIT_WAIT_MS = 5_000

/**
 * The wait a Discord 429 asks for: body `retry_after`, else the header. Null
 * when neither gives one, or when it is longer than `maxMs`.
 */
export function retryAfterMs(
    response: Response,
    body: string,
    maxMs: number = MAX_RATE_LIMIT_WAIT_MS,
): number | null {
    let seconds: number | null = null
    try {
        const parsed = JSON.parse(body) as { retry_after?: unknown }
        if (typeof parsed.retry_after === 'number') seconds = parsed.retry_after
    } catch {
        // Not JSON: fall back to the header.
    }
    if (seconds === null) {
        // A missing or blank header is no delay at all: Number('') is 0.
        const raw = response.headers?.get?.('retry-after')?.trim()
        const header = raw ? Number(raw) : NaN
        if (Number.isFinite(header) && header >= 0) seconds = header
    }
    if (seconds === null || seconds < 0) return null
    const ms = Math.ceil(seconds * 1000)
    return ms <= maxMs ? ms : null
}

/**
 * fetch() for the bot's REST calls that waits out a short 429 and tries
 * again. Any other answer, or a 429 asking for a long wait, comes back as
 * is; for a 429 its body is already read into `body`.
 */
export async function fetchWithRateLimitRetry(
    url: string | URL,
    init: RequestInit,
    sleep: (ms: number) => Promise<void> = delay,
): Promise<{ response: Response; body?: string }> {
    for (let attempt = 0; ; attempt++) {
        const response = await fetch(url, {
            ...init,
            signal: AbortSignal.timeout(10_000),
        })
        if (response.status !== 429) return { response }
        const body = await response.text()
        const waitMs = retryAfterMs(response, body)
        if (waitMs === null || attempt >= RATE_LIMIT_RETRIES) {
            return { response, body }
        }
        debugLog({
            message: 'Discord rate-limited the bot guilds fetch; retrying',
            data: { waitMs, attempt: attempt + 1 },
        })
        await sleep(waitMs)
    }
}
// Discord permission bitfield literal representing zero permissions granted
const NO_PERMISSIONS = '0'

export interface GuildWithBotStatus extends DiscordGuild {
    hasBot: boolean
    botInviteUrl?: string
    memberCount: number | null
    categoryCount: number | null
    textChannelCount: number | null
    voiceChannelCount: number | null
    roleCount: number | null
}

class GuildBotStatusService {
    private botGuildsCache: {
        guilds: BotGuildMemberCounts
        expiresAt: number
        invalidationGeneration: number
    } | null = null

    private botGuildsInFlight: Promise<BotGuildMemberCounts | null> | null =
        null
    private botGuildListCache: {
        guilds: BotGuildSummary[]
        expiresAt: number
    } | null = null
    private botGuildListInFlight: Promise<BotGuildSummary[] | null> | null =
        null
    private invalidationGeneration = 0

    private getBotClient(): Client | null {
        return getDiscordClient()
    }

    clearBotGuildCache(): void {
        this.botGuildsCache = null
        this.botGuildsInFlight = null
        this.botGuildListCache = null
        this.invalidationGeneration++
        metricsService.clearCache()
    }

    private async fetchBotGuilds(
        token: string,
        generation: number,
    ): Promise<BotGuildMemberCounts | null> {
        const listed = await this.paginateBotGuilds(token)
        if (!listed) return this.staleBotGuilds(generation)

        const guilds: BotGuildMemberCounts = new Map(
            listed.map((guild) => [guild.id, guild.memberCount]),
        )

        // Only cache if the generation hasn't changed (no invalidation occurred
        // while the fetch was in-flight)
        if (generation === this.invalidationGeneration) {
            this.botGuildsCache = {
                guilds,
                expiresAt: Date.now() + BOT_GUILD_CACHE_TTL_MS,
                invalidationGeneration: generation,
            }
        }

        debugLog({
            message: 'Fetched bot guilds from Discord API',
            data: { guildCount: guilds.size },
        })

        return guilds
    }

    /**
     * The last good list when a refresh fails, so one bad answer from
     * Discord does not show every server as "bot not added". Nothing when
     * the cache was invalidated since, because the old list may be wrong.
     */
    private staleBotGuilds(generation: number): BotGuildMemberCounts | null {
        const cached = this.botGuildsCache
        if (
            cached &&
            generation === this.invalidationGeneration &&
            cached.invalidationGeneration === generation
        ) {
            return cached.guilds
        }
        return null
    }

    private async getBotGuilds(): Promise<BotGuildMemberCounts | null> {
        const token = getBotToken()
        if (!token) {
            this.clearBotGuildCache()
            return null
        }

        const now = Date.now()
        if (
            this.botGuildsCache &&
            this.botGuildsCache.expiresAt > now &&
            this.botGuildsCache.invalidationGeneration ===
                this.invalidationGeneration
        ) {
            return this.botGuildsCache.guilds
        }

        if (this.botGuildsInFlight) {
            return this.botGuildsInFlight
        }

        const generation = this.invalidationGeneration
        const request = this.fetchBotGuilds(token, generation).finally(() => {
            if (this.botGuildsInFlight === request) {
                this.botGuildsInFlight = null
            }
        })
        this.botGuildsInFlight = request

        return this.botGuildsInFlight
    }

    /**
     * Starts loading the bot's guild list so a caller that will need it after
     * another slow Discord call does not wait for the two in a row.
     */
    prefetchBotGuilds(): void {
        void this.getBotGuilds()
    }

    async hasBotInGuild(guildId: string): Promise<boolean> {
        const botGuilds = await this.getBotGuilds()
        return (
            this.checkBotInGuild(guildId) || (botGuilds?.has(guildId) ?? false)
        )
    }

    checkBotInGuild(guildId: string): boolean {
        const client = this.getBotClient()
        if (!client) {
            return false
        }

        const guild = client.guilds.cache.get(guildId)
        return guild !== undefined
    }

    generateBotInviteUrl(guildId?: string): string {
        const clientId = process.env.CLIENT_ID
        if (!clientId) {
            throw new Error('CLIENT_ID not configured')
        }

        const scopes = ['bot', 'applications.commands']
        // Was a hardcoded '8' — Administrator. The dashboard's "add Lucky to
        // this server" flow asked every owner for full admin, contradicting
        // both the ADR and the public listings (#1923). Shares the curated set
        // with the landing page and the /invite redirect.
        const permissions = BOT_INVITE_PERMISSIONS
        // Normalized the same way as the callback's token exchange, which
        // Discord requires to match this value exactly.
        const redirectUri = resolveEnvRedirectUri()

        let inviteUrl = `https://discord.com/api/oauth2/authorize?client_id=${clientId}&permissions=${permissions}&scope=${scopes.join('%20')}`

        if (guildId) {
            inviteUrl += `&guild_id=${guildId}`
        }

        if (redirectUri) {
            // Same add flow as the landing page (#2750): with a code and
            // `state=src.dashboard` the OAuth callback records that this
            // guild came from the dashboard. Without them the join was
            // invisible in guild_join_sources.
            inviteUrl += `&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(`${ADD_STATE_PREFIX}dashboard`)}`
        }

        return inviteUrl
    }

    async enrichGuildsWithBotStatus(
        guilds: DiscordGuild[],
    ): Promise<GuildWithBotStatus[]> {
        const botGuilds = await this.getBotGuilds()
        const enrichedGuilds = await Promise.all(
            guilds.map(async (guild) => {
                const hasBot =
                    this.checkBotInGuild(guild.id) ||
                    (botGuilds?.has(guild.id) ?? false)
                const botInviteUrl = hasBot
                    ? undefined
                    : this.generateBotInviteUrl(guild.id)
                // Without the gateway client (production), the bot's guild list
                // already carries the member count. Channel and role counts
                // would cost two more requests per guild and no screen shows
                // them.
                const metrics = this.checkBotInGuild(guild.id)
                    ? await metricsService.getGuildMetrics(guild.id)
                    : {
                          memberCount: botGuilds?.get(guild.id) ?? null,
                          categoryCount: null,
                          textChannelCount: null,
                          voiceChannelCount: null,
                          roleCount: null,
                      }

                return {
                    ...guild,
                    hasBot,
                    botInviteUrl,
                    ...metrics,
                }
            }),
        )

        return enrichedGuilds
    }

    async getGuildDetails(guildId: string): Promise<GuildWithBotStatus | null> {
        const client = this.getBotClient()
        if (!client) {
            return null
        }

        const guild = client.guilds.cache.get(guildId)
        if (!guild) {
            return null
        }

        const hasBot = true
        const botInviteUrl = this.generateBotInviteUrl(guildId)
        const metrics = await metricsService.getGuildMetrics(guildId)

        return {
            id: guild.id,
            name: guild.name,
            icon: guild.icon,
            owner: false,
            permissions: NO_PERMISSIONS,
            features: guild.features,
            hasBot,
            botInviteUrl,
            ...metrics,
        }
    }

    async getAllBotGuilds(): Promise<
        Array<{
            id: string
            name: string
            iconUrl: string | null
            memberCount: number | null
            textChannelCount: number | null
            voiceChannelCount: number | null
            roleCount: number | null
        }>
    > {
        const client = this.getBotClient()
        if (!client) {
            // The backend runs without the bot's gateway client in
            // production, so its cache is never there: ask Discord's REST
            // API for the bot's guilds instead.
            return this.fetchAllBotGuildsFromApi()
        }

        const guilds = [...client.guilds.cache.values()]

        return Promise.all(
            guilds.map(async (guild) => {
                const metrics = await metricsService.getGuildMetrics(guild.id)
                const iconUrl = guild.icon
                    ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=64`
                    : null

                return {
                    id: guild.id,
                    name: guild.name,
                    iconUrl,
                    memberCount: metrics.memberCount,
                    textChannelCount: metrics.textChannelCount,
                    voiceChannelCount: metrics.voiceChannelCount,
                    roleCount: metrics.roleCount,
                }
            }),
        )
    }

    /**
     * Every guild the bot is in, from Discord's REST API, 200 per page.
     * `with_counts` gives the approximate member count; channel and role
     * counts would cost one request per guild, so they stay null here.
     */
    private async fetchAllBotGuildsFromApi(): Promise<BotGuildSummary[]> {
        const token = getBotToken()
        if (!token) return []
        const cached = this.botGuildListCache
        if (cached && cached.expiresAt > Date.now()) return cached.guilds
        // Concurrent panel loads share one pagination.
        this.botGuildListInFlight ??= this.paginateBotGuilds(token).finally(
            () => {
                this.botGuildListInFlight = null
            },
        )
        const guilds = await this.botGuildListInFlight
        if (!guilds) {
            throw new Error('Could not list the bot guilds from Discord')
        }
        return guilds
    }

    private async paginateBotGuilds(
        token: string,
    ): Promise<BotGuildSummary[] | null> {
        const all: ApiGuild[] = []
        let after: string | undefined
        // 50 pages is 10,000 guilds: a ceiling against a runaway loop.
        for (let page = 0; page < 50; page++) {
            const batch = await this.fetchBotGuildPage(token, after)
            // A failed page fails the whole listing: a partial list would
            // read as complete in the panel.
            if (!batch) return null
            all.push(...batch)
            if (batch.length < 200) break
            after = batch[batch.length - 1].id
        }
        const guilds = all.map(toBotGuildSummary)
        this.botGuildListCache = {
            guilds,
            expiresAt: Date.now() + BOT_GUILD_CACHE_TTL_MS,
        }
        return guilds
    }

    private async fetchBotGuildPage(
        token: string,
        after: string | undefined,
    ): Promise<ApiGuild[] | null> {
        const url = new URL(`${DISCORD_API_BASE_URL}/users/@me/guilds`)
        url.searchParams.set('limit', '200')
        url.searchParams.set('with_counts', 'true')
        if (after) url.searchParams.set('after', after)
        try {
            const { response, body } = await fetchWithRateLimitRetry(url, {
                headers: { Authorization: `Bot ${token}` },
            })
            if (!response.ok) {
                errorLog({
                    message: 'Failed to list bot guilds from Discord API',
                    data: {
                        status: response.status,
                        responseBody: body ?? (await response.text()),
                    },
                })
                return null
            }
            const payload = (await response.json()) as unknown
            if (!Array.isArray(payload)) {
                errorLog({
                    message: 'Invalid bot guild payload from Discord API',
                })
                return null
            }
            return payload.filter(
                (item): item is ApiGuild =>
                    typeof item === 'object' &&
                    item !== null &&
                    typeof (item as { id?: unknown }).id === 'string',
            )
        } catch (error) {
            errorLog({
                message: 'Error listing bot guilds from Discord API',
                error,
            })
            return null
        }
    }
}

/** Member count (null when unknown) of every guild the bot is in, by id. */
type BotGuildMemberCounts = Map<string, number | null>

type BotGuildSummary = {
    id: string
    name: string
    iconUrl: string | null
    memberCount: number | null
    textChannelCount: number | null
    voiceChannelCount: number | null
    roleCount: number | null
}

type ApiGuild = {
    id: string
    name?: unknown
    icon?: unknown
    approximate_member_count?: unknown
}

function toBotGuildSummary(guild: ApiGuild): BotGuildSummary {
    const icon = typeof guild.icon === 'string' ? guild.icon : null
    return {
        id: guild.id,
        name: typeof guild.name === 'string' ? guild.name : guild.id,
        iconUrl: icon
            ? `https://cdn.discordapp.com/icons/${guild.id}/${icon}.png?size=64`
            : null,
        memberCount:
            typeof guild.approximate_member_count === 'number'
                ? guild.approximate_member_count
                : null,
        textChannelCount: null,
        voiceChannelCount: null,
        roleCount: null,
    }
}

export const guildBotStatusService = new GuildBotStatusService()
