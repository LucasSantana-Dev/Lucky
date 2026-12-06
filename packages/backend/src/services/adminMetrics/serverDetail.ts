import type {
    AdminPeriod,
    AdminScope,
    AdminServerDetail,
    AdminTimelineEvent,
} from '@lucky/shared/constants'
import { AppError } from '../../errors/AppError'
import { type Db, num } from './db'
import { loadCommandRows } from './commands'
import { loadDirectory } from './directory'
import {
    bucketStarts,
    bucketUnit,
    fillSeries,
    mergeSeriesValues,
    resolveWindow,
    windowHeader,
} from './periods'
import {
    loadActiveSeries,
    loadCommandSeries,
    loadCommandStats,
    loadPlaySeries,
    loadPlayStats,
} from './playQueries'
import { inScope, onlyGuild, resolveScope } from './scope'
import {
    iconFromHash,
    loadBotGuilds,
    loadJoinSources,
    toServerRow,
} from './servers'

const TIMELINE_MAX = 50

type SettingValue = string | number | boolean | null

/** A flat, secret-free subset of guild_settings. Channel and role ids become flags. */
export function pickSettings(
    settings: Record<string, unknown> | null,
): Record<string, SettingValue> {
    // No row means the bot runs the guild on schema defaults.
    if (!settings) {
        return {
            language: 'en',
            defaultVolume: 50,
            maxQueueSize: 100,
            autoPlayEnabled: true,
            autoplayMode: 'similar',
            repeatMode: 0,
            shuffleEnabled: false,
            stayConnected: false,
            transitionFade: true,
            allowPlaylists: true,
            allowSpotify: true,
            commandCooldown: 3,
            idleTimeoutMinutes: 0,
            voteSkipThreshold: 50,
            djRoleSet: false,
            recapEnabled: false,
        }
    }
    const value = (key: string): SettingValue => {
        const v = settings[key]
        return v === undefined ||
            typeof v === 'string' ||
            typeof v === 'number' ||
            typeof v === 'boolean' ||
            v === null
            ? ((v as SettingValue) ?? null)
            : null
    }
    return {
        language: value('language'),
        defaultVolume: value('defaultVolume'),
        maxQueueSize: value('maxQueueSize'),
        autoPlayEnabled: value('autoPlayEnabled'),
        autoplayMode: value('autoplayMode'),
        repeatMode: value('repeatMode'),
        shuffleEnabled: value('shuffleEnabled'),
        stayConnected: value('stayConnected'),
        transitionFade: value('transitionFade'),
        allowPlaylists: value('allowPlaylists'),
        allowSpotify: value('allowSpotify'),
        commandCooldown: value('commandCooldown'),
        idleTimeoutMinutes: value('idleTimeoutMinutes'),
        voteSkipThreshold: value('voteSkipThreshold'),
        djRoleSet: settings.djRoleId != null,
        recapEnabled: settings.recapChannelId != null,
    }
}

export function mergeTimeline(
    events: AdminTimelineEvent[],
    max = TIMELINE_MAX,
): AdminTimelineEvent[] {
    return [...events].sort((a, b) => b.at.localeCompare(a.at)).slice(0, max)
}

export async function buildServerDetail(
    db: Db,
    guildId: string,
    period: AdminPeriod,
    scope: AdminScope,
    now: Date,
): Promise<AdminServerDetail> {
    const guildRow = await db.guild.findUnique({
        where: { discordId: guildId },
        select: { discordId: true },
    })
    if (!guildRow) throw AppError.notFound('Guild not found')

    const w = resolveWindow(period, now)
    const unit = bucketUnit(period)
    const f = onlyGuild(guildId)
    // external hides the excluded guilds here too, not just in the lists.
    const scopeCtx = resolveScope(db, scope)
    if (!inScope(await scopeCtx, guildId)) {
        throw AppError.notFound('Guild not found')
    }

    const [
        ctx,
        directory,
        plays,
        cmdStats,
        playSeries,
        cmdSeries,
        activeSeries,
        commands,
        tracks,
        requesters,
        membership,
        activation,
        reports,
        settings,
        sources,
        bot,
    ] = await Promise.all([
        scopeCtx,
        loadDirectory(db, now, guildId),
        loadPlayStats(db, w.from, w.to, f),
        loadCommandStats(db, w.from, w.to, f),
        loadPlaySeries(db, w.from, w.to, unit, f),
        loadCommandSeries(db, w.from, w.to, unit, f),
        loadActiveSeries(db, w.from, w.to, unit, f),
        loadCommandRows(db, w.from, w.to, f),
        db.$queryRaw<Array<{ title: string; author: string; n: bigint }>>`
            SELECT title, author, count(*) AS n FROM track_history
            WHERE "guildId" = ${guildId}
              AND "playedAt" >= ${w.from.toISOString()}::timestamp
              AND "playedAt" < ${w.to.toISOString()}::timestamp
            GROUP BY title, author ORDER BY n DESC, title LIMIT 10`,
        db.$queryRaw<Array<{ user_id: string; n: bigint }>>`
            SELECT "playedBy" AS user_id, count(*) AS n FROM track_history
            WHERE "guildId" = ${guildId} AND "playedBy" IS NOT NULL
              AND "playedAt" >= ${w.from.toISOString()}::timestamp
              AND "playedAt" < ${w.to.toISOString()}::timestamp
            GROUP BY "playedBy" ORDER BY n DESC, "playedBy" LIMIT 10`,
        db.guildMembershipEvent.findMany({
            where: { guildDiscordId: guildId },
            orderBy: { occurredAt: 'desc' },
            take: TIMELINE_MAX,
        }),
        db.activationEvent.findMany({
            where: { guildDiscordId: guildId },
            orderBy: { occurredAt: 'desc' },
            take: TIMELINE_MAX,
        }),
        // No image bytes: select only what the timeline shows.
        db.supportReport.findMany({
            where: { guildId },
            orderBy: { createdAt: 'desc' },
            take: TIMELINE_MAX,
            select: { createdAt: true, status: true, errorCategory: true },
        }),
        db.guildSettings.findUnique({ where: { guildId } }),
        loadJoinSources(db, [guildId]),
        loadBotGuilds(),
    ])

    const guild = directory[0]
    const series = fillSeries(
        bucketStarts(w.from, w.to, unit),
        mergeSeriesValues(playSeries, cmdSeries, activeSeries),
    )
    const server = toServerRow({
        guild,
        plays,
        commands: { commands: cmdStats.commands, errors: cmdStats.errors },
        joinSource: sources.get(guildId) ?? null,
        bot: bot.get(guildId) ?? {
            iconUrl: iconFromHash(guildId, guild.icon),
            memberCount: null,
        },
        internal: ctx.excludedSet.has(guildId),
    })

    const timeline = mergeTimeline([
        ...membership.map((e) => ({
            at: e.occurredAt.toISOString(),
            kind: e.kind === 'JOIN' ? 'join' : 'leave',
            detail: null,
        })),
        ...activation.map((e) => ({
            at: e.occurredAt.toISOString(),
            kind: e.kind,
            detail: e.reason ?? null,
        })),
        ...reports.map((r) => ({
            at: r.createdAt.toISOString(),
            kind: 'support_report',
            detail:
                [r.status, r.errorCategory].filter(Boolean).join(': ') || null,
        })),
    ])

    return {
        ...windowHeader(period, scope, w, now),
        server,
        series,
        topTracks: tracks.map((t) => ({
            title: t.title,
            author: t.author,
            plays: num(t.n),
        })),
        topRequesters: requesters.map((r) => ({
            userId: r.user_id,
            plays: num(r.n),
        })),
        commands,
        timeline,
        settings: pickSettings(settings as Record<string, unknown> | null),
    }
}
