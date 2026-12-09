import { getPrismaClient, warnLog } from '@lucky/shared/utils'
import { RECAP_HOUR_UTC } from './recapWindow'

const HOUR_MS = 60 * 60 * 1000
/** How far back the listening hour looks: the same four weeks as the mix fallback. */
export const LISTENING_HOUR_LOOKBACK_MS = 28 * 24 * HOUR_MS

/**
 * The UTC hour in which the guild played the most songs in `[from, to)`, or
 * null when it played none. Ties go to the earlier hour.
 *
 * The recap used to post at Sunday 18:00 UTC everywhere, when many guilds
 * are asleep or at work: on 2026-11-29 new guilds listened at 00 to 03 UTC
 * and 07 to 12 UTC, and the one that came back played about an hour after
 * its recap landed. Posting in the guild's own listening hour puts the recap
 * in front of the people who are about to open the voice channel.
 */
export async function listeningHourUtc(
    guildId: string,
    from: Date,
    to: Date,
): Promise<number | null> {
    // playedAt is a timestamp without time zone holding UTC (Prisma), so the
    // extracted hour is the UTC hour.
    const rows = await getPrismaClient().$queryRaw<
        Array<{ hour: number; plays: bigint }>
    >`
        SELECT EXTRACT(HOUR FROM "playedAt")::int AS hour, COUNT(*) AS plays
        FROM "track_history"
        WHERE "guildId" = ${guildId}
          AND "playedAt" >= ${from}
          AND "playedAt" < ${to}
        GROUP BY hour
        ORDER BY plays DESC, hour ASC
        LIMIT 1
    `
    const hour = rows[0]?.hour
    return typeof hour === 'number' && hour >= 0 && hour < 24 ? hour : null
}

/**
 * When the recap for the week closing at `boundary` goes out: the first time
 * the guild's listening hour comes around at or after the boundary, so at
 * most 23 hours late. No listening hour posts at the boundary, as before.
 */
export function recapSendAt(boundary: Date, hour: number | null): Date {
    if (hour === null) return boundary
    const offset = (hour - RECAP_HOUR_UTC + 24) % 24
    return new Date(boundary.getTime() + offset * HOUR_MS)
}

/**
 * The send time for the week closing at `boundary`, from the four weeks
 * before `until`. A failed read posts at the boundary: a late recap is fine,
 * a lost one is not.
 */
export async function scheduledRecapSend(
    guildId: string,
    boundary: Date,
    until: Date = boundary,
): Promise<Date> {
    try {
        const hour = await listeningHourUtc(
            guildId,
            new Date(until.getTime() - LISTENING_HOUR_LOOKBACK_MS),
            until,
        )
        return recapSendAt(boundary, hour)
    } catch (error) {
        warnLog({
            message: 'recap: listening hour unavailable, posting at boundary',
            data: { guildId, error: String(error) },
        })
        return boundary
    }
}
