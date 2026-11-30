import { errorLog, getPrismaClient } from '@lucky/shared/utils'
import { normalizeArtistKey } from '@lucky/shared/utils/artistKey'
import { cleanAuthor } from '../../utils/music/searchQueryCleaner'
import { primaryArtistName } from '../../utils/music/trackNormalization'

/** What `/taste view` reads for one person in one server. */
export const MEMBER_HISTORY_DAYS = 90
/** What `/taste server` reads for the server. */
export const SERVER_HISTORY_DAYS = 30
export const TOP_ARTISTS = 10
export const TOP_REQUESTERS = 3
/** Raw author groups read before merging "Artist - Topic" and features. */
const AUTHOR_GROUPS = 60

export type ArtistCount = { name: string; count: number }

export type MemberTaste = {
    preferred: string[]
    blocked: string[]
    topRequested: ArtistCount[]
}

export type ServerTaste = {
    topArtists: ArtistCount[]
    topRequesters: string[]
}

const DAY_MS = 86_400_000

function since(days: number): Date {
    return new Date(Date.now() - days * DAY_MS)
}

/**
 * Folds raw author groups ("Beyoncé - Topic", "Beyoncé feat. JAY-Z") into
 * one count per artist, best first. Only requests people made count:
 * autoplay picks and skipped songs are left out by the queries.
 */
export function mergeAuthorCounts(
    rows: ReadonlyArray<{ author: string; _count: { _all: number } }>,
    limit: number,
): ArtistCount[] {
    const merged = new Map<string, ArtistCount>()
    for (const row of rows) {
        const name = primaryArtistName(cleanAuthor(row.author)).trim()
        const key = normalizeArtistKey(name)
        if (!key) continue
        const entry = merged.get(key)
        if (entry) entry.count += row._count._all
        else merged.set(key, { name, count: row._count._all })
    }
    return [...merged.values()]
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
        .slice(0, limit)
}

async function requestedArtists(
    where: Record<string, unknown>,
    days: number,
    limit: number,
): Promise<ArtistCount[]> {
    const db = getPrismaClient()
    const rows = await db.trackHistory.groupBy({
        by: ['author'],
        where: {
            ...where,
            isAutoplay: false,
            skipped: false,
            playedAt: { gte: since(days) },
        },
        _count: { _all: true },
        orderBy: [{ _count: { author: 'desc' } }],
        take: AUTHOR_GROUPS,
    })
    return mergeAuthorCounts(rows, limit)
}

async function artistPreferences(
    guildId: string,
    userId: string,
): Promise<{ preferred: string[]; blocked: string[] }> {
    const db = getPrismaClient()
    const rows = await db.userArtistPreference.findMany({
        where: { guildId, discordUserId: userId },
        select: { artistName: true, preference: true },
        orderBy: { updatedAt: 'desc' },
        take: 200,
    })
    const preferred: string[] = []
    const blocked: string[] = []
    for (const row of rows) {
        if (!row.artistName) continue
        if (row.preference === 'prefer') preferred.push(row.artistName)
        else if (row.preference === 'block') blocked.push(row.artistName)
    }
    return { preferred, blocked }
}

/** One person's taste in one server. A failed read gives an empty profile. */
export async function getMemberTaste(
    guildId: string,
    userId: string,
): Promise<MemberTaste> {
    try {
        const [prefs, topRequested] = await Promise.all([
            artistPreferences(guildId, userId),
            requestedArtists(
                { guildId, playedBy: userId },
                MEMBER_HISTORY_DAYS,
                TOP_ARTISTS,
            ),
        ])
        return { ...prefs, topRequested }
    } catch (error) {
        errorLog({
            message: 'Failed to load member taste',
            error,
            data: { guildId },
        })
        return { preferred: [], blocked: [], topRequested: [] }
    }
}

/** What the server asks for most, and who asks the most. */
export async function getServerTaste(guildId: string): Promise<ServerTaste> {
    try {
        const db = getPrismaClient()
        const [topArtists, requesters] = await Promise.all([
            requestedArtists({ guildId }, SERVER_HISTORY_DAYS, TOP_ARTISTS),
            db.trackHistory.groupBy({
                by: ['playedBy'],
                where: {
                    guildId,
                    isAutoplay: false,
                    playedBy: { not: null },
                    playedAt: { gte: since(SERVER_HISTORY_DAYS) },
                },
                _count: { _all: true },
                orderBy: [{ _count: { playedBy: 'desc' } }],
                take: TOP_REQUESTERS,
            }),
        ])
        return {
            topArtists,
            topRequesters: requesters
                .map((r) => r.playedBy)
                .filter((id): id is string => Boolean(id)),
        }
    } catch (error) {
        errorLog({
            message: 'Failed to load server taste',
            error,
            data: { guildId },
        })
        return { topArtists: [], topRequesters: [] }
    }
}

const SUGGESTION_TTL_MS = 5 * 60_000
const SUGGESTION_CACHE_MAX = 500
const suggestionCache = new Map<
    string,
    { names: string[]; expiresAt: number }
>()

export function __resetTasteSuggestionCacheForTests(): void {
    suggestionCache.clear()
}

/**
 * Artist names for the `artist` option, from this person's own profile and
 * requests here, then the server's. Cached for a few minutes: Discord asks on
 * every keystroke and drops answers after 3 seconds.
 */
async function candidateNames(
    guildId: string,
    userId: string,
    mode: 'add' | 'remove',
): Promise<string[]> {
    const cacheKey = `${guildId}:${userId}:${mode}`
    const cached = suggestionCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) return cached.names

    const prefs = await artistPreferences(guildId, userId)
    let names: string[]
    if (mode === 'remove') {
        names = [...prefs.preferred, ...prefs.blocked]
    } else {
        const [own, server] = await Promise.all([
            requestedArtists(
                { guildId, playedBy: userId },
                MEMBER_HISTORY_DAYS,
                25,
            ),
            requestedArtists({ guildId }, SERVER_HISTORY_DAYS, 25),
        ])
        // Already saved either way: offering them again reads as a no-op.
        const saved = new Set(
            [...prefs.preferred, ...prefs.blocked].map((n) =>
                normalizeArtistKey(n),
            ),
        )
        names = [...own, ...server]
            .map((a) => a.name)
            .filter((n) => !saved.has(normalizeArtistKey(n)))
    }
    const seen = new Set<string>()
    names = names.filter((n) => {
        const key = normalizeArtistKey(n)
        if (!key || seen.has(key)) return false
        seen.add(key)
        return true
    })

    if (suggestionCache.size >= SUGGESTION_CACHE_MAX) {
        const oldest = suggestionCache.keys().next().value
        if (oldest !== undefined) suggestionCache.delete(oldest)
    }
    suggestionCache.set(cacheKey, {
        names,
        expiresAt: Date.now() + SUGGESTION_TTL_MS,
    })
    return names
}

/** Forget cached suggestions after a change, so `remove` lists it at once. */
export function invalidateTasteSuggestions(
    guildId: string,
    userId: string,
): void {
    suggestionCache.delete(`${guildId}:${userId}:add`)
    suggestionCache.delete(`${guildId}:${userId}:remove`)
}

/**
 * Autocomplete answer for `/taste more|less|remove`. Names that start with
 * what was typed come first, then names that contain it. Typing a name that
 * is not listed still works: the command takes the text as is.
 */
export async function suggestTasteArtists(
    guildId: string,
    userId: string,
    mode: 'add' | 'remove',
    typed: string,
): Promise<{ name: string; value: string }[]> {
    try {
        const names = await candidateNames(guildId, userId, mode)
        const query = normalizeArtistKey(typed)
        const starts: string[] = []
        const contains: string[] = []
        for (const name of names) {
            const key = normalizeArtistKey(name)
            if (!query || key.startsWith(query)) starts.push(name)
            else if (key.includes(query)) contains.push(name)
        }
        return [...starts, ...contains].slice(0, 25).map((name) => ({
            name: name.slice(0, 100),
            value: name.slice(0, 100),
        }))
    } catch (error) {
        errorLog({
            message: 'Failed to suggest taste artists',
            error,
            data: { guildId },
        })
        return []
    }
}
