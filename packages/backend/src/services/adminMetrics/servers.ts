import type {
    AdminServerRow,
    AdminServersResponse,
    AdminPeriod,
    AdminScope,
} from '@lucky/shared/constants'
import { debugLog } from '@lucky/shared/utils'
import { guildService } from '../GuildService'
import { type Db, iso, num } from './db'
import { type DirectoryGuild, loadDirectory } from './directory'
import { resolveWindow, windowHeader } from './periods'
import { type PlayStats, autoplayShare, skipRate } from './playQueries'
import { inScope, resolveScope } from './scope'

export type BotGuildInfo = {
    iconUrl: string | null
    memberCount: number | null
}

const BOT_GUILDS_TIMEOUT_MS = 5_000

/** The bot list is a nicety: a Discord failure must not fail the page. */
export async function loadBotGuilds(): Promise<Map<string, BotGuildInfo>> {
    try {
        const guilds = await Promise.race([
            guildService.getAllBotGuilds(),
            new Promise<never>((_, reject) =>
                setTimeout(
                    () => reject(new Error('bot guild list timed out')),
                    BOT_GUILDS_TIMEOUT_MS,
                ).unref(),
            ),
        ])
        return new Map(
            guilds.map((g) => [
                g.id,
                { iconUrl: g.iconUrl, memberCount: g.memberCount },
            ]),
        )
    } catch (error) {
        debugLog({
            message: 'Admin servers: bot guild list unavailable',
            error,
        })
        return new Map()
    }
}

export function iconFromHash(
    guildId: string,
    hash: string | null,
): string | null {
    return hash
        ? `https://cdn.discordapp.com/icons/${guildId}/${hash}.png`
        : null
}

export type CommandCounts = { commands: number; errors: number }

export const EMPTY_PLAYS: PlayStats = {
    plays: 0,
    requestedPlays: 0,
    requesters: 0,
    skipped: 0,
    autoplay: 0,
    playingServers: 0,
}

export function toServerRow(args: {
    guild: DirectoryGuild
    plays: PlayStats
    commands: CommandCounts
    joinSource: string | null
    bot: BotGuildInfo | undefined
    internal: boolean
}): AdminServerRow {
    const { guild, plays, commands, joinSource, bot, internal } = args
    return {
        guildId: guild.guildId,
        name: guild.name,
        iconUrl: bot?.iconUrl ?? iconFromHash(guild.guildId, guild.icon),
        internal,
        inGuild: guild.leftAt === null,
        memberCount: bot?.memberCount ?? null,
        joinedAt: iso(guild.joinedAt),
        leftAt: iso(guild.leftAt),
        joinSource,
        health: guild.health,
        lastPlayAt: iso(guild.lastPlayAt),
        plays: plays.plays,
        requestedPlays: plays.requestedPlays,
        requesters: plays.requesters,
        skipRate: skipRate(plays),
        autoplayShare: autoplayShare(plays),
        commands: commands.commands,
        commandErrors: commands.errors,
    }
}

type PlayGroupRow = {
    g: string
    plays: bigint
    requested: bigint
    requesters: bigint
    skipped: bigint
    autoplay: bigint
}

async function loadPlaysByGuild(
    db: Db,
    from: Date,
    to: Date,
): Promise<Map<string, PlayStats>> {
    const rows = await db.$queryRaw<PlayGroupRow[]>`
        SELECT "guildId" AS g,
               count(*) AS plays,
               count(*) FILTER (WHERE NOT "isAutoplay") AS requested,
               count(DISTINCT "playedBy") FILTER (WHERE NOT "isAutoplay") AS requesters,
               count(*) FILTER (WHERE skipped) AS skipped,
               count(*) FILTER (WHERE "isAutoplay") AS autoplay
        FROM track_history
        WHERE "playedAt" >= ${from.toISOString()}::timestamp
          AND "playedAt" < ${to.toISOString()}::timestamp
        GROUP BY "guildId"`
    return new Map(
        rows.map((r) => [
            r.g,
            {
                plays: num(r.plays),
                requestedPlays: num(r.requested),
                requesters: num(r.requesters),
                skipped: num(r.skipped),
                autoplay: num(r.autoplay),
                playingServers: 1,
            },
        ]),
    )
}

async function loadCommandsByGuild(
    db: Db,
    from: Date,
    to: Date,
): Promise<Map<string, CommandCounts>> {
    const rows = await db.$queryRaw<
        Array<{ g: string; n: bigint; errors: bigint }>
    >`
        SELECT "guildId" AS g,
               count(*) AS n,
               count(*) FILTER (WHERE outcome = 'error') AS errors
        FROM command_events
        WHERE "occurredAt" >= ${from.toISOString()}::timestamp
          AND "occurredAt" < ${to.toISOString()}::timestamp
          AND "guildId" IS NOT NULL
        GROUP BY "guildId"`
    return new Map(
        rows.map((r) => [r.g, { commands: num(r.n), errors: num(r.errors) }]),
    )
}

export async function loadJoinSources(
    db: Db,
    ids?: string[],
): Promise<Map<string, string>> {
    const rows = await db.guildJoinSource.findMany({
        where: ids ? { guildDiscordId: { in: ids } } : undefined,
        select: { guildDiscordId: true, source: true },
    })
    return new Map(rows.map((r) => [r.guildDiscordId, r.source]))
}

export async function buildServers(
    db: Db,
    period: AdminPeriod,
    scope: AdminScope,
    now: Date,
): Promise<AdminServersResponse> {
    const window = resolveWindow(period, now)
    const [ctx, directory, plays, commands, sources, bot] = await Promise.all([
        resolveScope(db, scope),
        loadDirectory(db, now),
        loadPlaysByGuild(db, window.from, window.to),
        loadCommandsByGuild(db, window.from, window.to),
        loadJoinSources(db),
        loadBotGuilds(),
    ])
    const servers = directory
        .filter((guild) => inScope(ctx, guild.guildId))
        .map((guild) =>
            toServerRow({
                guild,
                plays: plays.get(guild.guildId) ?? EMPTY_PLAYS,
                commands: commands.get(guild.guildId) ?? {
                    commands: 0,
                    errors: 0,
                },
                joinSource: sources.get(guild.guildId) ?? null,
                bot: bot.get(guild.guildId),
                internal: ctx.excludedSet.has(guild.guildId),
            }),
        )
        .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name))
    return { ...windowHeader(period, scope, window, now), servers }
}
