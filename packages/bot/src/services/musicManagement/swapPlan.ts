/**
 * Who gets the least noticeable version swap (deploy priority, 2026-12-06).
 *
 * Luk's rule, from the debate in
 * /mnt/project-files/reports/2026-12-06-prioridade-troca-deploy.md: a server
 * still forming its opinion of the bot must not hear the swap; one that
 * already trusts it tolerates a short cut. Three tiers, checked in order:
 *
 * - blocking: an external server in its first session with someone in the
 *   call, whether the track was asked for or picked by autoplay (Luk,
 *   2026-12-06: blocking holds with any person in the call). The deploy
 *   waits for that session to end (up to BLOCKING_MAX_WAIT_MS; a hotfix
 *   overrides it).
 * - protected: an external server in its 2nd or 3rd session, or back after
 *   RETURN_AFTER_MS without one, with someone in the call and a track a
 *   person asked for. The deploy waits until its track is about to end
 *   (PROTECTED_BOUNDARY_MS left), up to PROTECTED_MAX_WAIT_MS.
 * - cuttable: everything else (the owner's servers, autoplay, an empty
 *   24/7 call, regular servers). Swapped right away.
 *
 * A "session" here is a UTC day with at least one track a person asked for,
 * read from track_history: activation_events only records session ends
 * since #3574, too recent to count on. track_history keeps 30 days, so a
 * server back after a longer gap reads as a first session and is blocking:
 * stricter than protected, which is the safe side of the rule.
 *
 * Pure on purpose: facts in, a plan out, so every case is a table test.
 */

export const BLOCKING_MAX_WAIT_MS = 45 * 60_000
export const PROTECTED_MAX_WAIT_MS = 30 * 60_000
export const PROTECTED_BOUNDARY_MS = 60_000
export const RETURN_AFTER_MS = 30 * 24 * 60 * 60_000
/** Sessions 2 and 3 are protected: 1 or 2 earlier days with a request. */
export const PROTECTED_MAX_PRIOR_DAYS = 2

export type SwapTier = 'blocking' | 'protected' | 'cuttable'

export type SessionFacts = {
    guildId: string
    /** One of the owner's servers (Job, Palácio do Loló). */
    internal: boolean
    /** People (not bots) in the voice channel. */
    humans: number
    /** The current track was asked for by a person, not picked by autoplay. */
    requestedByHuman: boolean
    /** Earlier UTC days with a requested track, today excluded. */
    priorPlayDays: number
    /** The last requested track before today, or null if none. */
    lastPriorPlayAt: number | null
    /** Time left on the current track, or null when unknown (a live stream). */
    remainingMs: number | null
}

export type SwapPlan = {
    /** True when the swap can happen now. */
    ready: boolean
    reason:
        | 'no_priority_sessions'
        | 'protected_at_boundary'
        | 'blocking_session'
        | 'protected_mid_track'
        | 'blocking_wait_over'
        | 'protected_wait_over'
    tiers: Record<SwapTier, string[]>
    /** Protected sessions more than PROTECTED_BOUNDARY_MS from a track end. */
    protectedMidTrack: string[]
    /** Sessions the plan is waiting for. */
    waitingFor: string[]
}

export function classifySession(facts: SessionFacts, now: number): SwapTier {
    if (facts.internal || facts.humans < 1) return 'cuttable'
    if (facts.priorPlayDays === 0) return 'blocking'
    if (!facts.requestedByHuman) return 'cuttable'
    const returning =
        facts.lastPriorPlayAt !== null &&
        now - facts.lastPriorPlayAt >= RETURN_AFTER_MS
    if (facts.priorPlayDays <= PROTECTED_MAX_PRIOR_DAYS || returning) {
        return 'protected'
    }
    return 'cuttable'
}

/**
 * The plan for swapping now. `waitingSinceMs` is how long the deploy has
 * already waited: past each tier's cap that tier stops holding the swap.
 */
export function planSwap(
    sessions: SessionFacts[],
    now: number,
    waitingSinceMs = 0,
): SwapPlan {
    const tiers: Record<SwapTier, string[]> = {
        blocking: [],
        protected: [],
        cuttable: [],
    }
    for (const facts of sessions) {
        tiers[classifySession(facts, now)].push(facts.guildId)
    }

    const midTrack = sessions
        .filter((facts) => tiers.protected.includes(facts.guildId))
        .filter(
            (facts) =>
                facts.remainingMs === null ||
                facts.remainingMs > PROTECTED_BOUNDARY_MS,
        )
        .map((facts) => facts.guildId)

    if (tiers.blocking.length > 0) {
        if (waitingSinceMs < BLOCKING_MAX_WAIT_MS) {
            return {
                ready: false,
                reason: 'blocking_session',
                tiers,
                protectedMidTrack: midTrack,
                waitingFor: tiers.blocking,
            }
        }
    }

    if (midTrack.length > 0 && waitingSinceMs < PROTECTED_MAX_WAIT_MS) {
        return {
            ready: false,
            reason: 'protected_mid_track',
            tiers,
            protectedMidTrack: midTrack,
            waitingFor: midTrack,
        }
    }

    let reason: SwapPlan['reason'] = 'no_priority_sessions'
    if (tiers.blocking.length > 0) reason = 'blocking_wait_over'
    else if (midTrack.length > 0) reason = 'protected_wait_over'
    else if (tiers.protected.length > 0) reason = 'protected_at_boundary'
    return {
        ready: true,
        reason,
        tiers,
        protectedMidTrack: midTrack,
        waitingFor: [],
    }
}
