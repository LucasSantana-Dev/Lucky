import { randomUUID } from 'node:crypto'
import { redisClient } from '@lucky/shared/services'
import { infoLog, warnLog } from '@lucky/shared/utils'
import { isStandby, setLeaseHeld, setStandby } from './handoverState'

export { isStandby }

/**
 * Which bot process is the active one (deploy handover).
 *
 * On a deploy a second bot container boots next to the running one, logs in
 * and waits as a standby. The running bot holds this Redis lease and lets it
 * go only at the very end of its shutdown, after it saved the sessions and
 * left every voice channel. Once the deploy has stopped the old bot it asks
 * the standby to take over (SIGWINCH, see requestActivation); the standby then
 * takes the lease and restores the sessions, so the listeners hear a pause of
 * a voice join instead of a whole boot.
 *
 * A missing lease alone is not a handover: a running bot whose key was
 * evicted, or lost in a Redis restart, takes it back at its next renewal
 * (every RENEW_EVERY_MS). So a standby takes a free lease on its own only
 * after it stayed free for VACANT_TAKEOVER_MS, more than two renewals: then
 * the old bot is gone (a plain recreate, a crash) and nobody would ask.
 * When the deploy asks, the standby waits for the old bot to release the
 * lease, up to ACTIVATION_MAX_WAIT_MS.
 *
 * A bot that cannot read Redis at boot, or finds the lease held by its own
 * container (a docker restart keeps the hostname), is active at once:
 * without the handover it behaves as before. A failed renewal never demotes
 * the active bot, because stopping the music on a Redis blip is worse. That
 * holds even when a standby took the lease meanwhile (it does so only after
 * VACANT_TAKEOVER_MS without a renewal): the deploy that started the standby
 * stops this bot next, and lucky_bot_handover_supported reads 0 while the
 * lease is not held, so no new standby is started next to it.
 *
 * A standby never takes over a lease someone else still holds: when the old
 * bot is still renewing after ACTIVATION_MAX_WAIT_MS (it did not stop), it
 * keeps waiting and the deploy, seeing no takeover, removes it.
 */
/**
 * Per Discord application, so a second bot (staging, a dev bot) that shares
 * the Redis never waits on this one.
 */
export const ACTIVE_LEASE_KEY = `lucky:bot:active:${process.env.CLIENT_ID ?? 'default'}`
export const ACTIVE_LEASE_TTL_MS = 15_000
const RENEW_EVERY_MS = 5_000
const STANDBY_POLL_MS = 250
/** Longer than the TTL: a lease left by a crashed bot expires within it. */
export const ACTIVATION_MAX_WAIT_MS = 20_000
/** More than two renewals of a live bot. */
export const VACANT_TAKEOVER_MS = 12_000
const VACANCY_POLL_MS = 1_000

const RENEW_SCRIPT =
    'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("PEXPIRE", KEYS[1], ARGV[2]) else return 0 end'
const RELEASE_SCRIPT =
    'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end'

type LeaseRedis = {
    set(
        key: string,
        value: string,
        px: 'PX',
        ttl: number,
        nx: 'NX',
    ): Promise<string | null>
    get(key: string): Promise<string | null>
    eval(
        script: string,
        keys: number,
        ...args: (string | number)[]
    ): Promise<unknown>
}

type LeaseState = 'unknown' | 'standby' | 'active'

// Docker always sets HOSTNAME. Without it no two processes may look like the
// same container, or a second bot would delete a live lease.
const host = process.env.HOSTNAME || `nohost-${randomUUID().slice(0, 8)}`
const holderId = `${host}:${process.pid}:${randomUUID().slice(0, 8)}`

let state: LeaseState = 'unknown'
let renewTimer: ReturnType<typeof setInterval> | null = null
let pollTimer: ReturnType<typeof setTimeout> | null = null
let vacancyTimer: ReturnType<typeof setTimeout> | null = null
let vacantSince: number | null = null
let activationRequested = false
let activeSince: number | null = null
let resolveActive: (() => void) | null = null
let activePromise = new Promise<void>((resolve) => {
    resolveActive = resolve
})
let redisOverride: LeaseRedis | null | undefined
let waitOverLogged = false
/**
 * Bumped by releaseActiveLease: a renewal or acquisition still in flight
 * from before the release must not take the lease back afterwards.
 */
let generation = 0
const activationHooks: Array<() => void> = []
const activationRequestHooks: Array<() => void> = []

/**
 * Runs `hook` once, when the deploy asks this standby to take over: the old
 * bot is stopping and has saved its sessions, but still holds the lease for
 * a second or two. Work that only reads (the stream prewarm) can start here
 * instead of at the takeover.
 */
export function onActivationRequested(hook: () => void): void {
    activationRequestHooks.push(hook)
}

/**
 * Runs `hook` synchronously when this standby takes over, before anything
 * awaiting whenActive() resumes. Runs at once on a bot that is already active.
 */
export function onActivation(hook: () => void): void {
    if (state === 'active') {
        hook()
        return
    }
    activationHooks.push(hook)
}

function leaseRedis(): LeaseRedis | null {
    if (redisOverride !== undefined) return redisOverride
    if (!redisClient.isHealthy()) return null
    return redisClient.getClient() as unknown as LeaseRedis | null
}

function holderHost(value: string): string {
    return value.split(':')[0] ?? ''
}

function startRenewing(): void {
    if (renewTimer) return
    renewTimer = setInterval(() => {
        const redis = leaseRedis()
        if (!redis) {
            setLeaseHeld(false)
            return
        }
        const gen = generation
        redis
            .eval(
                RENEW_SCRIPT,
                1,
                ACTIVE_LEASE_KEY,
                holderId,
                ACTIVE_LEASE_TTL_MS,
            )
            .then(async (renewed) => {
                if (gen !== generation) return
                if (renewed === 1) {
                    setLeaseHeld(true)
                    return
                }
                // Lost (expired during a Redis blip): take it back if free.
                const taken = await redis.set(
                    ACTIVE_LEASE_KEY,
                    holderId,
                    'PX',
                    ACTIVE_LEASE_TTL_MS,
                    'NX',
                )
                if (gen !== generation) {
                    // Released meanwhile: give back what this just took.
                    if (taken === 'OK') {
                        await redis.eval(
                            RELEASE_SCRIPT,
                            1,
                            ACTIVE_LEASE_KEY,
                            holderId,
                        )
                    }
                    return
                }
                // Renewals pile up while Redis stalls: an older one can take
                // the key back just before this one tries. Holding it is not
                // "another bot" (prod 6/12, one bot, 5 such warnings).
                const ownsIt =
                    taken === 'OK' ||
                    (await redis.get(ACTIVE_LEASE_KEY)) === holderId
                if (gen !== generation) return
                setLeaseHeld(ownsIt)
                if (!ownsIt) {
                    warnLog({
                        message:
                            'Handover: another bot holds the active lease; staying active',
                    })
                }
            })
            .catch((error: unknown) => {
                if (gen === generation) setLeaseHeld(false)
                warnLog({ message: 'Handover: lease renewal failed', error })
            })
    }, RENEW_EVERY_MS)
    renewTimer.unref?.()
}

function becomeActive(reason: string, leaseTaken: boolean): void {
    if (state === 'active') return
    setLeaseHeld(leaseTaken)
    const wasStandby = state === 'standby'
    state = 'active'
    setStandby(false)
    activeSince = Date.now()
    if (pollTimer) clearTimeout(pollTimer)
    pollTimer = null
    if (vacancyTimer) clearTimeout(vacancyTimer)
    vacancyTimer = null
    startRenewing()
    infoLog({
        message: wasStandby
            ? 'Handover: standby took over as the active bot'
            : 'Handover: active bot',
        data: { reason, holderId },
    })
    for (const hook of activationHooks.splice(0)) {
        try {
            hook()
        } catch (error) {
            warnLog({ message: 'Handover: activation hook failed', error })
        }
    }
    resolveActive?.()
}

async function giveBack(redis: LeaseRedis): Promise<void> {
    try {
        await redis.eval(RELEASE_SCRIPT, 1, ACTIVE_LEASE_KEY, holderId)
    } catch {
        // Expires within ACTIVE_LEASE_TTL_MS.
    }
}

async function tryAcquire(redis: LeaseRedis): Promise<boolean> {
    const taken = await redis.set(
        ACTIVE_LEASE_KEY,
        holderId,
        'PX',
        ACTIVE_LEASE_TTL_MS,
        'NX',
    )
    return taken === 'OK'
}

function pollForLease(deadline: number): void {
    pollTimer = setTimeout(() => {
        pollTimer = null
        const redis = leaseRedis()
        if (!redis) {
            // The deploy asked and nobody can answer for the old bot.
            becomeActive('activation_requested_without_redis', false)
            return
        }
        const gen = generation
        tryAcquire(redis)
            .then(async (taken) => {
                if (gen !== generation) {
                    if (taken) await giveBack(redis)
                    return
                }
                if (taken) {
                    becomeActive('lease_released', true)
                    return
                }
                if (Date.now() >= deadline && !waitOverLogged) {
                    // Someone still renews it: the old bot did not stop.
                    // Taking over would make two active bots; keep waiting.
                    waitOverLogged = true
                    warnLog({
                        message:
                            'Handover: the lease is still held after the wait; staying standby',
                    })
                }
                pollForLease(deadline)
            })
            .catch(() => {
                if (gen !== generation) return
                if (Date.now() >= deadline) {
                    // Redis fails: nobody can hold the lease either.
                    becomeActive('activation_wait_over_redis_error', false)
                } else pollForLease(deadline)
            })
    }, STANDBY_POLL_MS)
}

/**
 * The deploy stopped the old bot: take over as soon as its lease is free.
 * Returns false when this process is not a standby (nothing to do).
 */
export function requestActivation(now = Date.now()): boolean {
    if (state !== 'standby' || activationRequested) return false
    activationRequested = true
    infoLog({
        message: 'Handover: activation requested',
        data: { holderId },
    })
    for (const hook of activationRequestHooks.splice(0)) {
        try {
            hook()
        } catch (error) {
            warnLog({
                message: 'Handover: activation request hook failed',
                error,
            })
        }
    }
    pollForLease(now + ACTIVATION_MAX_WAIT_MS)
    return true
}

function watchVacancy(): void {
    vacancyTimer = setTimeout(() => {
        vacancyTimer = null
        if (state !== 'standby') return
        const redis = leaseRedis()
        // Without Redis nobody can tell whether the old bot is alive.
        if (!redis) {
            vacantSince = null
            watchVacancy()
            return
        }
        redis
            .get(ACTIVE_LEASE_KEY)
            .then(async (holder) => {
                if (state !== 'standby') return
                if (holder !== null) {
                    vacantSince = null
                    return
                }
                const now = Date.now()
                vacantSince ??= now
                if (now - vacantSince < VACANT_TAKEOVER_MS) return
                const gen = generation
                const taken = await tryAcquire(redis)
                if (gen !== generation) {
                    if (taken) await giveBack(redis)
                    return
                }
                if (taken) becomeActive('lease_vacant', true)
            })
            .catch(() => {
                vacantSince = null
            })
            .finally(() => {
                if (state === 'standby') watchVacancy()
            })
    }, VACANCY_POLL_MS)
    vacancyTimer.unref?.()
}

/**
 * Decides at boot whether this process is the active bot or a standby.
 * A standby stays one until the deploy asks (requestActivation).
 */
export async function claimActiveLease(): Promise<'active' | 'standby'> {
    if (state !== 'unknown') return state
    const redis = leaseRedis()
    if (!redis) {
        becomeActive('redis_unavailable', false)
        return 'active'
    }
    try {
        if (await tryAcquire(redis)) {
            becomeActive('lease_free', true)
            return 'active'
        }
        const current = await redis.get(ACTIVE_LEASE_KEY)
        if (current === null) {
            if (await tryAcquire(redis)) {
                becomeActive('lease_free', true)
                return 'active'
            }
        } else if (holderHost(current) === host) {
            // This container restarted: the lease is our own earlier run's.
            await redis.eval(RELEASE_SCRIPT, 1, ACTIVE_LEASE_KEY, current)
            if (await tryAcquire(redis)) {
                becomeActive('same_container', true)
                return 'active'
            }
        }
    } catch (error) {
        warnLog({ message: 'Handover: could not read the active lease', error })
        becomeActive('redis_error', false)
        return 'active'
    }
    state = 'standby'
    setStandby(true)
    infoLog({
        message: 'Handover: another bot is active; waiting as standby',
        data: { holderId },
    })
    watchVacancy()
    return 'standby'
}

/** Resolves once this process is the active bot. */
export function whenActive(): Promise<void> {
    return activePromise
}

export function activeLeaseHolderId(): string {
    return holderId
}

/**
 * Lets the lease go. Called at the very end of shutdown, after the sessions
 * were saved and the voice connections closed, so the standby never joins a
 * channel the old bot is still leaving.
 */
export async function releaseActiveLease(): Promise<void> {
    if (renewTimer) clearInterval(renewTimer)
    renewTimer = null
    if (pollTimer) clearTimeout(pollTimer)
    pollTimer = null
    if (vacancyTimer) clearTimeout(vacancyTimer)
    vacancyTimer = null
    generation += 1
    const wasActive = state === 'active'
    // A later initialization claims the lease again from scratch.
    state = 'unknown'
    activationRequested = false
    vacantSince = null
    setLeaseHeld(false)
    if (!wasActive) return
    const redis = leaseRedis()
    if (!redis) return
    try {
        await redis.eval(RELEASE_SCRIPT, 1, ACTIVE_LEASE_KEY, holderId)
        infoLog({
            message: 'Handover: released the active lease',
            data: {
                holderId,
                activeForMs: activeSince ? Date.now() - activeSince : null,
            },
        })
    } catch (error) {
        warnLog({ message: 'Handover: could not release the lease', error })
    }
}

/** Test seam. */
export function resetActiveLeaseForTests(redis?: LeaseRedis | null): void {
    if (renewTimer) clearInterval(renewTimer)
    if (pollTimer) clearTimeout(pollTimer)
    renewTimer = null
    pollTimer = null
    if (vacancyTimer) clearTimeout(vacancyTimer)
    vacancyTimer = null
    vacantSince = null
    activationRequested = false
    waitOverLogged = false
    generation += 1
    state = 'unknown'
    setStandby(false)
    setLeaseHeld(false)
    activeSince = null
    activationHooks.length = 0
    activationRequestHooks.length = 0
    activePromise = new Promise<void>((resolve) => {
        resolveActive = resolve
    })
    redisOverride = redis
}
