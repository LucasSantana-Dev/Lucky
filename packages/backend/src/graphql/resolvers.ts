import { levelService, trackHistoryService } from '@lucky/shared/services'
import type { AuthorizedGuild } from '../services/GuildAccessService'
import { memberKey, type GraphqlContext } from './context'

const clamp = (value: number, max: number) =>
    Math.min(Math.max(Math.trunc(value), 1), max)

type HistoryRow = Awaited<
    ReturnType<typeof trackHistoryService.getTrackHistory>
>[number]

export const resolvers = {
    Query: {
        guilds: (_: unknown, __: unknown, ctx: GraphqlContext) =>
            ctx.authorizedGuilds(),

        // Same rule as GET /api/guilds/:id: overview access, then the guild.
        guild: async (
            _: unknown,
            args: { id: string },
            ctx: GraphqlContext,
        ) => {
            await ctx.requireGuildView(args.id, 'overview')
            const guilds = await ctx.authorizedGuilds()
            return guilds.find((guild) => guild.id === args.id) ?? null
        },
    },

    Guild: {
        owner: (guild: AuthorizedGuild) => Boolean(guild.owner),

        // Each field re-checks its own module, so a user who may see the
        // server but not its music cannot read the music through `guild`.
        stats: async (
            guild: AuthorizedGuild,
            _: unknown,
            ctx: GraphqlContext,
        ) => {
            await ctx.requireGuildView(guild.id, 'music')
            return trackHistoryService.generateStats(guild.id)
        },

        trackHistory: async (
            guild: AuthorizedGuild,
            args: { limit: number; offset: number },
            ctx: GraphqlContext,
        ) => {
            await ctx.requireGuildView(guild.id, 'music')
            const limit = clamp(args.limit, 100)
            const offset = Math.max(Math.trunc(args.offset), 0)
            const [entries, total] = await Promise.all([
                trackHistoryService.getTrackHistory(guild.id, limit, offset),
                trackHistoryService.getTrackHistoryCount(guild.id),
            ])
            return { total, entries }
        },

        leaderboard: async (
            guild: AuthorizedGuild,
            args: { limit: number },
            ctx: GraphqlContext,
        ) => {
            await ctx.requireGuildView(guild.id, 'settings')
            const rows = await levelService.getLeaderboard(
                guild.id,
                clamp(args.limit, 50),
            )
            return rows.map((row, index) => ({ ...row, rank: index + 1 }))
        },
    },

    TrackHistory: {
        playedAt: (row: HistoryRow) => new Date(row.timestamp).toISOString(),
        playedByName: (row: HistoryRow, _: unknown, ctx: GraphqlContext) =>
            row.playedBy
                ? ctx.memberName.load(memberKey(row.guildId, row.playedBy))
                : null,
        isAutoplay: (row: HistoryRow) => Boolean(row.isAutoplay),
        skipped: (row: HistoryRow) => Boolean(row.skipped),
    },
}
