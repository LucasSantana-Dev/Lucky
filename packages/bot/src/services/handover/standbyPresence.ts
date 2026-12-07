import { redisClient } from '@lucky/shared/services'
import { warnLog } from '@lucky/shared/utils'

/**
 * Standby presence (per-guild handover, 2026-12-06).
 *
 * A standby that is ready to take guilds one at a time writes this key and
 * renews it while it waits. The old bot reads it on SIGUSR2: with the key
 * there it hands each guild over at its next track boundary, without it it
 * holds every session as before (restartDrain.ts). The TTL makes a standby
 * that died stop counting within STANDBY_PRESENCE_TTL_MS.
 */
export const STANDBY_PRESENCE_KEY = `lucky:bot:standby:${process.env.CLIENT_ID ?? 'default'}`
export const STANDBY_PRESENCE_TTL_MS = 15_000
const RENEW_EVERY_MS = 5_000

const RELEASE_SCRIPT =
    'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end'

type PresenceRedis = {
    set(key: string, value: string, px: 'PX', ttl: number): Promise<unknown>
    get(key: string): Promise<string | null>
    eval(
        script: string,
        keys: number,
        ...args: (string | number)[]
    ): Promise<unknown>
}

let redisOverride: PresenceRedis | null | undefined
let timer: ReturnType<typeof setInterval> | null = null
let presenceHolder: string | null = null

function presenceRedis(): PresenceRedis | null {
    if (redisOverride !== undefined) return redisOverride
    if (!redisClient.isHealthy()) return null
    return redisClient.getClient() as unknown as PresenceRedis | null
}

async function writePresence(holderId: string): Promise<void> {
    const redis = presenceRedis()
    if (!redis) return
    try {
        await redis.set(
            STANDBY_PRESENCE_KEY,
            holderId,
            'PX',
            STANDBY_PRESENCE_TTL_MS,
        )
    } catch (error) {
        warnLog({
            message: 'Handover: could not write standby presence',
            error,
        })
    }
}

/** Starts announcing this standby. Idempotent. */
export async function startStandbyPresence(holderId: string): Promise<void> {
    if (timer) return
    presenceHolder = holderId
    timer = setInterval(() => {
        void writePresence(holderId)
    }, RENEW_EVERY_MS)
    timer.unref?.()
    await writePresence(holderId)
}

/** Stops announcing and removes the key if it is still ours. */
export async function stopStandbyPresence(): Promise<void> {
    if (timer) clearInterval(timer)
    timer = null
    const holderId = presenceHolder
    presenceHolder = null
    if (!holderId) return
    const redis = presenceRedis()
    if (!redis) return
    try {
        await redis.eval(RELEASE_SCRIPT, 1, STANDBY_PRESENCE_KEY, holderId)
    } catch {
        // Expires within STANDBY_PRESENCE_TTL_MS.
    }
}

/** Whether a standby announced itself recently. False without Redis. */
export async function isStandbyPresent(): Promise<boolean> {
    const redis = presenceRedis()
    if (!redis) return false
    try {
        return (await redis.get(STANDBY_PRESENCE_KEY)) !== null
    } catch (error) {
        warnLog({ message: 'Handover: could not read standby presence', error })
        return false
    }
}

/** Test seam. */
export function resetStandbyPresenceForTests(
    redis?: PresenceRedis | null,
): void {
    if (timer) clearInterval(timer)
    timer = null
    presenceHolder = null
    redisOverride = redis
}
