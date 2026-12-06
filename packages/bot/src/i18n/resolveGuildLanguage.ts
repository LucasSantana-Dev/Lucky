import {
    coerceBotLanguage,
    isBotLanguage,
    DEFAULT_BOT_LANGUAGE,
    type BotLanguage,
} from '@lucky/shared/constants'

/**
 * Resolve which language Lucky replies in.
 *
 * Order:
 *   1. `GuildSettings.language`, when the Guild chose something other than
 *      the default. The column defaults to `en`, so a stored `en` cannot be
 *      told apart from "never chose" and counts as not chosen.
 *   2. The Discord language of the person who used the command
 *      (`interaction.locale`), coerced. An unsupported one gives `en`.
 *   3. Discord's `guild.preferredLocale`, coerced, when there is no person
 *      (scheduled posts such as the recap).
 *   4. `en`
 *
 * Step 2 exists because almost every Guild keeps Discord's default `en-US`
 * locale: on 6/12, 22% of external commands came from Spanish Discord clients
 * in en-US Guilds, so the Guild locale alone never showed them Spanish.
 *
 * Caching exists because `GuildSettingsService.getGuildSettings` documents
 * itself as hitting the database directly on every call with no cache. Resolving
 * language per music reply would put a database round trip on the hottest path
 * in the bot. Only this one field is cached: caching the whole settings object
 * would raise staleness questions this does not need to answer.
 */

const TTL_MS = 5 * 60 * 1000

/**
 * What the Guild says, cached. `chosen` is null when the Guild never picked a
 * language; `guildDefault` is what its Discord locale gives.
 */
type GuildLanguage = { chosen: BotLanguage | null; guildDefault: BotLanguage }

type Entry = GuildLanguage & { expiresAt: number }

const cache = new Map<string, Entry>()

// A cold guild that receives several interactions at once would otherwise put
// one settings query on the wire per interaction, which is exactly what the
// cache exists to prevent. Concurrent misses share one load.
type InFlightLoad = { promise: Promise<GuildLanguage> }
const inFlight = new Map<string, InFlightLoad>()

/** Injected so tests do not depend on the real clock. */
let now = (): number => Date.now()

export function __setClockForTests(fn: () => number): void {
    now = fn
}

export function __resetClockForTests(): void {
    now = () => Date.now()
}

/** Number of live cache entries. Test-only: proves expired entries are evicted. */
export function __cacheSizeForTests(): number {
    return cache.size
}

/**
 * Drop a Guild's cached language. MUST be called whenever
 * `GuildSettings.language` is written, or an admin changes the language and
 * sees no effect for up to the TTL.
 */
export function invalidateGuildLanguage(guildId: string): void {
    cache.delete(guildId)
    inFlight.delete(guildId)
}

export function clearGuildLanguageCache(): void {
    cache.clear()
    inFlight.clear()
}

export type GuildLanguageSources = {
    /** Raw `GuildSettings.language`. Unvalidated: rows predate the constraint. */
    settingsLanguage?: unknown
    /** Raw Discord `guild.preferredLocale`, e.g. `pt-BR`, `es-ES`, `en-GB`. */
    preferredLocale?: unknown
    /** Raw Discord `interaction.locale` of the person who used the command. */
    userLocale?: unknown
}

function nonEmpty(value: unknown): value is string {
    return typeof value === 'string' && value.trim() !== ''
}

/** The Guild's own choice, or null when it never made one. */
function guildChoice(settingsLanguage: unknown): BotLanguage | null {
    // Only an EXACT supported tag counts as a deliberate choice. A row holding
    // `pt` or `es-ES` was not written by the validated path, so it is coerced
    // rather than trusted as-is. The column default (`en`) is not a choice.
    if (!nonEmpty(settingsLanguage)) return null
    const language = isBotLanguage(settingsLanguage)
        ? settingsLanguage
        : coerceBotLanguage(settingsLanguage)
    return language === DEFAULT_BOT_LANGUAGE ? null : language
}

function guildLanguageOf(sources: GuildLanguageSources): GuildLanguage {
    return {
        chosen: guildChoice(sources.settingsLanguage),
        guildDefault: nonEmpty(sources.preferredLocale)
            ? coerceBotLanguage(sources.preferredLocale)
            : DEFAULT_BOT_LANGUAGE,
    }
}

function finalLanguage(guild: GuildLanguage, userLocale: unknown): BotLanguage {
    if (guild.chosen) return guild.chosen
    if (nonEmpty(userLocale)) return coerceBotLanguage(userLocale)
    return guild.guildDefault
}

/**
 * Pure resolution, no cache and no IO. Exported so the ordering rules are
 * testable on their own.
 */
export function pickLanguage(sources: GuildLanguageSources): BotLanguage {
    return finalLanguage(guildLanguageOf(sources), sources.userLocale)
}

/**
 * Cached resolution. `load` is invoked once per miss, and concurrent misses
 * for the same Guild share that one call.
 *
 * A `guildId` of null/undefined means there is no Guild to resolve against:
 * music commands guard this case explicitly (album.ts, artist.ts, queryUtils.ts,
 * playHandler.ts), and those paths get the default.
 */
export async function resolveGuildLanguage(
    guildId: string | null | undefined,
    load: () => Promise<GuildLanguageSources>,
    userLocale?: unknown,
): Promise<BotLanguage> {
    if (!guildId) {
        return nonEmpty(userLocale)
            ? coerceBotLanguage(userLocale)
            : DEFAULT_BOT_LANGUAGE
    }
    return finalLanguage(await loadGuildLanguage(guildId, load), userLocale)
}

async function loadGuildLanguage(
    guildId: string,
    load: () => Promise<GuildLanguageSources>,
): Promise<GuildLanguage> {
    const hit = cache.get(guildId)
    if (hit) {
        if (hit.expiresAt > now()) return hit
        // Drop it on the way past. cache.set is otherwise the only write, so
        // every guild ever resolved would keep an entry for the life of the
        // process, including guilds that stopped playing or left.
        cache.delete(guildId)
    }

    const pending = inFlight.get(guildId)
    if (pending) return pending.promise

    // A stable identity for this load, so the body can ask whether it is
    // still the registered one. A promise cannot reference itself from inside
    // its own executor, and a plain holder avoids that entirely.
    const entry = {} as InFlightLoad
    entry.promise = (async () => {
        try {
            const language = guildLanguageOf(await load())
            // Losing the in-flight slot means invalidateGuildLanguage() ran
            // while this load was on the wire, so the value just read is
            // already stale. Writing it would undo the invalidation and pin
            // the OLD language for a whole TTL.
            if (inFlight.get(guildId) === entry) {
                cache.set(guildId, { ...language, expiresAt: now() + TTL_MS })
            }
            return language
        } catch {
            // A settings lookup that fails must not break a music reply. Fall
            // back (the person's language, else English) and do NOT cache, so
            // the next call retries rather than pinning a guess for the TTL.
            return { chosen: null, guildDefault: DEFAULT_BOT_LANGUAGE }
        } finally {
            // Only clear our OWN entry. An invalidation may have dropped it
            // mid-flight and a newer request registered since; deleting that
            // one would orphan it and defeat its deduping.
            if (inFlight.get(guildId) === entry) inFlight.delete(guildId)
        }
    })()

    inFlight.set(guildId, entry)
    return entry.promise
}
