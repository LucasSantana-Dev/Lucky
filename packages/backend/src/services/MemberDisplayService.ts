import { getClient, getBotToken } from '../utils/discordClientAccessor'
import { TtlCache } from '@lucky/shared/utils/cache'
import { debugLog } from '@lucky/shared/utils'
import { isSnowflakeId } from '../schemas/common'
import { retryAfterMs } from './GuildBotStatusService'

const DISCORD_API_BASE_URL = 'https://discord.com/api/v10'
const CACHE_TTL_MS = 10 * 60 * 1000
const TRANSIENT_CACHE_TTL_MS = 30 * 1000
const MAX_CACHE_ENTRIES = 2000
const DEFAULT_PAUSE_MS = 1_000
const MAX_PAUSE_MS = 60_000

export interface MemberDisplay {
    name: string
    avatarUrl: string | null
}

interface DiscordMemberPayload {
    nick?: string | null
    avatar?: string | null
    user?: {
        id: string
        username: string
        global_name?: string | null
        avatar?: string | null
    }
}

type FetchResult =
    | { type: 'cache'; value: MemberDisplay | null }
    | { type: 'transient' }
    | { type: 'retry' }

function fromPayload(
    guildId: string,
    payload: DiscordMemberPayload,
): MemberDisplay | undefined {
    const user = payload.user
    if (!user) return undefined
    const avatarUrl = payload.avatar
        ? `https://cdn.discordapp.com/guilds/${guildId}/users/${user.id}/avatars/${payload.avatar}.png?size=64`
        : user.avatar
          ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
          : null
    return {
        name: payload.nick || user.global_name || user.username,
        avatarUrl,
    }
}

/**
 * Display name and avatar of a guild member, for lists like "who queued the
 * most". Reads the bot's cache first, then Discord's API, and keeps results
 * for ten minutes so a page refresh does not refetch them.
 */
class MemberDisplayService {
    private readonly cache = new TtlCache<MemberDisplay | null>({
        ttlMs: CACHE_TTL_MS,
        maxEntries: MAX_CACHE_ENTRIES,
    })
    private readonly transientCache = new TtlCache<null>({
        ttlMs: TRANSIENT_CACHE_TTL_MS,
        maxEntries: MAX_CACHE_ENTRIES,
    })
    /** Set by a 429: no member lookup reaches Discord before this time. */
    private pausedUntil = 0

    async get(guildId: string, userId: string): Promise<MemberDisplay | null> {
        if (!isSnowflakeId(guildId) || !isSnowflakeId(userId)) return null
        const key = `${guildId}:${userId}`
        const hit = this.cache.get(key)
        if (hit !== undefined) return hit
        if (this.transientCache.get(key) !== undefined) return null

        const result = await this.fetch(guildId, userId)
        if (result.type === 'retry') return null
        if (result.type === 'transient') {
            this.transientCache.set(key, null)
            return null
        }

        this.cache.set(key, result.value)
        return result.value
    }

    /** Only 404 and successful lookups are cached for the normal ten-minute TTL. */
    private async fetch(guildId: string, userId: string): Promise<FetchResult> {
        const client = getClient()
        const cached = client?.guilds.cache
            .get(guildId)
            ?.members.cache.get(userId)
        if (cached) {
            return {
                type: 'cache',
                value: {
                    name: cached.displayName,
                    avatarUrl: cached.displayAvatarURL({ size: 64 }),
                },
            }
        }

        const token = getBotToken()
        if (!token || Date.now() < this.pausedUntil) return { type: 'retry' }

        try {
            const response = await fetch(
                `${DISCORD_API_BASE_URL}/guilds/${guildId}/members/${userId}`,
                {
                    headers: { Authorization: `Bot ${token}` },
                    signal: AbortSignal.timeout(5_000),
                },
            )

            if (response.status === 404) {
                return { type: 'cache', value: null }
            }

            if (response.status === 429) {
                const body = await response.text().catch(() => '')
                // No cap in the parser: a longer wait is clamped, not dropped.
                const waitMs =
                    retryAfterMs(response, body, Infinity) ?? DEFAULT_PAUSE_MS
                // Lookups already in flight can each get a 429: keep the latest end.
                this.pausedUntil = Math.max(
                    this.pausedUntil,
                    Date.now() + Math.min(waitMs, MAX_PAUSE_MS),
                )
                return { type: 'retry' }
            }

            if (
                response.status === 403 ||
                (response.status >= 500 && response.status <= 599)
            ) {
                return { type: 'transient' }
            }

            if (!response.ok) return { type: 'retry' }

            const member = fromPayload(
                guildId,
                (await response.json()) as DiscordMemberPayload,
            )
            return member ? { type: 'cache', value: member } : { type: 'retry' }
        } catch (error) {
            debugLog({ message: 'Failed to fetch member display', error })
            return { type: 'retry' }
        }
    }

    /** Test hook. */
    clear(): void {
        this.cache.clear()
        this.transientCache.clear()
        this.pausedUntil = 0
    }
}

export const memberDisplayService = new MemberDisplayService()
