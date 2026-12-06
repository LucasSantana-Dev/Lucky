/**
 * Per-guild handover state (deploy, 2026-12-06). Kept apart from the
 * handover logic, with no imports, so the metrics, the snapshot service and
 * the voice handlers can read it without pulling in Redis or the player.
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

/** Where the old bot announces each guild it handed over. */
export const GUILD_HANDOVER_CHANNEL = `lucky:handover:guild:${process.env.CLIENT_ID ?? 'default'}`

let migrating = false
const handedOut = new Set<string>()
const pausedForHandover = new Set<string>()
const received = new Set<string>()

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

export function markGuildReceived(guildId: string): void {
    received.add(guildId)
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
}
