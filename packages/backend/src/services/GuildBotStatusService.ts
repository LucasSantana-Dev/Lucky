import type { Client } from 'discord.js'
import {
    ADD_STATE_PREFIX,
    BOT_INVITE_PERMISSIONS,
} from '@lucky/shared/constants'
import { resolveEnvRedirectUri } from '../utils/oauthRedirectUri'
import { debugLog, errorLog } from '@lucky/shared/utils'
import type { DiscordGuild } from './DiscordOAuthService'
import {
    getClient as getDiscordClient,
    getBotToken,
} from '../utils/discordClientAccessor'
import { metricsService } from './MetricsCache'

const DISCORD_API_BASE_URL = 'https://discord.com/api/v10'
const BOT_GUILD_CACHE_TTL_MS = 60_000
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
    private botGuildIdsCache: {
        guildIds: Set<string>
        expiresAt: number
        invalidationGeneration: number
    } | null = null

    private botGuildIdsInFlight: Promise<Set<string> | null> | null = null
    private botGuildListCache: {
        guilds: BotGuildSummary[]
        expiresAt: number
    } | null = null
    private botGuildListInFlight: Promise<BotGuildSummary[]> | null = null
    private invalidationGeneration = 0

    private getBotClient(): Client | null {
        return getDiscordClient()
    }

    clearBotGuildCache(): void {
        this.botGuildIdsCache = null
        this.botGuildIdsInFlight = null
        this.botGuildListCache = null
        this.invalidationGeneration++
        metricsService.clearCache()
    }

    private async fetchBotGuildIds(
        token: string,
        generation: number,
    ): Promise<Set<string> | null> {
        try {
            const response = await fetch(
                `${DISCORD_API_BASE_URL}/users/@me/guilds`,
                {
                    headers: {
                        Authorization: `Bot ${token}`,
                    },
                    signal: AbortSignal.timeout(10_000),
                },
            )

            if (!response.ok) {
                const responseBody = await response.text()
                errorLog({
                    message: 'Failed to fetch bot guilds from Discord API',
                    data: {
                        status: response.status,
                        responseBody,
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

            const guildIds = new Set<string>()
            for (const item of payload) {
                if (
                    typeof item === 'object' &&
                    item !== null &&
                    typeof (item as { id?: unknown }).id === 'string'
                ) {
                    guildIds.add((item as { id: string }).id)
                }
            }

            // Only cache if the generation hasn't changed (no invalidation occurred
            // while the fetch was in-flight)
            if (generation === this.invalidationGeneration) {
                this.botGuildIdsCache = {
                    guildIds,
                    expiresAt: Date.now() + BOT_GUILD_CACHE_TTL_MS,
                    invalidationGeneration: generation,
                }
            }

            debugLog({
                message: 'Fetched bot guild ids from Discord API',
                data: { guildCount: guildIds.size },
            })

            return guildIds
        } catch (error) {
            errorLog({
                message: 'Error fetching bot guild ids from Discord API',
                error,
            })
            return null
        }
    }

    private async getBotGuildIds(): Promise<Set<string> | null> {
        const token = getBotToken()
        if (!token) {
            this.clearBotGuildCache()
            return null
        }

        const now = Date.now()
        if (
            this.botGuildIdsCache &&
            this.botGuildIdsCache.expiresAt > now &&
            this.botGuildIdsCache.invalidationGeneration ===
                this.invalidationGeneration
        ) {
            return this.botGuildIdsCache.guildIds
        }

        if (this.botGuildIdsInFlight) {
            return this.botGuildIdsInFlight
        }

        const generation = this.invalidationGeneration
        const request = this.fetchBotGuildIds(token, generation).finally(() => {
            if (this.botGuildIdsInFlight === request) {
                this.botGuildIdsInFlight = null
            }
        })
        this.botGuildIdsInFlight = request

        return this.botGuildIdsInFlight
    }

    async hasBotInGuild(guildId: string): Promise<boolean> {
        const botGuildIds = await this.getBotGuildIds()
        return (
            this.checkBotInGuild(guildId) ||
            (botGuildIds?.has(guildId) ?? false)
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
        const botGuildIds = await this.getBotGuildIds()
        const enrichedGuilds = await Promise.all(
            guilds.map(async (guild) => {
                const hasBot =
                    this.checkBotInGuild(guild.id) ||
                    (botGuildIds?.has(guild.id) ?? false)
                const botInviteUrl = hasBot
                    ? undefined
                    : this.generateBotInviteUrl(guild.id)
                const metrics = hasBot
                    ? await metricsService.getGuildMetrics(guild.id)
                    : {
                          memberCount: null,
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
        return this.botGuildListInFlight
    }

    private async paginateBotGuilds(token: string): Promise<BotGuildSummary[]> {
        const all: ApiGuild[] = []
        let after: string | undefined
        // 50 pages is 10,000 guilds: a ceiling against a runaway loop.
        for (let page = 0; page < 50; page++) {
            const batch = await this.fetchBotGuildPage(token, after)
            // A failed page fails the whole listing: a partial list would
            // read as complete in the panel.
            if (!batch) {
                throw new Error('Could not list the bot guilds from Discord')
            }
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
            const response = await fetch(url, {
                headers: { Authorization: `Bot ${token}` },
                signal: AbortSignal.timeout(10_000),
            })
            if (!response.ok) {
                errorLog({
                    message: 'Failed to list bot guilds from Discord API',
                    data: { status: response.status },
                })
                return null
            }
            const payload = (await response.json()) as unknown
            if (!Array.isArray(payload)) return null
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
