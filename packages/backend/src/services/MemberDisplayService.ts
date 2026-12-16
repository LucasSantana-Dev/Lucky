import { getClient, getBotToken } from '../utils/discordClientAccessor'
import { TtlCache } from '@lucky/shared/utils/cache'
import { debugLog } from '@lucky/shared/utils'
import { isSnowflakeId } from '../schemas/common'

const DISCORD_API_BASE_URL = 'https://discord.com/api/v10'
const CACHE_TTL_MS = 10 * 60 * 1000
const MAX_CACHE_ENTRIES = 2000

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

    async get(guildId: string, userId: string): Promise<MemberDisplay | null> {
        if (!isSnowflakeId(guildId) || !isSnowflakeId(userId)) return null
        const key = `${guildId}:${userId}`
        const hit = this.cache.get(key)
        if (hit !== undefined) return hit

        const value = await this.fetch(guildId, userId)
        if (value === undefined) return null

        this.cache.set(key, value)
        return value
    }

    /** Only a 404 returns cacheable null. Undefined lets the next lookup retry. */
    private async fetch(
        guildId: string,
        userId: string,
    ): Promise<MemberDisplay | null | undefined> {
        const client = getClient()
        const cached = client?.guilds.cache
            .get(guildId)
            ?.members.cache.get(userId)
        if (cached) {
            return {
                name: cached.displayName,
                avatarUrl: cached.displayAvatarURL({ size: 64 }),
            }
        }
        const token = getBotToken()
        if (!token) return undefined
        try {
            const response = await fetch(
                `${DISCORD_API_BASE_URL}/guilds/${guildId}/members/${userId}`,
                {
                    headers: { Authorization: `Bot ${token}` },
                    signal: AbortSignal.timeout(5_000),
                },
            )
            if (response.status === 404) return null
            if (!response.ok) return undefined
            return fromPayload(
                guildId,
                (await response.json()) as DiscordMemberPayload,
            )
        } catch (error) {
            debugLog({ message: 'Failed to fetch member display', error })
            return undefined
        }
    }

    /** Test hook. */
    clear(): void {
        this.cache.clear()
    }
}

export const memberDisplayService = new MemberDisplayService()
