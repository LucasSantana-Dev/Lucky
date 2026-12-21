import type { ActivationEventKind } from '../constants/invite'
import { getPrismaClient } from '../utils/database/prismaClient'
import { warnLog } from '../utils/general/log'

const SNOWFLAKE = /^\d{17,20}$/
const MAX_REASON_LENGTH = 64

/**
 * Record one activation funnel step (`activation_events`). Fire-and-forget by
 * contract: it never throws, so a failed insert cannot break onboarding,
 * playback or a button reply. Returns true only when a row was written; a
 * guild id that is not a snowflake writes nothing.
 */
export async function recordActivationEvent(
    guildId: unknown,
    kind: ActivationEventKind,
    reason?: string,
): Promise<boolean> {
    if (typeof guildId !== 'string' || !SNOWFLAKE.test(guildId)) return false
    try {
        await getPrismaClient().activationEvent.create({
            data: {
                guildDiscordId: guildId,
                kind,
                reason: reason ? reason.slice(0, MAX_REASON_LENGTH) : null,
            },
        })
        return true
    } catch (error) {
        try {
            warnLog({
                message: 'activation event insert failed',
                error,
                data: { guildId, kind },
            })
        } catch (logError) {
            try {
                console.error('activation event log failed', logError)
            } catch {
                // logging must never break the caller
            }
        }
        return false
    }
}

export type SessionEndWrite =
    'inserted' | 'corrected' | 'duplicate' | 'write_error'

/** The unique index arbitrates writers. A correction never emits another end. */
export async function persistSessionEnd(
    guildDiscordId: string,
    reason: string,
    sessionEndKey: string,
): Promise<SessionEndWrite> {
    if (!SNOWFLAKE.test(guildDiscordId)) return 'write_error'
    try {
        const events = getPrismaClient().activationEvent
        const kind = 'session_ended'
        const { count } = await events.createMany({
            data: {
                guildDiscordId,
                kind,
                reason: reason.slice(0, MAX_REASON_LENGTH),
                sessionEndKey,
            },
            skipDuplicates: true,
        })
        if (count === 1) return 'inserted'
        if (reason === 'stop' || reason === 'stop_web') {
            const corrected = await events.updateMany({
                where: {
                    guildDiscordId,
                    kind,
                    sessionEndKey,
                    OR: [
                        { reason: 'restart' },
                        { reason: { startsWith: 'restart:' } },
                    ],
                },
                data: { reason },
            })
            if (corrected.count === 1) return 'corrected'
        }
        return 'duplicate'
    } catch {
        // The caller reports the outcome without logging Prisma arguments.
        return 'write_error'
    }
}
