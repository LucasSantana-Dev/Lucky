import { getPrismaClient, infoLog, warnLog } from '@lucky/shared/utils'
import { getStoredClient } from '../../bot/clientStore'
import { getInternalGuildIds } from './internalGuilds'
import { planSwap, type SessionFacts, type SwapPlan } from './swapPlan'

/**
 * Reads the live sessions into SessionFacts and logs the swap plan
 * (deploy priority, 2026-12-06). First step: the plan is only logged and
 * exposed, nothing waits on it yet, so a few real deploy windows can be
 * checked against it before the deploy acts on it.
 */

const DAY_MS = 24 * 60 * 60_000
/** Enough rows to count the first few days; the tiers only need 0 to 3. */
const STAGE_ROWS = 400
const STAGE_TTL_MS = 10 * 60_000

type Stage = Pick<SessionFacts, 'priorPlayDays' | 'lastPriorPlayAt'>
const stageCache = new Map<string, { at: number; stage: Stage }>()

type FactsQueue = {
    guild: { id: string }
    currentTrack?: {
        durationMS?: number
        metadata?: unknown
    } | null
    node: { playbackTime?: number }
    channel?: {
        members?: {
            filter(fn: (m: { user: { bot: boolean } }) => boolean): {
                size: number
            }
        }
    } | null
}

export function startOfUtcDay(now: number): number {
    return Math.floor(now / DAY_MS) * DAY_MS
}

/** Distinct UTC days before today with a requested track, and the last one. */
export function stageFromPlays(playedAt: Date[], now: number): Stage {
    const today = startOfUtcDay(now)
    const days = new Set<number>()
    let last: number | null = null
    for (const at of playedAt) {
        const ms = at.getTime()
        if (ms >= today) continue
        days.add(startOfUtcDay(ms))
        if (last === null || ms > last) last = ms
    }
    return { priorPlayDays: days.size, lastPriorPlayAt: last }
}

async function readStage(guildId: string, now: number): Promise<Stage> {
    const cached = stageCache.get(guildId)
    if (cached && now - cached.at < STAGE_TTL_MS) return cached.stage
    const rows = await getPrismaClient().trackHistory.findMany({
        where: {
            guildId,
            isAutoplay: false,
            playedAt: { lt: new Date(startOfUtcDay(now)) },
        },
        select: { playedAt: true },
        orderBy: { playedAt: 'desc' },
        take: STAGE_ROWS,
    })
    const stage = stageFromPlays(
        rows.map((row) => row.playedAt),
        now,
    )
    stageCache.set(guildId, { at: now, stage })
    return stage
}

function isAutoplayTrack(metadata: unknown): boolean {
    return (
        typeof metadata === 'object' &&
        metadata !== null &&
        (metadata as { isAutoplay?: unknown }).isAutoplay === true
    )
}

export async function factsForQueue(
    queue: FactsQueue,
    internal: Set<string>,
    now: number,
): Promise<SessionFacts | null> {
    const track = queue.currentTrack
    if (!track) return null
    const guildId = queue.guild.id
    const humans =
        queue.channel?.members?.filter((member) => !member.user.bot).size ?? 0
    const duration = track.durationMS ?? 0
    const position = queue.node.playbackTime
    const remainingMs =
        duration > 0 && typeof position === 'number'
            ? Math.max(0, duration - position)
            : null
    const isInternal = internal.has(guildId)
    // The owner's servers and empty calls are cuttable whatever their
    // history: skip the query.
    const stage: Stage =
        isInternal || humans < 1
            ? { priorPlayDays: Number.MAX_SAFE_INTEGER, lastPriorPlayAt: null }
            : await readStage(guildId, now)
    return {
        guildId,
        internal: isInternal,
        humans,
        requestedByHuman: !isAutoplayTrack(track.metadata),
        remainingMs,
        ...stage,
    }
}

/** The plan for the sessions playing right now, or null if unreadable. */
export async function currentSwapPlan(
    now = Date.now(),
    waitingSinceMs = 0,
): Promise<SwapPlan | null> {
    try {
        const queues = getStoredClient()?.player?.nodes?.cache?.values() ?? []
        const internal = getInternalGuildIds()
        const facts: SessionFacts[] = []
        for (const queue of queues) {
            const sessionFacts = await factsForQueue(
                queue as unknown as FactsQueue,
                internal,
                now,
            )
            if (sessionFacts) facts.push(sessionFacts)
        }
        return planSwap(facts, now, waitingSinceMs)
    } catch (error) {
        warnLog({ message: 'Swap plan: could not read the sessions', error })
        return null
    }
}

/** Logs the plan, for comparing it with what each listener heard. */
export async function logSwapPlan(
    trigger: string,
    waitingSinceMs = 0,
): Promise<SwapPlan | null> {
    const plan = await currentSwapPlan(Date.now(), waitingSinceMs)
    if (!plan) return null
    infoLog({
        message: 'Swap plan',
        data: {
            trigger,
            ready: plan.ready,
            reason: plan.reason,
            blocking: plan.tiers.blocking,
            protected: plan.tiers.protected,
            cuttable: plan.tiers.cuttable.length,
            waitingFor: plan.waitingFor,
            waitingSinceMs,
        },
    })
    return plan
}

const PLAN_LOG_INTERVAL_MS = 30_000
let planLogTimer: ReturnType<typeof setInterval> | null = null

/**
 * Logs the plan now and every 30 s while a restart is pending, so the logs
 * show which sessions were at a boundary when the swap came.
 */
export function startSwapPlanLog(now = Date.now()): void {
    stopSwapPlanLog()
    void logSwapPlan('restart_requested')
    planLogTimer = setInterval(() => {
        void logSwapPlan('restart_pending', Date.now() - now)
    }, PLAN_LOG_INTERVAL_MS)
    planLogTimer.unref?.()
}

export function stopSwapPlanLog(): void {
    if (planLogTimer) clearInterval(planLogTimer)
    planLogTimer = null
}

/** Test seam. */
export function resetSwapPlanCacheForTests(): void {
    stageCache.clear()
}
