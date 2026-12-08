import { getPrismaClient, infoLog, warnLog } from '@lucky/shared/utils'
import { getStoredClient } from '../../bot/clientStore'
import { getInternalGuildIds } from './internalGuilds'
import {
    isOwnerAdminGuild,
    refreshOwnerAdminGuilds,
    type OwnerAdminGuild,
} from './ownerAdminGuilds'
import {
    PROTECTED_MAX_PRIOR_DAYS,
    planSwap,
    type SessionFacts,
    type SwapPlan,
} from './swapPlan'

/**
 * Reads the live sessions into SessionFacts and logs the swap plan
 * (deploy priority, 2026-12-06). First step: the plan is only logged and
 * exposed, nothing waits on it yet, so a few real deploy windows can be
 * checked against it before the deploy acts on it.
 */

const DAY_MS = 24 * 60 * 60_000
const STAGE_TTL_MS = 10 * 60_000
/** Reads at most this many parallel histories per plan. */
const FACTS_CONCURRENCY = 4

type Stage = Pick<SessionFacts, 'priorPlayDays' | 'lastPriorPlayAt'>
const stageCache = new Map<string, { at: number; day: number; stage: Stage }>()

type FactsQueue = {
    guild: OwnerAdminGuild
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

function pruneStageCache(now: number): void {
    for (const [guildId, entry] of stageCache) {
        if (now - entry.at >= STAGE_TTL_MS) stageCache.delete(guildId)
    }
}

/**
 * Earlier UTC days with a requested track, counted up to one past the
 * protected range, and the last such play. Walks back one day at a time
 * (at most PROTECTED_MAX_PRIOR_DAYS + 1 indexed reads), so a busy day never
 * hides an older one behind a row cap.
 */
async function readStage(guildId: string, now: number): Promise<Stage> {
    const today = startOfUtcDay(now)
    const cached = stageCache.get(guildId)
    if (cached && cached.day === today && now - cached.at < STAGE_TTL_MS) {
        return cached.stage
    }
    let before = today
    let priorPlayDays = 0
    let lastPriorPlayAt: number | null = null
    while (priorPlayDays <= PROTECTED_MAX_PRIOR_DAYS) {
        const row = await getPrismaClient().trackHistory.findFirst({
            where: {
                guildId,
                isAutoplay: false,
                playedAt: { lt: new Date(before) },
            },
            select: { playedAt: true },
            orderBy: { playedAt: 'desc' },
        })
        if (!row) break
        const at = row.playedAt.getTime()
        if (lastPriorPlayAt === null) lastPriorPlayAt = at
        priorPlayDays += 1
        before = startOfUtcDay(at)
    }
    const stage = { priorPlayDays, lastPriorPlayAt }
    pruneStageCache(now)
    stageCache.set(guildId, { at: now, day: today, stage })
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
    // The owner's servers (internal, or where the owner is admin) and empty
    // calls are cuttable whatever their history: skip the query.
    const isInternal = internal.has(guildId) || isOwnerAdminGuild(queue.guild)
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
        const cache = getStoredClient()?.player?.nodes?.cache
        // No client or player yet: unreadable, not "nobody playing".
        if (!cache) return null
        const queues = Array.from(cache.values()) as unknown as FactsQueue[]
        const internal = getInternalGuildIds()
        await refreshOwnerAdminGuilds(queues.map((queue) => queue.guild))
        const facts: SessionFacts[] = []
        for (let i = 0; i < queues.length; i += FACTS_CONCURRENCY) {
            const batch = await Promise.all(
                queues
                    .slice(i, i + FACTS_CONCURRENCY)
                    .map((queue) => factsForQueue(queue, internal, now)),
            )
            for (const sessionFacts of batch) {
                if (sessionFacts) facts.push(sessionFacts)
            }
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
