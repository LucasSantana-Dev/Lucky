import { getPrismaClient } from '../utils/database/prismaClient.js'

/**
 * One inbox for /admin/support: error reports from the web form
 * (support_reports), /feedback and the "Report this" button (user_feedback),
 * and posts in the support server's help channel (support_help_messages).
 *
 * Names, never raw ids: feedback carries its server's name (feedback is
 * anonymous by design, #2477), help posts carry the author's display name.
 */
export type SupportInboxSource = 'report' | 'feedback' | 'help'

export type SupportInboxItem = {
    id: string
    source: SupportInboxSource
    createdAt: Date
    /** report: new/triaged/promoted/dismissed; feedback: new/fixed; help: new */
    status: string
    text: string
    /** Forum post title (help) or feedback category (bug/idea/other). */
    title: string | null
    authorName: string | null
    guildName: string | null
    /** Command the feedback came from, or the report's error category. */
    detail: string | null
    correlationId: string | null
    hasImage: boolean
    attachmentCount: number
    /** Discord link to the help post. */
    link: string | null
}

export interface SupportInboxFilter {
    source?: SupportInboxSource
    status?: string
    take?: number
}

const REPORT_STATUSES = new Set(['new', 'triaged', 'promoted', 'dismissed'])

function clampTake(take: number | undefined): number {
    const requested = Number.isFinite(take) ? Math.floor(take as number) : 50
    return Math.min(Math.max(requested, 1), 200)
}

function feedbackStatus(status: string): string {
    return status === 'open' ? 'new' : 'fixed'
}

function feedbackWhere(status: string | undefined) {
    if (!status) return {}
    if (status === 'new') return { status: 'open' as const }
    if (status === 'fixed') {
        return { status: { in: ['fixed' as const, 'notified' as const] } }
    }
    return null
}

function commandOf(context: unknown): string | null {
    if (!context || typeof context !== 'object') return null
    const command = (context as Record<string, unknown>).command
    return typeof command === 'string' ? `/${command}` : null
}

export class SupportInboxService {
    async list(filter: SupportInboxFilter = {}): Promise<SupportInboxItem[]> {
        const prisma = getPrismaClient()
        const take = clampTake(filter.take)
        const wants = (source: SupportInboxSource) =>
            !filter.source || filter.source === source

        const reportStatusOk =
            !filter.status || REPORT_STATUSES.has(filter.status)
        const feedbackFilter = feedbackWhere(filter.status)
        const helpStatusOk = !filter.status || filter.status === 'new'

        const [reports, feedback, help] = await Promise.all([
            wants('report') && reportStatusOk
                ? prisma.supportReport.findMany({
                      where: filter.status ? { status: filter.status } : {},
                      take,
                      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                      omit: { image: true },
                  })
                : [],
            wants('feedback') && feedbackFilter
                ? prisma.userFeedback.findMany({
                      where: feedbackFilter,
                      take,
                      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                  })
                : [],
            wants('help') && helpStatusOk
                ? prisma.supportHelpMessage.findMany({
                      take,
                      orderBy: [{ postedAt: 'desc' }, { id: 'desc' }],
                  })
                : [],
        ])

        const guildIds = [
            ...new Set(
                [
                    ...reports.map((r) => r.guildId),
                    ...feedback.map((f) => f.guildId),
                ].filter((id): id is string => Boolean(id)),
            ),
        ]
        const guilds = guildIds.length
            ? await prisma.guild.findMany({
                  where: { discordId: { in: guildIds } },
                  select: { discordId: true, name: true },
              })
            : []
        const guildName = new Map(guilds.map((g) => [g.discordId, g.name]))
        const nameOf = (id: string | null) =>
            id ? (guildName.get(id) ?? null) : null

        const items: SupportInboxItem[] = [
            ...reports.map((r): SupportInboxItem => ({
                id: r.id,
                source: 'report',
                createdAt: r.createdAt,
                status: r.status,
                text: r.context,
                title: null,
                authorName: null,
                guildName: nameOf(r.guildId),
                detail: r.errorCategory,
                correlationId: r.correlationId,
                hasImage: Boolean(r.imageMimeType),
                attachmentCount: 0,
                link: null,
            })),
            ...feedback.map((f): SupportInboxItem => ({
                id: f.id,
                source: 'feedback',
                createdAt: f.createdAt,
                status: feedbackStatus(f.status),
                text: f.text,
                title: f.category,
                authorName: null,
                guildName: nameOf(f.guildId),
                detail: commandOf(f.context),
                correlationId: null,
                hasImage: false,
                attachmentCount: 0,
                link: null,
            })),
            ...help.map((h): SupportInboxItem => ({
                id: h.id,
                source: 'help',
                createdAt: h.postedAt,
                status: 'new',
                text: h.content,
                title: h.threadName,
                authorName: h.authorName,
                guildName: null,
                detail: null,
                correlationId: null,
                hasImage: false,
                attachmentCount: h.attachmentCount,
                link: `https://discord.com/channels/${h.guildId}/${h.channelId}/${h.messageId}`,
            })),
        ]

        return items
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .slice(0, take)
    }
}
