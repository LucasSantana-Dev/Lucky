import { redisClient } from '@lucky/shared/services'

/**
 * "Play the mix" clicked outside voice arms it for this long: the recap goes
 * out on Sunday, when almost nobody is in a call, so the click waits for the
 * member's next join instead of asking them to come back and click again.
 */
export const ARMED_MIX_TTL_MS = 48 * 60 * 60 * 1000

const REDIS_PREFIX = 'recap_mix_armed:'

export type ArmedMix = {
    scope: 'week' | 'year'
    /** Where the click happened: the player panel goes there. */
    channelId: string | null
    armedAt: number
}

// Memory side: the only store when Redis is down. Redis keeps the arm across
// a deploy, which a 48 h wait almost always crosses.
// `stored` marks an arm Redis also holds: Redis is then the only claim, so a
// second process that already took it there cannot be doubled from memory.
const armed = new Map<
    string,
    ArmedMix & { expiresAt: number; stored: boolean }
>()

function keyOf(guildId: string, userId: string): string {
    return `${guildId}:${userId}`
}

/** Test hook: forget every armed mix. */
export function resetArmedMixState(): void {
    armed.clear()
}

/**
 * Arms (or re-arms) the member's mix; returns when it expires. Passing the
 * original `armedAt` puts a mix back without extending its 48 h.
 */
export async function armMix(
    guildId: string,
    userId: string,
    mix: Omit<ArmedMix, 'armedAt'> & { armedAt?: number },
    now = Date.now(),
): Promise<number> {
    // Arms nobody came back for would otherwise stay in memory for good.
    for (const [key, value] of armed) {
        if (value.expiresAt <= now) armed.delete(key)
    }
    const entry: ArmedMix = { ...mix, armedAt: mix.armedAt ?? now }
    const expiresAt = entry.armedAt + ARMED_MIX_TTL_MS
    if (expiresAt <= now) return expiresAt
    const stored =
        redisClient.isHealthy() &&
        (await redisClient.setex(
            `${REDIS_PREFIX}${keyOf(guildId, userId)}`,
            Math.ceil((expiresAt - now) / 1000),
            JSON.stringify(entry),
        ))
    armed.set(keyOf(guildId, userId), { ...entry, expiresAt, stored })
    return expiresAt
}

/** Disarms the member's mix; true when one was armed. */
export async function cancelArmedMix(
    guildId: string,
    userId: string,
    now = Date.now(),
): Promise<boolean> {
    const key = keyOf(guildId, userId)
    const local = armed.get(key)
    armed.delete(key)
    let remote = false
    if (redisClient.isHealthy()) {
        remote = await redisClient.del(`${REDIS_PREFIX}${key}`)
    }
    return remote || (local !== undefined && local.expiresAt > now)
}

function parse(raw: string | null): ArmedMix | null {
    if (!raw) return null
    try {
        const value = JSON.parse(raw) as Partial<ArmedMix>
        if (value.scope !== 'week' && value.scope !== 'year') return null
        return {
            scope: value.scope,
            channelId:
                typeof value.channelId === 'string' ? value.channelId : null,
            armedAt: typeof value.armedAt === 'number' ? value.armedAt : 0,
        }
    } catch {
        return null
    }
}

/**
 * Claims the member's armed mix, once. With Redis the claim is a delete that
 * only succeeds for the value read, so two bot processes during a handover
 * cannot both start it.
 */
export async function takeArmedMix(
    guildId: string,
    userId: string,
    now = Date.now(),
): Promise<ArmedMix | null> {
    const key = keyOf(guildId, userId)
    const local = armed.get(key)
    armed.delete(key)
    if (redisClient.isHealthy()) {
        const raw = await redisClient.get(`${REDIS_PREFIX}${key}`)
        if (raw) {
            const mix = parse(raw)
            const claimed = await redisClient.delIfValueMatches(
                `${REDIS_PREFIX}${key}`,
                raw,
            )
            return claimed ? mix : null
        }
        if (local?.stored) return null
    }
    if (!local || local.expiresAt <= now) return null
    const { expiresAt: _expiresAt, stored: _stored, ...mix } = local
    return mix
}

/** True when the member has a mix waiting; does not claim it. */
export async function hasArmedMix(
    guildId: string,
    userId: string,
    now = Date.now(),
): Promise<boolean> {
    const key = keyOf(guildId, userId)
    const local = armed.get(key)
    if (local !== undefined && local.expiresAt > now) return true
    if (!redisClient.isHealthy()) return false
    return redisClient.exists(`${REDIS_PREFIX}${key}`)
}
