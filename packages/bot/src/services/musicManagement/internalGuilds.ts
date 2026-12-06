// Job and Palácio do Loló. INTERNAL_GUILD_IDS (comma separated) replaces this.
const DEFAULT_INTERNAL_GUILD_IDS = ['1091067952599674980', '436677047159619594']

/**
 * Guilds run by the owner (~90% of all plays), kept apart so the external
 * ones can be read on their own. No imports on purpose: player modules that
 * only need this set must not pull in the shared barrels.
 */
export function getInternalGuildIds(): Set<string> {
    const raw = process.env.INTERNAL_GUILD_IDS
    if (raw === undefined || raw.trim() === '') {
        return new Set(DEFAULT_INTERNAL_GUILD_IDS)
    }
    return new Set(
        raw
            .split(',')
            .map((id) => id.trim())
            .filter((id) => /^\d{17,20}$/.test(id)),
    )
}
