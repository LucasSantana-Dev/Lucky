/**
 * Whether this process waits as a deploy standby (activeLease.ts). Kept apart
 * from the lease, with no imports, so the metrics module can read it without
 * pulling in Redis and the shared services.
 */
let standby = false

export function isStandby(): boolean {
    return standby
}

export function setStandby(value: boolean): void {
    standby = value
}

/**
 * Whether this active bot holds the Redis lease, so a standby can wait on it.
 * False without Redis: a standby would then take over on its own, so the
 * deploy must not start one (lucky_bot_handover_supported reads this).
 */
let leaseHeld = false

export function holdsActiveLease(): boolean {
    return leaseHeld
}

export function setLeaseHeld(value: boolean): void {
    leaseHeld = value
}
