import { constants } from '@lucky/shared/config'

/**
 * The volume each guild's listeners chose with /volume or the web player.
 * `queue.node.volume` cannot be read back for it: the transition fade writes
 * the transformer on every tick, so it holds the faded level. Kept for the
 * process, so a chosen volume lasts across tracks instead of going back to
 * the default when the next one starts. Set it through `setChosenVolume` in
 * transitionFade.ts, which also moves the running fade.
 */
const chosenVolumes = new Map<string, number>()

/** The volume this guild's listeners chose, or the default. */
export function chosenVolume(guildId: string): number {
    return chosenVolumes.get(guildId) ?? constants.VOLUME
}

export function rememberChosenVolume(guildId: string, volume: number): void {
    chosenVolumes.set(guildId, volume)
}

/** For tests: forgets every guild's chosen volume. */
export function clearChosenVolumes(): void {
    chosenVolumes.clear()
}
