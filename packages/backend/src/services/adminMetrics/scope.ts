import { type AdminScope, SUPPORT_GUILD_ID } from '@lucky/shared/constants'
import type { Db } from './db'

// Same rule as packages/bot/src/services/musicManagement/internalGuilds.ts.
const DEFAULT_INTERNAL_GUILD_IDS = ['1091067952599674980', '436677047159619594']

// Listing and operator test guilds, as in scripts/music-first-gates.sql.
// Top.gg Verification Center, Discord Bots, Anotacoes.
const LISTING_AND_TEST_GUILD_IDS = [
    '333949691962195969',
    '110373943822540800',
    '1208122433819906069',
]

export function getInternalGuildIds(
    env: NodeJS.ProcessEnv = process.env,
): string[] {
    const raw = env.INTERNAL_GUILD_IDS
    if (raw === undefined || raw.trim() === '') {
        return [...DEFAULT_INTERNAL_GUILD_IDS]
    }
    const ids = raw
        .split(',')
        .map((id) => id.trim())
        .filter((id) => /^\d{17,20}$/.test(id))
    // A value with no valid id must not turn the owner's guilds into users.
    return ids.length > 0 ? ids : [...DEFAULT_INTERNAL_GUILD_IDS]
}

/** Ids dropped from the external scope, before the name-based exclusion. */
export function getStaticExcludedGuildIds(
    env: NodeJS.ProcessEnv = process.env,
): string[] {
    return [
        ...new Set([
            ...getInternalGuildIds(env),
            SUPPORT_GUILD_ID,
            ...LISTING_AND_TEST_GUILD_IDS,
        ]),
    ]
}

/**
 * Guilds the gates SQL treats as not-users: the static ids plus any guild
 * whose name contains "test" (current name, or the name recorded on a
 * membership event, which survives a guild row removal).
 */
export async function loadExcludedGuildIds(
    db: Db,
    env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
    const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT "discordId" AS id FROM guilds WHERE name ILIKE '%test%'
        UNION
        SELECT "guildDiscordId" AS id FROM guild_membership_events
        WHERE "guildName" ILIKE '%test%'`
    return [
        ...new Set([
            ...getStaticExcludedGuildIds(env),
            ...rows.map((r) => r.id),
        ]),
    ]
}

/**
 * What every query needs to apply the scope. `all` keeps everything
 * (including rows without a guild); otherwise `excluded` rows and rows with
 * a null guild are dropped. `only` narrows to given guilds (server detail).
 */
export type GuildFilter = {
    all: boolean
    excluded: string[]
    only: string[] | null
}

export type ScopeContext = {
    scope: AdminScope
    excluded: string[]
    excludedSet: Set<string>
    filter: GuildFilter
}

export async function resolveScope(
    db: Db,
    scope: AdminScope,
): Promise<ScopeContext> {
    // Always loaded: rows carry `internal` even when the scope is `all`.
    const excluded = await loadExcludedGuildIds(db)
    return {
        scope,
        excluded,
        excludedSet: new Set(excluded),
        filter: { all: scope === 'all', excluded, only: null },
    }
}

export function onlyGuild(guildId: string): GuildFilter {
    return { all: true, excluded: [], only: [guildId] }
}

export function inScope(ctx: ScopeContext, guildId: string): boolean {
    return ctx.scope === 'all' || !ctx.excludedSet.has(guildId)
}

/** The same rule as the SQL clauses, for rows filtered in JS. */
export function matchesFilter(
    filter: GuildFilter,
    guildId: string | null,
): boolean {
    if (filter.only && (guildId === null || !filter.only.includes(guildId))) {
        return false
    }
    if (filter.all) return true
    return guildId !== null && !filter.excluded.includes(guildId)
}
