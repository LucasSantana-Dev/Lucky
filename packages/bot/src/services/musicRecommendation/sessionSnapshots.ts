import { discardQueuedReplacements } from '../../handlers/player/replacementHealth'
import {
    pendingRequest,
    restoreRequest,
    type PendingRequest,
} from '../musicManagement/playRequestEvidence'
import { invalidatePrewarm } from '../../handlers/player/prewarmIdentity'
import type { GuildQueue, Track } from 'discord-player'
import { isHeldForRestart } from '../musicManagement/restartDrain'
import { isPausedOnEmpty } from '../musicManagement/pausedOnEmpty'
import {
    isGuildHandedOut,
    isGuildPausedForHandover,
} from '../handover/guildHandoverState'
import { restartNoticeLocation } from '../musicManagement/restartNotice'
import { QueryType, QueueRepeatMode } from 'discord-player'
import type { User } from 'discord.js'
import { randomUUID } from 'crypto'
import {
    getPrismaClient,
    getDbNull,
    debugLog,
    errorLog,
    infoLog,
    warnLog,
} from '@lucky/shared/utils'
import type { Prisma } from '@lucky/shared/utils'
import { getSongInfoMessage } from '../../handlers/player/nowPlayingDisplay'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import { trackSource } from '../../utils/music/trackFields'
import { isHostedYoutubeEnabled } from '../../config/featureFlags'
import { isHost } from '../../utils/general/urlHost'
import { textSearchBlockOptions } from '../../functions/music/commands/play/handlers/resolveProvider'
import { planCurrentTrack, type CurrentTrackPlan } from './currentTrackPlan'
import {
    carrySessionTally,
    currentBootId,
    exportSessionTally,
    parseSessionTally,
    type SessionTally,
} from '../musicManagement/sessionTally'
import {
    getSessionFocus,
    parseSessionFocus,
    setSessionFocus,
    type SessionFocus,
} from './autoplay/sessionFocus'

/**
 * Extracts the structured Prisma error fields (`code` + `meta`) for logging.
 * Prisma's `KnownRequestError.message` is truncated ("Invalid `…create()`
 * invocation:") and hides the offending field; the code (e.g. P2003) + meta
 * carry the real cause. Returns undefined for non-Prisma errors.
 */
function prismaErrorMeta(error: unknown): Record<string, unknown> | undefined {
    if (error && typeof error === 'object' && 'code' in error) {
        const e = error as { code?: unknown; meta?: unknown }
        return { prismaCode: e.code, prismaMeta: e.meta }
    }
    return undefined
}

export type SnapshotTrack = {
    playRequest?: PendingRequest
    title: string
    author: string
    url: string
    duration: string
    source: string
    recommendationReason?: string
    isAutoplay?: boolean
    requestedById?: string
    // Current track only (#3151): where playback was when the snapshot was
    // saved, the track length in ms, and whether the queue was paused.
    positionMs?: number
    durationMs?: number
    paused?: boolean
    // Current track only: where the now-playing panel lived, so a restart
    // brings the panel back to the same chat and takes over the old message
    // instead of leaving it frozen on the song from before the restart.
    panelChannelId?: string
    panelMessageId?: string
    // Current track only: the "new version rolling out" note the old bot
    // posted, so the new bot can turn it into a "back" note (restartNotice.ts).
    restartNoticeChannelId?: string
    restartNoticeMessageId?: string
    // Current track only: the session's usage numbers (duration, tracks,
    // skips), so the next bot goes on counting the same session instead of
    // starting a new one at every deploy (sessionTally.ts).
    sessionTally?: SessionTally
    // Current track only: what /play dj, artist or genre asked the session to
    // stick to, so a deploy does not turn "only Queen" back into a mix.
    sessionFocus?: SessionFocus
}

export type QueueSessionSnapshot = {
    sessionSnapshotId: string
    guildId: string
    savedAt: number
    currentTrack: SnapshotTrack | null
    upcomingTracks: SnapshotTrack[]
    voiceChannelId?: string
}

export type SnapshotRestoreResult = {
    restoredCount: number
    sessionSnapshotId: string | null
    /**
     * Tracks skipped because they're youtube.com/youtu.be entries and
     * HOSTED_YOUTUBE_ENABLED is false (no YouTube extractor registered, so a
     * search for them is a guaranteed miss). See #2486.
     */
    skippedYoutubeCount: number
}

const MAX_SNAPSHOT_TRACKS = 25

/** Maximum age in ms for a snapshot to be automatically restored (30 minutes). */
const DEFAULT_MAX_SNAPSHOT_AGE_MS = 30 * 60 * 1_000

/**
 * A session tally is carried over only from a snapshot this recent: a deploy
 * restores within seconds, the 30 s autosave plus a quick restart within a
 * couple of minutes.
 */
const CARRY_MAX_SNAPSHOT_AGE_MS = 3 * 60 * 1_000

/** How often playing queues are re-saved, so a crash loses little progress. */
export const SNAPSHOT_AUTOSAVE_INTERVAL_MS = 30_000

type SearchOptions = {
    requestedBy?: User
    searchEngine: QueryType
}

/** Row shape this service reads from the `music_session_snapshots` table. */
interface SnapshotRow {
    sessionSnapshotId: string
    guildId: string
    savedAt: Date
    currentTrack: unknown
    upcomingTracks: unknown
    voiceChannelId: string | null
}

function toDurationString(duration: unknown): string {
    if (typeof duration === 'string') return duration
    if (typeof duration === 'number') return String(duration)
    return '0:00'
}

export function toSnapshotTrack(track: Track): SnapshotTrack {
    const metadata = (track.metadata ?? {}) as {
        recommendationReason?: string
        isAutoplay?: boolean
        requestedById?: string
    }

    return {
        title: track.title,
        author: track.author,
        url: track.url,
        duration: toDurationString(track.duration),
        source: trackSource(track) ?? 'unknown',
        recommendationReason: metadata.recommendationReason,
        isAutoplay: metadata.isAutoplay,
        requestedById: metadata.requestedById,
    }
}

/** Where the now-playing panel is, for {@link SnapshotTrack.panelChannelId}. */
function panelLocation(
    queue: GuildQueue,
): Pick<SnapshotTrack, 'panelChannelId' | 'panelMessageId'> {
    const panel = getSongInfoMessage(queue.guild.id)
    if (panel) {
        return {
            panelChannelId: panel.channelId,
            panelMessageId: panel.messageId,
        }
    }
    const channelId = (queue.metadata as { channel?: { id?: string } } | null)
        ?.channel?.id
    return channelId ? { panelChannelId: channelId } : {}
}

/** Position, length and paused state of the playing track, when the node knows them. */
function playbackState(
    queue: GuildQueue,
    track: Track,
): Pick<SnapshotTrack, 'positionMs' | 'durationMs' | 'paused'> {
    const state: Pick<SnapshotTrack, 'positionMs' | 'durationMs' | 'paused'> =
        {}
    const position = queue.node?.playbackTime
    if (typeof position === 'number' && Number.isFinite(position)) {
        state.positionMs = Math.max(0, Math.round(position))
    }
    if (typeof track.durationMS === 'number' && track.durationMS > 0) {
        state.durationMs = track.durationMS
    }
    if (typeof queue.node?.isPaused === 'function') {
        // A session paused only to wait for a restart between songs, to be
        // handed to the standby at a track start, or by discord-player
        // because its channel emptied, must come back playing, not paused:
        // none is a user's pause.
        state.paused =
            queue.node.isPaused() &&
            !isHeldForRestart(queue.guild?.id ?? '') &&
            !isGuildPausedForHandover(queue.guild?.id) &&
            !isPausedOnEmpty(queue)
    }
    return state
}

/**
 * A restore looks a track up again by its URL, and the YouTube extractor can
 * answer that lookup with an empty title and author when YouTube refuses the
 * info request. The snapshot still has both, so fill them back in: an empty
 * title broke /nowplaying (Discord rejects an empty embed title) and left a
 * blank line in /queue.
 */
export function backfillTrackText(
    track: Pick<Track, 'title' | 'author'>,
    entry: Pick<SnapshotTrack, 'title' | 'author'>,
): void {
    if (!track.title?.trim() && entry.title?.trim()) track.title = entry.title
    if (!track.author?.trim() && entry.author?.trim())
        track.author = entry.author
}

/**
 * The restored current track goes on from where the old bot left it: what it
 * already played counts toward this play (history, skip and autoplay
 * outcome), and a start the old bot already counted is not counted again.
 */
function markResumedTrack(
    track: Track,
    resumedFromMs: number,
    sessionCounted: boolean,
): void {
    if (resumedFromMs <= 0 && !sessionCounted) return
    const existing = (track.metadata ?? {}) as Record<string, unknown>
    track.setMetadata({
        ...existing,
        ...(resumedFromMs > 0 ? { resumedFromMs } : {}),
        ...(sessionCounted ? { sessionCounted: true } : {}),
    })
}

function applySnapshotMetadata(
    track: Track,
    snapshotId: string,
    recommendationReason?: string,
    isAutoplay?: boolean,
    requestedById?: string,
): void {
    const existing = (track.metadata ?? {}) as Record<string, unknown>
    track.setMetadata({
        ...existing,
        sessionSnapshotId: snapshotId,
        recommendationReason:
            recommendationReason ?? existing.recommendationReason,
        isAutoplay: isAutoplay ?? existing.isAutoplay,
        requestedById: requestedById ?? existing.requestedById,
    })
}

/**
 * Persists the live queue state per guild (one snapshot each) in Postgres, so a
 * session can be restored after a bot restart. A snapshot is overwritten on each
 * save and deleted after a successful restore. Two independent staleness bounds
 * apply: `ttlSeconds` (storage TTL, lazy-expired on read) and `maxSnapshotAgeMs`
 * (the stricter restore guard — older snapshots are not auto-restored).
 */
// How long a restore waits for another restore of the same guild to finish.
// Well above a normal restore (a few searches plus play()), well below "stuck".
const RESTORE_WAIT_TIMEOUT_MS = 30_000

const EMPTY_RESTORE_RESULT: SnapshotRestoreResult = {
    restoredCount: 0,
    sessionSnapshotId: null,
    skippedYoutubeCount: 0,
}

type RestoreOptions = {
    maxAgeMs?: number
    skipCurrentTrack?: boolean
    // Keep queued autoplay picks. Only for an in-process recovery, where
    // the picks came from the running build and are still current.
    keepAutoplay?: boolean
    signal?: AbortSignal
}

export class MusicSessionSnapshotService {
    constructor(
        private readonly ttlSeconds = ENVIRONMENT_CONFIG.SESSIONS
            .QUEUE_SESSION_TTL,
        private readonly maxSnapshotAgeMs = DEFAULT_MAX_SNAPSHOT_AGE_MS,
    ) {}

    /** Maps a `music_session_snapshots` row to the public snapshot shape. */
    private rowToSnapshot(row: SnapshotRow): QueueSessionSnapshot {
        return {
            sessionSnapshotId: row.sessionSnapshotId,
            guildId: row.guildId,
            savedAt: row.savedAt.getTime(),
            currentTrack: (row.currentTrack ?? null) as SnapshotTrack | null,
            upcomingTracks: (row.upcomingTracks ?? []) as SnapshotTrack[],
            voiceChannelId: row.voiceChannelId ?? undefined,
        }
    }

    // Set by the shutdown path once its own save has landed. Destroying the
    // client then tears every voice connection down, and the player's
    // connectionDestroyed/disconnect handlers would save each queue again
    // with no audio resource left: position 0, so the next bot replays the
    // track from the top instead of resuming it.
    private frozen = false

    /** Ignores every later save, keeping the snapshots shutdown just wrote. */
    freeze(): void {
        this.frozen = true
    }

    // Guilds whose last save landed (and was not deleted since).
    private readonly persisted = new Set<string>()

    /**
     * True when this process is shutting down and the guild's session is
     * saved for the next bot to restore. A session whose save was skipped or
     * failed is not: its teardown is a real end.
     */
    isLeftForNextBot(guildId: string): boolean {
        return this.frozen && this.persisted.has(guildId)
    }

    async saveSnapshot(
        queue: GuildQueue,
    ): Promise<QueueSessionSnapshot | null> {
        if (this.frozen) return null
        // Handed to the standby (per-guild deploy handover): the standby owns
        // the snapshot now. The voice teardown here would overwrite it with
        // no track or position 0.
        if (isGuildHandedOut(queue.guild?.id)) return null
        try {
            const guildId = queue.guild.id
            const currentTrack = queue.currentTrack
            const upcomingTracks = queue.tracks
                .toArray()
                .slice(0, MAX_SNAPSHOT_TRACKS)
                .map((track) => ({
                    ...toSnapshotTrack(track as Track),
                    playRequest: pendingRequest(track as Track),
                }))

            if (!currentTrack && upcomingTracks.length === 0) {
                this.persisted.delete(guildId)
                return null
            }

            const sessionTally = currentTrack
                ? exportSessionTally(guildId, (currentTrack as Track).id)
                : undefined
            const sessionFocus = getSessionFocus(queue)
            const currentSnapshot = currentTrack
                ? {
                      ...toSnapshotTrack(currentTrack as Track),
                      ...playbackState(queue, currentTrack as Track),
                      ...panelLocation(queue),
                      ...restartNoticeLocation(guildId),
                      ...(sessionTally ? { sessionTally } : {}),
                      ...(sessionFocus ? { sessionFocus } : {}),
                  }
                : null
            const sessionSnapshotId = randomUUID()
            const prisma = getPrismaClient()

            // One snapshot per guild, written atomically. A delete + create pair
            // raced when two saves for the same guild interleaved (both deleted,
            // then the second create hit the unique guildId constraint, P2002).
            // upsert is a single statement (INSERT .. ON CONFLICT DO UPDATE), so
            // concurrent saves converge on the last writer. A cleared
            // currentTrack must be written as DbNull: Prisma rejects a plain null
            // for a Json? column, and omitting the key would keep the stale track.
            const data = {
                sessionSnapshotId,
                voiceChannelId: queue.channel?.id ?? null,
                upcomingTracks:
                    upcomingTracks as unknown as Prisma.InputJsonValue,
                currentTrack: currentSnapshot
                    ? (currentSnapshot as unknown as Prisma.InputJsonValue)
                    : getDbNull(),
                savedAt: new Date(),
            }
            await prisma.musicSessionSnapshot.upsert({
                where: { guildId },
                create: { guildId, ...data },
                update: data,
            })
            this.persisted.add(guildId)

            return {
                sessionSnapshotId,
                guildId,
                savedAt: Date.now(),
                currentTrack: currentSnapshot,
                upcomingTracks,
                voiceChannelId: queue.channel?.id,
            }
        } catch (error) {
            this.persisted.delete(queue.guild?.id)
            errorLog({
                message: 'Failed to save music session snapshot',
                error,
                data: prismaErrorMeta(error),
            })
            return null
        }
    }

    private autosaveTimer: ReturnType<typeof setInterval> | null = null
    // A tick that finds the previous one still saving is skipped, so a slow
    // older upsert can never land after a newer position.
    private autosaveInFlight = false

    /**
     * Re-saves every playing or paused queue on an interval, so the stored
     * position is at most one interval old when the process dies without a
     * clean shutdown (#3151). The shutdown path saves once more on its own.
     * Idempotent.
     */
    startAutosave(
        listQueues: () => Iterable<GuildQueue>,
        intervalMs = SNAPSHOT_AUTOSAVE_INTERVAL_MS,
    ): void {
        if (this.autosaveTimer) return
        this.autosaveTimer = setInterval(() => {
            void this.autosaveTick(listQueues)
        }, intervalMs)
        this.autosaveTimer.unref?.()
    }

    stopAutosave(): void {
        if (!this.autosaveTimer) return
        clearInterval(this.autosaveTimer)
        this.autosaveTimer = null
    }

    private async autosaveTick(
        listQueues: () => Iterable<GuildQueue>,
    ): Promise<void> {
        if (this.autosaveInFlight) return
        let active: GuildQueue[]
        try {
            active = Array.from(listQueues()).filter(
                (queue) =>
                    queue.currentTrack &&
                    (queue.node.isPlaying() || queue.node.isPaused()),
            )
        } catch (error) {
            errorLog({
                message: 'Snapshot autosave failed to list queues',
                error,
            })
            return
        }
        this.autosaveInFlight = true
        try {
            // saveSnapshot logs and swallows its own errors.
            await Promise.all(active.map((queue) => this.saveSnapshot(queue)))
        } finally {
            this.autosaveInFlight = false
        }
    }

    /**
     * Clears the snapshot for a guild when only the current track exists.
     * Used to prevent watchdog from re-enqueuing the same song on orphan recovery.
     */
    async clearSnapshotIfStale(queue: GuildQueue): Promise<void> {
        if (!queue.currentTrack || queue.tracks.size > 0) {
            return
        }

        const snapshot = await this.getSnapshot(queue.guild.id)
        if (!snapshot || snapshot.upcomingTracks.length > 0) {
            return
        }

        await this.deleteSnapshot(queue.guild.id)
        debugLog({
            message: 'Cleared stale snapshot (only current track)',
            data: { guildId: queue.guild.id },
        })
    }

    async getSnapshot(guildId: string): Promise<QueueSessionSnapshot | null> {
        try {
            const prisma = getPrismaClient()
            const row = await prisma.musicSessionSnapshot.findUnique({
                where: { guildId },
            })
            if (!row) return null

            // Lazy storage-TTL expiry: prune snapshots older than ttlSeconds.
            if (row.savedAt.getTime() < Date.now() - this.ttlSeconds * 1000) {
                await this.deleteSnapshot(guildId)
                return null
            }

            return this.rowToSnapshot(row)
        } catch (error) {
            errorLog({
                message: 'Failed to read music session snapshot',
                error,
            })
            return null
        }
    }

    /**
     * Lists guild IDs that currently have a non-expired snapshot. Replaces the
     * watchdog's old Redis `keys('music:session:*')` scan now that snapshots live
     * in Postgres. Filters by the storage TTL so callers don't act on stale rows.
     */
    async listGuildIds(): Promise<string[]> {
        try {
            const prisma = getPrismaClient()
            const cutoff = new Date(Date.now() - this.ttlSeconds * 1000)
            const rows = await prisma.musicSessionSnapshot.findMany({
                where: { savedAt: { gte: cutoff } },
                select: { guildId: true },
            })
            return rows.map((r) => r.guildId)
        } catch (error) {
            errorLog({
                message: 'Failed to list music session snapshot guilds',
                error,
            })
            return []
        }
    }

    /**
     * Delete the snapshot for a guild.
     * Called after a successful restore so the same snapshot is not re-applied
     * on subsequent connections.
     */
    async deleteSnapshot(guildId: string): Promise<void> {
        // Handed to the standby: this process must not drop what it restores.
        if (isGuildHandedOut(guildId)) return
        this.persisted.delete(guildId)
        try {
            const prisma = getPrismaClient()
            await prisma.musicSessionSnapshot.deleteMany({ where: { guildId } })
        } catch (error) {
            errorLog({
                message: 'Failed to delete music session snapshot',
                error,
            })
        }
    }

    // One restore per guild at a time. The startup sweep's queue.connect()
    // fires the connection handler's own restore on the same queue; both
    // passed the empty-queue guard before either added a track, so every song
    // was queued twice and play() ran twice (prod 2026-11-13). A caller that
    // finds a restore in flight waits for it, then re-runs the guard.
    private readonly restoresInFlight = new Map<
        string,
        { done: Promise<unknown> }
    >()

    async restoreSnapshot(
        queue: GuildQueue,
        requestedBy?: User,
        options: RestoreOptions = {},
    ): Promise<SnapshotRestoreResult> {
        const guildId = queue.guild.id
        let inFlight = this.restoresInFlight.get(guildId)
        while (inFlight) {
            const outcome = await this.waitForRestore(
                guildId,
                inFlight,
                options.signal,
            )
            if (outcome === 'aborted') return EMPTY_RESTORE_RESULT
            if (outcome === 'timedOut') break
            inFlight = this.restoresInFlight.get(guildId)
        }
        // No await between the map check above and this set, so two callers
        // cannot both see the guild free and both claim it.
        const entry = {
            done: this.restoreSnapshotOnce(queue, requestedBy, options),
        }
        this.restoresInFlight.set(guildId, entry)
        const running = this.restoresRunning.get(guildId) ?? new Set()
        running.add(entry.done)
        this.restoresRunning.set(guildId, running)
        try {
            return await entry.done
        } finally {
            if (this.restoresInFlight.get(guildId) === entry) {
                this.restoresInFlight.delete(guildId)
            }
            running.delete(entry.done)
            if (running.size === 0) this.restoresRunning.delete(guildId)
        }
    }

    // Every restore still running per guild, including one a caller stopped
    // waiting for: restoresInFlight only keeps the latest.
    private readonly restoresRunning = new Map<string, Set<Promise<unknown>>>()

    /**
     * Settles once every restore running for the guild right now has
     * finished, including one that outlived a caller's wait and may still
     * start playback.
     */
    async restoresSettled(guildId: string): Promise<void> {
        const running = this.restoresRunning.get(guildId)
        if (!running?.size) return
        await Promise.allSettled([...running])
    }

    // Waits for one in-flight restore to settle. Bounded: aborting a restore
    // does not cancel a search or play() that never settles, so an unbounded
    // wait could stall the startup sweep forever. On timeout the caller goes
    // ahead; the empty-queue guard still stops a duplicate when the stuck
    // restore already queued tracks.
    private async waitForRestore(
        guildId: string,
        inFlight: { done: Promise<unknown> },
        signal?: AbortSignal,
    ): Promise<'done' | 'aborted' | 'timedOut'> {
        if (signal?.aborted) return 'aborted'
        let timer: ReturnType<typeof setTimeout> | undefined
        let onAbort: (() => void) | undefined
        const outcome = await Promise.race([
            inFlight.done.then(
                () => 'done' as const,
                () => 'done' as const,
            ),
            new Promise<'timedOut'>((resolve) => {
                timer = setTimeout(
                    () => resolve('timedOut'),
                    RESTORE_WAIT_TIMEOUT_MS,
                )
            }),
            new Promise<'aborted'>((resolve) => {
                onAbort = () => resolve('aborted')
                signal?.addEventListener('abort', onAbort, { once: true })
            }),
        ])
        clearTimeout(timer)
        if (onAbort) signal?.removeEventListener('abort', onAbort)
        if (outcome === 'timedOut') {
            warnLog({
                message:
                    'Session restore still in flight after wait limit; restoring anyway',
                data: { guildId, waitMs: RESTORE_WAIT_TIMEOUT_MS },
            })
        }
        return outcome
    }

    private async restoreSnapshotOnce(
        queue: GuildQueue,
        requestedBy: User | undefined,
        options: RestoreOptions,
    ): Promise<SnapshotRestoreResult> {
        try {
            if (queue.currentTrack || queue.tracks.size > 0) {
                return {
                    restoredCount: 0,
                    sessionSnapshotId: null,
                    skippedYoutubeCount: 0,
                }
            }

            const snapshot = await this.getSnapshot(queue.guild.id)
            if (!snapshot) {
                return {
                    restoredCount: 0,
                    sessionSnapshotId: null,
                    skippedYoutubeCount: 0,
                }
            }

            // Staleness guard: reject snapshots older than maxAgeMs.
            const maxAge = options.maxAgeMs ?? this.maxSnapshotAgeMs
            if (Date.now() - snapshot.savedAt > maxAge) {
                debugLog({
                    message:
                        'Music session snapshot is too old; skipping restore',
                    data: {
                        guildId: queue.guild.id,
                        savedAt: snapshot.savedAt,
                        ageMs: Date.now() - snapshot.savedAt,
                        maxAgeMs: maxAge,
                    },
                })
                return {
                    restoredCount: 0,
                    sessionSnapshotId: null,
                    skippedYoutubeCount: 0,
                }
            }

            const searchOptions: SearchOptions = {
                searchEngine: QueryType.AUTO,
                ...(requestedBy ? { requestedBy } : {}),
            }

            // Build ordered track list: currentTrack first, resumed from where it
            // was (#3151), or left out when it is nearly over, would already have
            // ended, or skipCurrentTrack is set (orphan session recovery).
            const currentPlan: CurrentTrackPlan =
                snapshot.currentTrack && !options.skipCurrentTrack
                    ? planCurrentTrack(
                          snapshot.currentTrack,
                          snapshot.savedAt,
                          Date.now(),
                      )
                    : { restore: false }
            if (snapshot.currentTrack && !currentPlan.restore) {
                debugLog({
                    message:
                        'Snapshot current track is over or nearly over; not replaying it',
                    data: {
                        guildId: queue.guild.id,
                        title: snapshot.currentTrack.title,
                        positionMs: snapshot.currentTrack.positionMs,
                        skipCurrentTrack: options.skipCurrentTrack ?? false,
                    },
                })
            }
            const currentEntry =
                currentPlan.restore && snapshot.currentTrack
                    ? snapshot.currentTrack
                    : null
            // After a restart, queued autoplay picks are dropped: the
            // recommender that chose them ran before it (often an older
            // build), and autoplay refills the queue from the restored
            // track anyway. Replaying them looked like random songs.
            const droppedAutoplay = options.keepAutoplay
                ? []
                : snapshot.upcomingTracks.filter((t) => t.isAutoplay)
            const tracksToRestore: SnapshotTrack[] = [
                ...(currentEntry ? [currentEntry] : []),
                ...snapshot.upcomingTracks.filter(
                    (t) => options.keepAutoplay || !t.isAutoplay,
                ),
                // ...unless nothing else comes back (the current track was
                // nearly over or did not resolve, and nobody queued a song):
                // then the picks are all that is left of the session, and
                // dropping them ended it at the restart. They are tried last
                // and skipped once anything before them was restored.
                ...droppedAutoplay,
            ]
            const fallbackEntries = new Set<SnapshotTrack>(droppedAutoplay)
            let primaryRestoredCount = 0
            // From another process only (a deploy or a restart): this
            // process's own tally is already in memory.
            const parsedTally = parseSessionTally(
                snapshot.currentTrack?.sessionTally,
            )
            // A snapshot older than a deploy's swap is a crash or an outage:
            // the listeners heard nothing for that long, so a new session.
            const carriedTally =
                parsedTally &&
                parsedTally.bootId !== currentBootId() &&
                Date.now() - snapshot.savedAt <= CARRY_MAX_SNAPSHOT_AGE_MS
                    ? parsedTally
                    : undefined

            // Before any song starts: its start already asks for a refill.
            const sessionFocus = parseSessionFocus(
                snapshot.currentTrack?.sessionFocus,
            )
            if (sessionFocus) {
                setSessionFocus(queue, sessionFocus)
                queue.setRepeatMode(QueueRepeatMode.AUTOPLAY)
            }

            let restoredCount = 0
            let skippedYoutubeCount = 0
            // Seek only when the first track queued is the snapshot's current
            // one: if it failed to resolve, the next track starts from the top.
            let resumeSeekMs = 0
            // Same condition: a track paused before the restart comes back paused.
            let resumePaused = false
            // Tracks THIS restore added, so an abort can undo exactly those — never
            // tracks a user may have queued during the (racing) restore window.
            const restoredTracks: Track[] = []
            const undoRestoredTracks = () => {
                for (const t of restoredTracks) {
                    try {
                        queue.node.remove(t)
                    } catch {
                        // best-effort: track may already have been consumed
                    }
                }
            }
            // Playback starts with the first track that resolves, before the
            // rest of the queue is searched: on a deploy each search kept the
            // call silent (v2.107.0: 6 s between the rejoin and the stream
            // for a queue of several songs; the budget is 7 s per swap).
            // Until it starts, an abort undoes everything as before; once it
            // has, the session is back and only a deleted queue (/stop)
            // stops the rest from being added.
            let playback: Promise<void> | null = null
            let playbackError: unknown = null
            const startPlayback = (): Promise<void> => {
                // Before play(): the restored track's playerStart reads it.
                carrySessionTally(queue.guild.id, carriedTally)
                const play =
                    resumeSeekMs > 0
                        ? queue.node.play(undefined, { seek: resumeSeekMs })
                        : queue.node.play()
                // Caught at once: the rest of the queue is searched before
                // this is awaited, so a rejection (play() or the pause)
                // must not go unhandled meanwhile.
                return Promise.resolve(play)
                    .then(() => {
                        if (resumePaused) queue.node.pause()
                    })
                    .catch((error: unknown) => {
                        playbackError = error ?? new Error('play() failed')
                    })
            }
            try {
                for (const entry of tracksToRestore) {
                    // A play() that already failed: stop searching, the
                    // rollback below undoes what was added.
                    if (playbackError) break
                    if (playback) {
                        if (queue.deleted) break
                    } else if (options.signal?.aborted) {
                        // Aborted (caller's restore deadline elapsed): undo
                        // what we added and bail, so we never leave a partial
                        // restore after the caller moved on with an empty
                        // queue.
                        undoRestoredTracks()
                        return {
                            restoredCount: 0,
                            sessionSnapshotId: null,
                            skippedYoutubeCount: 0,
                        }
                    }
                    const isFallback = fallbackEntries.has(entry)
                    if (isFallback && primaryRestoredCount > 0) break
                    // HOSTED_YOUTUBE_ENABLED (decisions/2026-09-27-music-first-positioning.md
                    // point 3): no YouTube extractor is registered, so AUTO is a
                    // guaranteed miss for a youtube.com/youtu.be entry. Skip the
                    // search and count it instead of silently dropping it (#2486).
                    if (
                        !isHostedYoutubeEnabled() &&
                        isHost(entry.url, 'youtube.com', 'youtu.be')
                    ) {
                        skippedYoutubeCount += 1
                        continue
                    }
                    const query =
                        entry.url || `${entry.title} ${entry.author}`.trim()
                    const result = await queue.player.search(query, {
                        ...searchOptions,
                        ...textSearchBlockOptions(query),
                    })
                    // Re-check after the await — the deadline may have elapsed during
                    // the search, so don't enqueue this track post-abort.
                    if (playback) {
                        if (queue.deleted) break
                    } else if (options.signal?.aborted) {
                        undoRestoredTracks()
                        return {
                            restoredCount: 0,
                            sessionSnapshotId: null,
                            skippedYoutubeCount: 0,
                        }
                    }
                    const track = result.tracks[0]
                    if (!track) continue
                    backfillTrackText(track as Track, entry)

                    applySnapshotMetadata(
                        track as Track,
                        snapshot.sessionSnapshotId,
                        entry.recommendationReason,
                        entry.isAutoplay,
                        entry.requestedById,
                    )
                    if (entry !== currentEntry)
                        restoreRequest(
                            queue.guild.id,
                            track as Track,
                            entry.playRequest,
                        )
                    queue.addTrack(track)
                    if (
                        restoredCount === 0 &&
                        entry === currentEntry &&
                        currentPlan.restore
                    ) {
                        resumeSeekMs = currentPlan.seekMs
                        resumePaused = entry.paused === true
                        markResumedTrack(
                            track as Track,
                            resumeSeekMs,
                            carriedTally?.currentTrackCounted === true,
                        )
                    }
                    restoredTracks.push(track as Track)
                    restoredCount += 1
                    if (!isFallback) primaryRestoredCount += 1
                    if (!playback && !queue.node.isPlaying()) {
                        playback = startPlayback()
                    }
                }
            } catch (loopError) {
                if (playback) {
                    // The session already plays: keep it with the tracks
                    // added so far rather than clear what the call hears.
                    warnLog({
                        message:
                            'Failed to restore a queued track after playback resumed; keeping the rest',
                        error: loopError,
                        data: { guildId: queue.guild.id, restoredCount },
                    })
                } else {
                    // Rollback: clear partial queue state on any search/add failure
                    invalidatePrewarm(queue)
                    discardQueuedReplacements(queue)
                    queue.clear()
                    errorLog({
                        message:
                            'Failed to restore track during restore loop; rolling back queue',
                        error: loopError,
                    })
                    return {
                        restoredCount: 0,
                        sessionSnapshotId: null,
                        skippedYoutubeCount: 0,
                    }
                }
            }

            if (
                tracksToRestore.length === 0 &&
                snapshot.currentTrack &&
                !options.skipCurrentTrack
            ) {
                // The only track was dropped as over: consume the snapshot, or
                // every later connection would read and drop it again.
                await this.deleteSnapshot(queue.guild.id)
            }

            if (restoredCount > 0) {
                // Do not delete the persisted snapshot until the restore can
                // no longer be cancelled — that point is play() actually
                // being invoked (or the queue already playing), not
                // deleteSnapshot() returning. Deleting first and checking
                // this signal afterward meant a stop landing during
                // deleteSnapshot()'s own async work still destroyed the only
                // persisted copy of a session that never actually resumed:
                // undoRestoredTracks() cannot bring back a row that is
                // already gone from the database.
                if (!playback && options.signal?.aborted) {
                    undoRestoredTracks()
                    return {
                        restoredCount: 0,
                        sessionSnapshotId: null,
                        skippedYoutubeCount: 0,
                    }
                }

                if (playback) {
                    await playback
                } else if (!queue.node.isPlaying()) {
                    await startPlayback()
                }
                if (playbackError) {
                    // Nothing plays: leave no half-restored queue behind a
                    // result that says nothing came back.
                    undoRestoredTracks()
                    throw playbackError
                } else {
                    carrySessionTally(queue.guild.id, carriedTally)
                }

                // Clear the snapshot now that playback has committed (or was
                // already underway), so it cannot be applied again on the
                // next connection event.
                await this.deleteSnapshot(queue.guild.id)
            }

            if (skippedYoutubeCount > 0) {
                infoLog({
                    message:
                        'Music session snapshot restore skipped YouTube-only tracks (HOSTED_YOUTUBE_ENABLED=false)',
                    data: {
                        guildId: queue.guild.id,
                        skippedYoutubeCount,
                    },
                })
            }

            debugLog({
                message: 'Music session snapshot restored',
                data: {
                    guildId: queue.guild.id,
                    restoredCount,
                    sessionSnapshotId: snapshot.sessionSnapshotId,
                },
            })

            return {
                restoredCount,
                sessionSnapshotId:
                    restoredCount > 0 ? snapshot.sessionSnapshotId : null,
                skippedYoutubeCount,
            }
        } catch (error) {
            errorLog({
                message: 'Failed to restore music session snapshot',
                error,
            })
            return {
                restoredCount: 0,
                sessionSnapshotId: null,
                skippedYoutubeCount: 0,
            }
        }
    }
}

export const musicSessionSnapshotService = new MusicSessionSnapshotService()
