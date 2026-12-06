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
