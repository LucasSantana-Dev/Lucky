import {
    DJ_MIN_REQUESTS,
    awardDjsOfWeek,
    getAchievements,
} from '@lucky/shared/services'
import { warnLog } from '@lucky/shared/utils'
import { archivableBoundaries } from '../recap/recapArchive'
import { recapWindow } from '../recap/recapWindow'

/**
 * Weekly pass behind the profile achievements, run by the recap scheduler
 * after the archive: stores the #1 DJ of every server for each week still in
 * the history (back-filling the first time), then checks the badges of
 * everyone who requested a song in the latest week. Badges earn themselves:
 * nobody has to open anything for them to be kept before the 30-day sweep.
 * A member whose check fails is skipped; a failed DJ week throws so the
 * caller retries on the next tick.
 */
export async function sweepAchievements(
    latest: Date,
    now: Date,
): Promise<{ awarded: number; checked: number; failed: number }> {
    let awarded = 0
    let requesters: string[] = []
    for (const [i, boundary] of archivableBoundaries(latest, now).entries()) {
        const { from, to } = recapWindow(boundary)
        const week = await awardDjsOfWeek(from, to, DJ_MIN_REQUESTS) // NOSONAR: one week at a time keeps the DB load flat
        awarded += week.awarded
        if (i === 0) requesters = week.requesters
    }
    let failed = 0
    for (const userId of requesters) {
        try {
            await getAchievements(userId, now) // NOSONAR: one member at a time, weekly
        } catch (error) {
            failed += 1
            warnLog({
                message: 'achievements: sweep failed for a member',
                data: {
                    error:
                        error instanceof Error ? error.message : String(error),
                },
            })
        }
    }
    return { awarded, checked: requesters.length, failed }
}
