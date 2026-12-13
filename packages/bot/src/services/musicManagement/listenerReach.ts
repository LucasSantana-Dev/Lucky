import { debugLog, infoLog, runWithLogContext } from '@lucky/shared/utils'
import { redisClient } from '@lucky/shared/services'
import {
    getInternalGuildIds,
    type ActiveSessionsSources,
} from './activeSessions'

/**
 * How many different people heard music from the bot this week and month.
 *
 * Every minute the user ids of the people (not bots, not deafened) in a
 * voice channel where a track is playing go into Redis HyperLogLogs, one per week and one
 * per month, external guilds apart from the owner's. A HyperLogLog keeps a
 * count sketch only: the ids cannot be read back, so no list of users is
 * stored. The count is an estimate with about 0.8% error.
 *
 * Every 10 minutes the counts go to the "Listener reach" log line.
 */

const KEY_PREFIX = 'bot:reach:listeners'
const KEY_TTL_SECONDS = 100 * 24 * 60 * 60

type MemberLike = { user: { bot: boolean }; voice?: { deaf?: boolean | null } }
type QueueLike = {
    guild: { id: string }
    channel?: { members?: Map<string, MemberLike> } | null
    node: { isPlaying(): boolean; isPaused(): boolean }
}

type ReachRedis = {
    pfadd(key: string, ...ids: string[]): Promise<number>
    pfcount(key: string): Promise<number>
    expire(key: string, seconds: number): Promise<number>
}

/** ISO 8601 week in UTC, e.g. 2026-W50. */
export function isoWeek(now: number): string {
    const date = new Date(now)
    const day = date.getUTCDay() || 7
    const thursday = Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate() + 4 - day,
    )
    const year = new Date(thursday).getUTCFullYear()
    const week = Math.ceil(
        ((thursday - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7,
    )
    return `${year}-W${String(week).padStart(2, '0')}`
}

export function reachKeys(now: number) {
    const week = isoWeek(now)
    const month = new Date(now).toISOString().slice(0, 7)
    return {
        week,
        month,
        weekExternal: `${KEY_PREFIX}:${week}:external`,
        weekAll: `${KEY_PREFIX}:${week}:all`,
        monthExternal: `${KEY_PREFIX}:${month}:external`,
        monthAll: `${KEY_PREFIX}:${month}:all`,
    }
}

/** People listening right now, only where a track is actually playing. */
export function collectListenerIds(
    queues: Iterable<QueueLike>,
    internalIds: Set<string>,
): { external: string[]; all: string[] } {
    const external = new Set<string>()
    const all = new Set<string>()
    for (const queue of queues) {
        if (!queue.node.isPlaying() || queue.node.isPaused()) continue
        const members = queue.channel?.members
        if (!members) continue
        const isExternal = !internalIds.has(queue.guild.id)
        for (const [id, member] of members) {
            // Deafened (self or by the server) means not hearing the music.
            if (member.user.bot || member.voice?.deaf) continue
            all.add(id)
            if (isExternal) external.add(id)
        }
    }
    return { external: [...external], all: [...all] }
}

function reachRedis(): ReachRedis | null {
    if (!redisClient.isHealthy()) return null
    return redisClient.getClient() as unknown as ReachRedis | null
}

export async function recordListenerReach(
    sources: Pick<ActiveSessionsSources, 'queues'>,
    now = Date.now(),
    injected?: ReachRedis | null,
): Promise<void> {
    try {
        const redis = injected === undefined ? reachRedis() : injected
        if (!redis) return
        const ids = collectListenerIds(
            sources.queues() as Iterable<QueueLike>,
            getInternalGuildIds(),
        )
        if (ids.all.length === 0) return
        const keys = reachKeys(now)
        const writes: Array<[string, string[]]> = [
            [keys.weekAll, ids.all],
            [keys.monthAll, ids.all],
        ]
        if (ids.external.length > 0) {
            writes.push([keys.weekExternal, ids.external])
            writes.push([keys.monthExternal, ids.external])
        }
        for (const [key, values] of writes) {
            await redis.pfadd(key, ...values)
            await redis.expire(key, KEY_TTL_SECONDS)
        }
    } catch (error) {
        debugLog({
            message: 'Listener reach record failed',
            data: {
                error: error instanceof Error ? error.message : String(error),
            },
        })
    }
}

export async function logListenerReach(
    now = Date.now(),
    injected?: ReachRedis | null,
): Promise<void> {
    try {
        const redis = injected === undefined ? reachRedis() : injected
        if (!redis) return
        const keys = reachKeys(now)
        const [weekExternal, weekAll, monthExternal, monthAll] =
            await Promise.all([
                redis.pfcount(keys.weekExternal),
                redis.pfcount(keys.weekAll),
                redis.pfcount(keys.monthExternal),
                redis.pfcount(keys.monthAll),
            ])
        runWithLogContext({}, () =>
            infoLog({
                message: 'Listener reach',
                data: {
                    week: keys.week,
                    month: keys.month,
                    weekExternal,
                    weekAll,
                    monthExternal,
                    monthAll,
                },
            }),
        )
    } catch (error) {
        debugLog({
            message: 'Listener reach read failed',
            data: {
                error: error instanceof Error ? error.message : String(error),
            },
        })
    }
}
