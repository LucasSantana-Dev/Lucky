import { getWeeklyRecap } from '@lucky/shared/services'
import { getPrismaClient, type Prisma } from '@lucky/shared/utils'
import { recapIdentity } from './recapIdentity'
import { recapWindow } from './recapWindow'

const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_MS = 7 * DAY_MS
/** `DatabaseService.cleanupOldData` deletes track history older than this. */
const HISTORY_DAYS = 30
/** Top tracks and artists kept per week: a year adds up better from 50. */
export const ARCHIVE_TOP_N = 50

/**
 * The recap boundaries at or before `latest` whose whole week is still in
 * track history, newest first. A week that started before the sweep cutoff
 * may already be missing plays, so it is left out rather than stored short.
 */
export function archivableBoundaries(latest: Date, now: Date): Date[] {
    const cutoff = now.getTime() - HISTORY_DAYS * DAY_MS
    const boundaries: Date[] = []
    for (let end = latest.getTime(); end - WEEK_MS >= cutoff; end -= WEEK_MS) {
        boundaries.push(new Date(end))
    }
    return boundaries
}

/**
 * Stores one `recap_weeks` row per guild that played in each archivable week
 * and has none yet, so a yearly retrospective outlives the 30-day history.
 * Every guild with plays is stored, opted in to the recap or not. The first
 * run back-fills the weeks still in the history. Returns the rows written.
 */
export async function archiveRecapWeeks(
    latest: Date,
    now: Date,
): Promise<number> {
    const prisma = getPrismaClient()
    let written = 0
    for (const boundary of archivableBoundaries(latest, now)) {
        const { from, to } = recapWindow(boundary)
        const [active, stored] = await Promise.all([
            prisma.trackHistory.groupBy({
                by: ['guildId'],
                where: { playedAt: { gte: from, lt: to } },
            }),
            prisma.recapWeek.findMany({
                where: { weekEnd: boundary },
                select: { guildId: true },
            }),
        ])
        const done = new Set(stored.map((row) => row.guildId))
        for (const { guildId } of active) {
            if (done.has(guildId)) continue
            const recap = await getWeeklyRecap(
                guildId,
                from,
                to,
                recapIdentity,
                ARCHIVE_TOP_N,
            )
            // skipDuplicates: another process may store the same week first.
            const result = await prisma.recapWeek.createMany({
                data: [
                    {
                        guildId,
                        weekEnd: boundary,
                        plays: recap.plays,
                        payload: recap as unknown as Prisma.InputJsonValue,
                    },
                ],
                skipDuplicates: true,
            })
            written += result.count
        }
    }
    return written
}
