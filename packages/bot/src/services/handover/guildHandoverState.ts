/**
 * Per-guild handover state (deploy, 2026-12-06). Kept apart from the
 * handover logic, importing only handoverState (itself import free), so the
 * metrics, the snapshot service and the voice handlers can read it without
 * pulling in Redis or the player.
 *
 * Old bot: `migrating` is set once SIGUSR2 found a standby; each guild it
 * handed over is in `handedOut` and this process leaves it alone from then
 * on (no saves, no snapshot deletes, no recovery, no interactions).
 * `pausedForHandover` holds the guilds this process paused at a track start
 * to hand them over: their snapshot must say playing, not paused.
 *
 * Standby: `received` holds the guilds the old bot handed to it. Until it is
 * fully active it answers interactions for those guilds only.
 */
import { isStandby } from './handoverState'

/** Where the old bot announces each guild it handed over. */
export const GUILD_HANDOVER_CHANNEL = `lucky:handover:guild:${process.env.CLIENT_ID ?? 'default'}`

let migrating = false
const handedOut = new Set<string>()
const pausedForHandover = new Set<string>()
const received = new Map<string, number>()
// Old bot: guilds between "handed out" and "published" (or taken back). The
// pending gauge counts them: their queue is gone from the player already.
const inFlight = new Set<string>()
// Standby: restores of received guilds still running, so the startup sweep
// at the full activation waits for them instead of restoring twice.
const receiving = new Map<string, Promise<boolean>>()

export function isGuildMigrationActive(): boolean {
    return migrating
}

export function setGuildMigrationActive(value: boolean): void {
    migrating = value
}

export function isGuildHandedOut(guildId: string | null | undefined): boolean {
    return Boolean(guildId) && handedOut.has(guildId as string)
}

export function markGuildHandedOut(guildId: string): void {
    handedOut.add(guildId)
}

/** The handover failed after the mark: this process owns the guild again. */
export function unmarkGuildHandedOut(guildId: string): void {
    handedOut.delete(guildId)
}

export function isGuildPausedForHandover(
    guildId: string | null | undefined,
): boolean {
    return Boolean(guildId) && pausedForHandover.has(guildId as string)
}

export function markGuildPausedForHandover(guildId: string): void {
    pausedForHandover.add(guildId)
}

export function clearGuildPausedForHandover(guildId: string): void {
    pausedForHandover.delete(guildId)
}

export function markGuildReceived(guildId: string, now = Date.now()): void {
    received.set(guildId, now)
}

/** When this standby received the guild, or undefined. */
export function guildReceivedAt(guildId: string): number | undefined {
    return received.get(guildId)
}

export function markGuildHandoverInFlight(guildId: string): void {
    inFlight.add(guildId)
}

export function clearGuildHandoverInFlight(guildId: string): void {
    inFlight.delete(guildId)
}

export function isGuildHandoverInFlight(
    guildId: string | null | undefined,
): boolean {
    return Boolean(guildId) && inFlight.has(guildId as string)
}

export function handoverInFlightGuildIds(): string[] {
    return [...inFlight]
}

export function setGuildReceiving(
    guildId: string,
    restore: Promise<boolean> | null,
): void {
    if (restore) receiving.set(guildId, restore)
    else receiving.delete(guildId)
}

/** The restore of a received guild still running, if any. */
export function guildReceiving(guildId: string): Promise<boolean> | undefined {
    return receiving.get(guildId)
}

export function isGuildReceived(guildId: string | null | undefined): boolean {
    return Boolean(guildId) && received.has(guildId as string)
}

/**
 * Whether this process answers an interaction from `guildId` (null for a
 * DM). A standby answers only the guilds handed to it, and no DMs; an active
 * bot answers everything except the guilds it handed over.
 */
export function shouldHandleGuildInteraction(
    guildId: string | null | undefined,
    standby: boolean,
): boolean {
    if (standby) return isGuildReceived(guildId)
    return !isGuildHandedOut(guildId)
}

/** Test seam. */
export function resetGuildHandoverStateForTests(): void {
    migrating = false
    handedOut.clear()
    pausedForHandover.clear()
    received.clear()
    inFlight.clear()
    receiving.clear()
}

/** Whether this process plays `guildId` now (interactions, voice, web). */
export function ownsGuild(guildId: string | null | undefined): boolean {
    return shouldHandleGuildInteraction(guildId, isStandby())
}
