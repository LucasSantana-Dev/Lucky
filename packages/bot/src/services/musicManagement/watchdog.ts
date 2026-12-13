import { endSession } from './sessionEndReason'
import type { GuildQueue, Player } from 'discord-player'
import type { VoiceChannel } from 'discord.js'
import { ChannelType } from 'discord.js'
import { debugLog, errorLog, infoLog } from '@lucky/shared/utils'
import { parseIntEnv } from '@lucky/shared/utils/env'
import { musicSessionSnapshotService } from '../../services/musicRecommendation/sessionSnapshots'
import { isReplenishSuppressed } from './replenishSuppressionStore'
import { isRefillPending } from '../musicRecommendation/autoplay/refillInFlight'
import { queueLeaveOptionsFor } from './queueLeaveOptions'
import { isBridgeStreamInFlight } from '../../handlers/player/bridgeStreamsInFlight'
import { ownsGuild } from '../handover/guildHandoverState'

export type RecoveryAction =
    'none' | 'rejoin' | 'requeue_current' | 'play_next' | 'failed'

export type WatchdogGuildState = {
    guildId: string
    timeoutMs: number
    lastActivityAt: number | null
    lastRecoveryAt: number | null
    lastRecoveryAction: RecoveryAction
    lastRecoveryDetail: string | null
}

const SNAPSHOT_MAX_AGE_MS = 30 * 60 * 1_000

/**
 * Replays of the same stalled track before the watchdog gives up on it. A
 * track whose every source fails (removed video, all stages exhausted) used
 * to be replayed on every scan, forever: yt-dlp, youtubei and SoundCloud
 * once a minute, enough CPU to throttle the bot and make every other guild's
 * audio stutter (8/12, NININI).
 */
const MAX_REPLAYS_PER_TRACK = 2
// Replays further apart than this are separate stalls of a healthy track,
// not one dead track: a dead one comes back every scan (60 s).
const REPLAY_WINDOW_MS = 5 * 60 * 1_000

function trackKey(track: NonNullable<GuildQueue['currentTrack']>): string {
    const t = track as { id?: string; url?: string; title?: string }
    return t.url || t.id || t.title || ''
}

/**
 * Between two tracks isPlaying() is false while the next stream resolves.
 * A connected queue with a track to play is live, not an orphan: restoring
 * into it and then clearing its snapshot (#3071) would lose the session on
 * the next restart.
 */
function isLiveQueue(queue: GuildQueue): boolean {
    if (queue.node.isPlaying()) return true
    return (
        Boolean(queue.connection) &&
        (Boolean(queue.currentTrack) || queue.tracks.size > 0)
    )
}

type MusicWatchdogOptions = {
    timeoutMs?: number
    recoveryWaitTimeoutMs?: number
    recoveryPollIntervalMs?: number
    scanIntervalMs?: number
}

export class MusicWatchdogService {
    private readonly timeoutMs: number
    private readonly recoveryWaitTimeoutMs: number
    private readonly recoveryPollIntervalMs: number
    private readonly scanIntervalMs: number
    private scanTimer: ReturnType<typeof setInterval> | null = null
    // Set by stopPeriodicScan: a scan still in flight stops arming queues.
    private scanStopped = false
    private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
    private readonly states = new Map<string, WatchdogGuildState>()
    private readonly intentionalStops = new Set<string>()
    // The last track each guild's recovery replayed and how many times.
    private readonly replays = new Map<
        string,
        { key: string; count: number; at: number }
    >()
    private readonly intentionalStopAutoClearTimers = new Map<
        string,
        ReturnType<typeof setTimeout>
    >()
    // Value is the acquisition timestamp, not just membership — an entry
    // older than recoveryLockMaxMs is treated as stale (e.g. a hung
    // queue.node.play()/restoreSnapshot() that never settles) so a single
    // wedged recovery can't permanently block future recovery for a guild.
    private readonly recoveryInProgress = new Map<string, number>()
    private readonly recoveryLockMaxMs = 30_000
    private orphanMonitorInterval: ReturnType<typeof setInterval> | null = null
    // Every restoreSnapshot() call currently in flight for a guild, across
    // every caller (both this service's own orphan recovery and the
    // player's connection-lifecycle restore in lifecycleHandlers.ts register
    // here through registerRecoveryController()). A Set, not a single
    // controller, because a restore that outlives the stale-lock window can
    // overlap with a second one for the same guild — a stop must abort all
    // of them, not just the most recently registered one (see #2335).
    private readonly activeRecoveryControllers = new Map<
        string,
        Set<AbortController>
    >()

    constructor(options: MusicWatchdogOptions = {}) {
        this.timeoutMs =
            options.timeoutMs ?? parseIntEnv('MUSIC_WATCHDOG_TIMEOUT_MS', 25000)
        this.recoveryWaitTimeoutMs =
            options.recoveryWaitTimeoutMs ??
            parseIntEnv('MUSIC_WATCHDOG_RECOVERY_WAIT_MS', 5000)
        this.recoveryPollIntervalMs =
            options.recoveryPollIntervalMs ??
            parseIntEnv('MUSIC_WATCHDOG_RECOVERY_POLL_MS', 100)
        this.scanIntervalMs =
            options.scanIntervalMs ??
            parseIntEnv('MUSIC_WATCHDOG_SCAN_INTERVAL_MS', 60000)
    }

    private ensureState(guildId: string): WatchdogGuildState {
        const existing = this.states.get(guildId)
        if (existing) return existing
        const created: WatchdogGuildState = {
            guildId,
            timeoutMs: this.timeoutMs,
            lastActivityAt: null,
            lastRecoveryAt: null,
            lastRecoveryAction: 'none',
            lastRecoveryDetail: null,
        }
        this.states.set(guildId, created)
        return created
    }

    private isRecoveryInProgress(guildId: string): boolean {
        const startedAt = this.recoveryInProgress.get(guildId)
        if (startedAt === undefined) return false
        if (Date.now() - startedAt > this.recoveryLockMaxMs) {
            this.recoveryInProgress.delete(guildId)
            return false
        }
        return true
    }

    private async waitForConnectionReady(
        connection: GuildQueue['connection'],
    ): Promise<boolean> {
        if (!connection) return false
        if (this.isConnectionReady(connection)) return true

        const deadline = Date.now() + this.recoveryWaitTimeoutMs
        while (Date.now() < deadline) {
            await new Promise((resolve) =>
                setTimeout(resolve, this.recoveryPollIntervalMs),
            )

            if (this.isConnectionReady(connection)) {
                return true
            }
        }

        return this.isConnectionReady(connection)
    }

    private isConnectionReady(connection: GuildQueue['connection']): boolean {
        return connection?.state?.status === 'ready'
    }

    touch(guildId: string, now = Date.now()): void {
        const state = this.ensureState(guildId)
        state.lastActivityAt = now
    }

    /**
     * Registers an AbortController for a restoreSnapshot() call about to
     * start for a guild, so markIntentionalStop() can abort it no matter
     * which caller started the restore — this service's own orphan recovery
     * or the player's connection-lifecycle restore in lifecycleHandlers.ts.
     * The caller must invoke the returned `release()` once its restore
     * settles (success, failure, or abort), or the controller leaks for the
     * lifetime of the guild's entry.
     */
    registerRecoveryController(guildId: string): {
        controller: AbortController
        release: () => void
    } {
        const controller = new AbortController()
        let controllers = this.activeRecoveryControllers.get(guildId)
        if (!controllers) {
            controllers = new Set()
            this.activeRecoveryControllers.set(guildId, controllers)
        }
        controllers.add(controller)

        const release = (): void => {
            const current = this.activeRecoveryControllers.get(guildId)
            if (!current) return
            current.delete(controller)
            if (current.size === 0) {
                this.activeRecoveryControllers.delete(guildId)
            }
        }

        return { controller, release }
    }

    markIntentionalStop(guildId: string): void {
        this.intentionalStops.add(guildId)
        this.clear(guildId)
        this.replays.delete(guildId)
        // Abort every restoreSnapshot() call in flight for this guild, across
        // every registered caller, so a stop landing mid-restore is observed
        // inside each one's own async work.
        const controllers = this.activeRecoveryControllers.get(guildId)
        if (controllers) {
            for (const controller of controllers) {
                controller.abort()
            }
        }
        // Cancel any orphaned timer from a previous call so only the latest
        // timer for this guild can delete the flag.
        const oldTimer = this.intentionalStopAutoClearTimers.get(guildId)
        if (oldTimer) {
            clearTimeout(oldTimer)
        }
        // Window must outlive the watchdog timeout so the flag is still set
        // when any already-scheduled checkAndRecover fires.
        const autoClearTimer = setTimeout(
            () => this.intentionalStops.delete(guildId),
            this.timeoutMs + 10_000,
        )
        this.intentionalStopAutoClearTimers.set(guildId, autoClearTimer)
    }

    isIntentionalStop(guildId: string): boolean {
        return this.intentionalStops.has(guildId)
    }

    /**
     * Clears a stale intentional-stop flag once a new session actually
     * arms and starts playing, so it can't mask snapshot saves for that
     * new, unrelated session (see #2246).
     */
    clearIntentionalStop(guildId: string): void {
        this.intentionalStops.delete(guildId)
        // Cancel the auto-clear timeout to prevent it from deleting a
        // newer flag set after this clear operation completes.
        const timer = this.intentionalStopAutoClearTimers.get(guildId)
        if (timer) {
            clearTimeout(timer)
            this.intentionalStopAutoClearTimers.delete(guildId)
        }
    }

    clear(guildId: string): void {
        const timer = this.timers.get(guildId)
        if (timer) {
            clearTimeout(timer)
            this.timers.delete(guildId)
        }
    }

    arm(queue: GuildQueue): void {
        const guildId = queue.guild.id
        this.clear(guildId)
        this.touch(guildId)

        const timer = setTimeout(() => {
            // A fired timer no longer watches the guild: the periodic scan
            // must be able to arm it again.
            if (this.timers.get(guildId) === timer) this.timers.delete(guildId)
            void this.checkAndRecover(queue)
        }, this.timeoutMs)
        this.timers.set(guildId, timer)
    }

    // Info when it acted or failed, so recoveries can be counted in the logs.
    private logRecoveryResult(
        guildId: string,
        action: RecoveryAction,
        detail: string,
    ): void {
        const log = action === 'none' ? debugLog : infoLog
        log({
            message: 'Music watchdog recovery result',
            data: { guildId, action, detail },
        })
    }

    async checkAndRecover(queue: GuildQueue): Promise<RecoveryAction> {
        const guildId = queue.guild.id
        const state = this.ensureState(guildId)

        if (this.intentionalStops.has(guildId)) {
            state.lastRecoveryAction = 'none'
            state.lastRecoveryDetail = 'intentional_stop'
            return 'none'
        }

        // The other bot plays it (per-guild deploy handover).
        if (!ownsGuild(guildId)) {
            state.lastRecoveryAction = 'none'
            state.lastRecoveryDetail = 'handed_over'
            return 'none'
        }

        if (queue.node.isPlaying() || queue.node.isPaused()) {
            // Playing again: earlier replays were transient stalls.
            this.replays.delete(guildId)
            state.lastRecoveryAction = 'none'
            state.lastRecoveryDetail = 'queue_playing'
            return 'none'
        }

        if (this.isRecoveryInProgress(guildId)) {
            state.lastRecoveryAction = 'none'
            state.lastRecoveryDetail = 'recovery_already_in_progress'
            return 'none'
        }
        const lockToken = Date.now()
        this.recoveryInProgress.set(guildId, lockToken)

        let action: RecoveryAction = 'none'
        let detail = 'nothing_to_recover'
        let didRejoin = false
        let rearm = false
        try {
            if (queue.connection?.state?.status !== 'ready') {
                queue.connection?.rejoin?.()
                didRejoin = true
                const firstRejoinReady = await this.waitForConnectionReady(
                    queue.connection,
                )
                if (!firstRejoinReady) {
                    queue.connection?.rejoin?.()
                    const secondRejoinReady = await this.waitForConnectionReady(
                        queue.connection,
                    )
                    if (!secondRejoinReady) {
                        action = 'failed'
                        detail = 'connection_not_ready_after_rejoin_retry'
                        state.lastRecoveryAction = action
                        state.lastRecoveryDetail = detail
                        state.lastRecoveryAt = Date.now()
                        this.logRecoveryResult(guildId, action, detail)
                        return action
                    }
                }

                if (!this.isConnectionReady(queue.connection)) {
                    action = 'failed'
                    detail = 'connection_not_ready_after_rejoin'
                    state.lastRecoveryAction = action
                    state.lastRecoveryDetail = detail
                    state.lastRecoveryAt = Date.now()
                    this.logRecoveryResult(guildId, action, detail)
                    return action
                }
            }

            if (this.intentionalStops.has(guildId)) {
                action = 'none'
                detail = 'intentional_stop'
            } else if (isBridgeStreamInFlight(queue.currentTrack)) {
                // Not stalled: the current track's stream is still resolving
                // (seconds through the bridge after a skip). Replaying it
                // started a second, parallel resolve of the same track
                // (#3064). Check again later instead.
                detail = 'stream_resolving'
                rearm = true
            } else if (
                queue.currentTrack &&
                this.replayLimitReached(guildId, queue.currentTrack)
            ) {
                // The same track stalled again after its replays: its stream
                // cannot be resolved. Move on instead of retrying it forever.
                this.replays.delete(guildId)
                if (queue.tracks.size > 0) {
                    await queue.node.play()
                    action = 'play_next'
                    detail = 'gave_up_on_current_track'
                } else {
                    endSession(queue, guildId, 'recovery_failed')
                    action = 'failed'
                    detail = 'current_track_keeps_failing'
                }
            } else if (queue.currentTrack) {
                // play() with no argument dispatches the NEXT queued track, so
                // replay the stalled track explicitly without re-enqueueing it.
                // A stream failure does not throw here: discord-player emits
                // GuildQueueEvent.Error instead.
                await queue.node.play(queue.currentTrack, { queue: false })
                action = 'requeue_current'
                detail = didRejoin
                    ? 'rejoined_and_requeued_current'
                    : 'requeue_current'
            } else if (queue.tracks.size > 0) {
                await queue.node.play()
                action = 'play_next'
                detail = 'started_next_track'
            }
        } catch (error) {
            action = 'failed'
            detail =
                error instanceof Error
                    ? `recovery_failed:${error.message}`
                    : `recovery_failed:${String(error)}`
            errorLog({
                message: 'Music watchdog recovery failed',
                error,
                data: { guildId },
            })
        } finally {
            // Only release if this call still owns the lock — a stale-lock
            // expiry may have already let a newer recovery acquire it.
            if (this.recoveryInProgress.get(guildId) === lockToken) {
                this.recoveryInProgress.delete(guildId)
            }
        }

        state.lastRecoveryAction = action
        state.lastRecoveryDetail = detail
        state.lastRecoveryAt = Date.now()

        this.logRecoveryResult(guildId, action, detail)

        if (rearm) this.arm(queue)

        return action
    }

    /**
     * Counts this replay of the guild's current track and says whether it
     * has already been replayed MAX_REPLAYS_PER_TRACK times.
     */
    private replayLimitReached(
        guildId: string,
        track: NonNullable<GuildQueue['currentTrack']>,
    ): boolean {
        const key = trackKey(track)
        // No way to tell two tracks apart: never give up on an unknown one.
        if (!key) return false
        const now = Date.now()
        const previous = this.replays.get(guildId)
        if (
            previous &&
            previous.key === key &&
            now - previous.at <= REPLAY_WINDOW_MS
        ) {
            if (previous.count >= MAX_REPLAYS_PER_TRACK) return true
            previous.count += 1
            previous.at = now
            return false
        }
        this.replays.set(guildId, { key, count: 1, at: now })
        return false
    }

    startOrphanSessionMonitor(player: Player, intervalMs = 60_000): void {
        if (this.orphanMonitorInterval) return

        // Skip a tick while the previous scan is still running, so a slow
        // snapshot store cannot stack scans every interval (#2986).
        let inFlight = false
        this.orphanMonitorInterval = setInterval(() => {
            if (inFlight) return
            inFlight = true
            void this.scanOrphanSessions(player).finally(() => {
                inFlight = false
            })
        }, intervalMs)

        debugLog({ message: 'Music watchdog orphan session monitor started' })
    }

    stopOrphanSessionMonitor(): void {
        if (this.orphanMonitorInterval) {
            clearInterval(this.orphanMonitorInterval)
            this.orphanMonitorInterval = null
        }
    }

    async scanOrphanSessions(player: Player): Promise<void> {
        const guildIds = await musicSessionSnapshotService.listGuildIds()

        for (const guildId of guildIds) {
            try {
                await this.recoverOrphanSession(player, guildId)
            } catch (error) {
                errorLog({
                    message: 'Watchdog orphan recovery error',
                    error,
                    data: { guildId },
                })
            }
        }
    }

    private async recoverOrphanSession(
        player: Player,
        guildId: string,
    ): Promise<void> {
        // Per-guild deploy handover: a guild the other bot plays is not an
        // orphan. A standby rejoins only the guilds handed to it; the old
        // bot autosaves snapshots of the ones it still plays.
        if (!ownsGuild(guildId)) return
        const existingQueue = player.nodes.get(guildId)
        if (existingQueue && isLiveQueue(existingQueue)) return
        // Between autoplay tracks the queue is empty while the refill
        // searches: a live session, not an orphan. Restoring into it found
        // nothing and cleared the snapshot (NININI, 8/12).
        if (existingQueue && isRefillPending(guildId)) return
        if (this.intentionalStops.has(guildId)) return
        if (isReplenishSuppressed(guildId)) return
        if (this.isRecoveryInProgress(guildId)) return

        const lockToken = Date.now()
        this.recoveryInProgress.set(guildId, lockToken)
        try {
            const snapshot =
                await musicSessionSnapshotService.getSnapshot(guildId)
            if (!snapshot) return

            const ageMs = Date.now() - snapshot.savedAt
            if (ageMs > SNAPSHOT_MAX_AGE_MS) return

            const guild = player.client.guilds.cache.get(guildId)
            if (!guild) return

            const voiceChannelId = snapshot.voiceChannelId
            if (!voiceChannelId) return

            const channel = guild.channels.cache.get(voiceChannelId)
            if (!channel || channel.type !== ChannelType.GuildVoice) return

            const voiceChannel = channel as VoiceChannel
            const membersInChannel = voiceChannel.members.filter(
                (m) => !m.user.bot,
            )
            if (membersInChannel.size === 0) return

            infoLog({
                message: 'Watchdog detected orphan session, attempting rejoin',
                data: { guildId, voiceChannelId, snapshotAgeMs: ageMs },
            })

            const queue =
                existingQueue ??
                player.nodes.create(guild, await queueLeaveOptionsFor(guildId))
            // A queue created here is ours to clean up. Returning without
            // deleting it leaves an unconnected node registered for the guild,
            // which the next scan then reads as a live session.
            const discardCreatedQueue = (): void => {
                if (existingQueue) return
                endSession(queue, guildId, 'recovery_failed')
            }

            if (!existingQueue) {
                queue.setRepeatMode(3)
                // Re-check intentional stop immediately before connect
                if (this.intentionalStops.has(guildId)) {
                    discardCreatedQueue()
                    return
                }
                await queue.connect(voiceChannel)
            }

            // Re-check intentional stop immediately before restore
            if (this.intentionalStops.has(guildId)) {
                discardCreatedQueue()
                return
            }

            // restoreSnapshot() does its own async work (searching + enqueuing
            // each track). A stop landing during that work would slip past both
            // re-checks above, so give it an abort signal it already knows how
            // to honor and let markIntentionalStop() trip it mid-flight.
            const {
                controller: restoreController,
                release: releaseRestoreController,
            } = this.registerRecoveryController(guildId)
            let restoreResult: Awaited<
                ReturnType<typeof musicSessionSnapshotService.restoreSnapshot>
            >
            try {
                restoreResult =
                    await musicSessionSnapshotService.restoreSnapshot(
                        queue,
                        undefined,
                        {
                            // A live queue's current track is the one that
                            // just stalled or ended, so it is not replayed. A
                            // queue created here has no current track: the
                            // snapshot's is where the session was cut (a
                            // restart, a dropped connection) and is the
                            // session's anchor, as in the startup restore.
                            // Skipping it here left nothing to restore and
                            // the snapshot was then deleted.
                            skipCurrentTrack: Boolean(existingQueue),
                            // A live queue's autoplay picks come from this
                            // process, and with the current track skipped
                            // they may be all that is left to resume. A queue
                            // created here restores a persisted snapshot, as
                            // after a restart, so its picks are dropped (and
                            // connect() above already started the lifecycle
                            // restore, which drops them too).
                            keepAutoplay: Boolean(existingQueue),
                            signal: restoreController.signal,
                        },
                    )
            } finally {
                releaseRestoreController()
            }

            if (!restoreResult || restoreResult.restoredCount <= 0) {
                // A stop that landed during restoreSnapshot()'s own async work
                // aborts it back to an empty result, same as a genuinely empty
                // snapshot. Tell the two apart: on a stop, tear the queue back
                // down instead of treating this as a failed recovery. Checking
                // the controller's own aborted state rather than
                // intentionalStops directly: the flag auto-clears a fixed
                // window after markIntentionalStop() regardless of how long
                // this restore takes, so a slow restore finishing after that
                // window would otherwise read as a genuinely empty snapshot.
                // An aborted signal never un-aborts, so it stays reliable.
                if (restoreController.signal.aborted) {
                    discardCreatedQueue()
                    return
                }

                // restoreSnapshot() returns 0 without reading the snapshot when
                // the queue already has tracks: the connection handler's own
                // restore, started by connect() above, filled it first. That
                // is a recovered session, not an empty snapshot.
                if (isLiveQueue(queue)) {
                    const state = this.ensureState(guildId)
                    state.lastRecoveryAction = 'rejoin'
                    state.lastRecoveryAt = Date.now()
                    infoLog({
                        message: 'Watchdog orphan session recovered',
                        data: { guildId },
                    })
                    return
                }

                await musicSessionSnapshotService.deleteSnapshot(guildId)
                // Nothing to play: a queue this scan connected would otherwise
                // sit silent in the channel, and nothing ends it (leaveOnEnd
                // needs a track to have ended). Re-checked after the await:
                // a /play during the delete may have filled it meanwhile.
                if (!isLiveQueue(queue)) discardCreatedQueue()

                const state = this.ensureState(guildId)
                state.lastRecoveryAction = 'failed'
                state.lastRecoveryAt = Date.now()
                state.lastRecoveryDetail = 'snapshot_restore_empty'

                infoLog({
                    message:
                        'Watchdog orphan session restore produced no tracks; snapshot cleared',
                    data: { guildId, voiceChannelId },
                })
                return
            }

            const state = this.ensureState(guildId)
            state.lastRecoveryAction = 'rejoin'
            state.lastRecoveryAt = Date.now()

            infoLog({
                message: 'Watchdog orphan session recovered',
                data: { guildId },
            })
        } finally {
            if (this.recoveryInProgress.get(guildId) === lockToken) {
                this.recoveryInProgress.delete(guildId)
            }
        }
    }

    getGuildState(guildId: string): WatchdogGuildState {
        return { ...this.ensureState(guildId) }
    }

    getAllStates(): WatchdogGuildState[] {
        return Array.from(this.states.values()).map((state) => ({ ...state }))
    }

    async scanOrphanedSessions(
        getQueue: (guildId: string) => GuildQueue | null,
    ): Promise<string[]> {
        const recovered: string[] = []
        try {
            const guildIds = await musicSessionSnapshotService.listGuildIds()
            for (const guildId of guildIds) {
                if (this.scanStopped) break
                const queue = getQueue(guildId)
                if (!queue || queue.deleted) continue
                if (!ownsGuild(guildId)) continue
                if (queue.node.isPlaying() || queue.node.isPaused()) continue
                if (this.timers.has(guildId)) continue
                if (this.intentionalStops.has(guildId)) continue
                // A queue that ran dry is waiting for discord-player's leave,
                // not stalled: nothing to bring back.
                if (!queue.currentTrack && queue.tracks.size === 0) continue

                debugLog({
                    message: 'Watchdog scan: arming orphaned session',
                    data: { guildId },
                })
                this.arm(queue)
                recovered.push(guildId)
            }
        } catch (error) {
            errorLog({
                message: 'Watchdog periodic scan failed',
                error,
            })
        }
        return recovered
    }

    startPeriodicScan(getQueue: (guildId: string) => GuildQueue | null): void {
        if (this.scanTimer) return
        this.scanStopped = false

        infoLog({
            message: `Music watchdog periodic scan started (interval: ${this.scanIntervalMs}ms)`,
        })

        let inFlight = false
        this.scanTimer = setInterval(() => {
            if (inFlight) return
            inFlight = true
            void this.scanOrphanedSessions(getQueue).finally(() => {
                inFlight = false
            })
        }, this.scanIntervalMs)
    }

    stopPeriodicScan(): void {
        this.scanStopped = true
        if (this.scanTimer) {
            clearInterval(this.scanTimer)
            this.scanTimer = null
        }
    }
}

export const musicWatchdogService = new MusicWatchdogService()
