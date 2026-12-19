import { getClient, getBotToken } from '../utils/discordClientAccessor'
import { TtlCache } from '@lucky/shared/utils/cache'
import { debugLog } from '@lucky/shared/utils'
import { isSnowflakeId } from '../schemas/common'

const DISCORD_API_BASE_URL = 'https://discord.com/api/v10'
const CACHE_TTL_MS = 10 * 60 * 1000
const TRANSIENT_CACHE_TTL_MS = 30 * 1000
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

type FetchResult =
    | { type: 'cache'; value: MemberDisplay | null }
    | { type: 'transient'; ttlMs: number }
    | { type: 'retry' }

function fromPayload(
    guildId: string,
    payload: DiscordMemberPayload,
): MemberDisplay | undefined {
    const user = payload.user
    if (!user) return undefined
    const avatarUrl = payload.avatar
        ? \`https://cdn.discordapp.com/guilds/\${guildId}/users/\${user.id}/avatars/\${payload.avatar}.png?size=64\`
        : user.avatar
          ? \`https://cdn.discordapp.com/avatars/\${user.id}/\${user.avatar}.png?size=64\`
          : null
    return {
        name: payload.nick || user.global_name || user.username,
        avatarUrl,
    }
}

function getRetryAfterMs(value: string | null): number | undefined {
    if (!value?.trim()) return undefined

    const seconds = Number(value)
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)

    const retryAt = Date.parse(value)
    if (Number.isNaN(retryAt)) return undefined
    return Math.max(0, retryAt - Date.now())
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

    async get(guildId: string, userId: string): Promise<MemberDisplay | null> {
        if (!isSnowflakeId(guildId) || !isSnowflakeId(userId)) return null
        const key = \`\${guildId}:\${userId}\`
        const hit = this.cache.get(key)
        if (hit !== undefined) return hit
        if (this.transientCache.get(key) !== undefined) return null

        const result = await this.fetch(guildId, userId)
        if (result.type === 'retry') return null
        if (result.type === 'transient') {
            this.transientCache.set(key, null, result.ttlMs)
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
        if (!token) return { type: 'retry' }

        try {
            const response = await fetch(
                \`\${DISCORD_API_BASE_URL}/guilds/\${guildId}/members/\${userId}\`,
                {
                    headers: { Authorization: \`Bot \${token}\` },
                    signal: AbortSignal.timeout(5_000),
                },
            )

            if (response.status === 404) {
                return { type: 'cache', value: null }
            }

            if (
                response.status === 403 ||
                response.status === 429 ||
                (response.status >= 500 && response.status <= 599)
            ) {
                const retryAfterMs =
                    response.status === 429
                        ? getRetryAfterMs(response.headers.get('retry-after'))
                        : undefined
                return {
                    type: 'transient',
                    ttlMs: retryAfterMs ?? TRANSIENT_CACHE_TTL_MS,
                }
            }

            if (!response.ok) return { type: 'retry' }

            const member = fromPayload(
                guildId,
                (await response.json()) as DiscordMemberPayload,
            )
            return member
                ? { type: 'cache', value: member }
                : { type: 'retry' }
        } catch (error) {
            debugLog({ message: 'Failed to fetch member display', error })
            return { type: 'retry' }
        }
    }

    /** Test hook. */
    clear(): void {
        this.cache.clear()
        this.transientCache.clear()
    }
}

export const memberDisplayService = new MemberDisplayService()
