import { lastSessionEndAt, recordSessionEnd } from './sessionEndReason'
import { getInternalGuildIds } from './internalGuilds'
import type { CustomClient } from '../../types'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import { errorLog, infoLog, warnLog } from '@lucky/shared/utils'
import { withTimeout } from '@lucky/shared/utils/async'
import { musicSessionSnapshotService } from '../musicRecommendation/sessionSnapshots'
import {
    isStayConnected,
    leaveOptionsForStayConnected,
    pauseInEmptyChannel,
} from './queueLeaveOptions'
import { musicWatchdogService } from './watchdog'
import {
    restartNoticeFrom,
    settleRestartNotice,
    type RestartNoticeLocation,
} from './restartNotice'
import { registerNowPlayingMessage } from '../../handlers/player/nowPlayingDisplay'
import type { SnapshotTrack } from '../musicRecommendation/sessionSnapshots'
import type { QueueMetadata } from '../../types/QueueMetadata'
import type { Guild, VoiceBasedChannel } from 'discord.js'
import type { GuildQueue } from 'discord-player'
import { whenExtractorsReady } from '../../handlers/player/extractorReadiness'
import { guildReceiving, isGuildReceived } from '../handover/guildHandoverState'
import { applyStoredAutoplayPreference } from '../../functions/music/commands/play/handlers/autoplayPreference'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'

const STARTUP_MAX_AGE_MS = 30 * 60 * 1_000
// A session older than this was not cut by an outage this boot follows:
// nobody there remembers it, so the "back" note would be noise.
export const OUTAGE_NOTE_MAX_AGE_MS = 12 * 60 * 60 * 1_000
// Long enough for a normal registration (about 4 s at boot), short enough
// that a stuck one cannot hold every listener in silence.
const STARTUP_EXTRACTOR_WAIT_MS = 8_000
// Matches the three streams prewarmed at boot. The standby receiver,
// take-back and cold startup all run in this process.
export const STARTUP_RESTORE_CONCURRENCY = 3
// Match the snapshot service's fallback for a stuck connection restore.
const LATE_RESTORE_GRACE_MS = 30_000

type Release = () => void
type WaitingRestore = {
    hasListeners: () => boolean
    start: (release: Release) => void
}

class RestoreSlots {
    private active = 0
    private emptyActive = false
    private readonly waiting: WaitingRestore[] = []

    acquire(hasListeners: () => boolean = () => true): Promise<Release> {
        return new Promise((start) => {
            this.waiting.push({ hasListeners, start })
            this.admitNext()
        })
    }

    private admitNext(): void {
        while (
            this.active < STARTUP_RESTORE_CONCURRENCY &&
            this.waiting.length
        ) {
            // Voice membership can change while a Guild waits. Choose by
            // current occupancy, preserving arrival order within each class.
            const listener = this.waiting.findIndex((item) =>
                item.hasListeners(),
            )
            const empty = listener === -1
            if (empty && this.emptyActive) return
            const [next] = this.waiting.splice(empty ? 0 : listener, 1)
            this.active++
            if (empty) this.emptyActive = true
            next.start(() => {
                this.active--
                if (empty) this.emptyActive = false
                this.admitNext()
            })
        }
    }
}

// A stuck connect, search or play must not permanently block every other
// empty channel. Allow four snapshot wait windows before freeing its slot.
const REJOIN_MAX_HOLD_MS = 120_000

function boundRejoin(guildId: string, release: Release): Release {
    let released = false
    const finish = () => {
        if (released) return
        released = true
        clearTimeout(timer)
        release()
    }
    const timer = setTimeout(() => {
        warnLog({
            message: 'Startup session sweep: releasing a stalled rejoin slot',
            data: { guildId, timeoutMs: REJOIN_MAX_HOLD_MS },
        })
        finish()
    }, REJOIN_MAX_HOLD_MS)
    timer.unref()
    return finish
}

const snapshotReads = new RestoreSlots()
const rejoins = new RestoreSlots()

async function releaseAfterConnectionRestore(
    guildId: string,
    release: Release,
): Promise<void> {
    try {
        await withTimeout(
            musicSessionSnapshotService.restoresSettled(guildId),
            LATE_RESTORE_GRACE_MS,
            'connection restore',
        )
    } catch (error) {
        warnLog({
            message:
                'Startup session sweep: releasing slot with a pending connection restore',
            data: { guildId },
            error,
        })
    } finally {
        release()
    }
}

/**
 * Restores guild session snapshots (now stored in Postgres) on startup by
 * rejoining the stored voice channel and re-queuing tracks.
 *
 * Called once from clientReady. Per-guild errors are isolated so one failure
 * does not abort the entire sweep.
 */
export async function restoreSessionsOnStartup(
    client: CustomClient,
): Promise<void> {
    if (!ENVIRONMENT_CONFIG.MUSIC.SESSION_RESTORE_ENABLED) return

    const guildIds = await musicSessionSnapshotService.listGuildIds()

    if (guildIds.length === 0) return

    infoLog({
        message: `Startup session sweep: found ${guildIds.length} snapshot(s)`,
    })

    // The sweep starts at ready, while the extractors may still be
    // registering in the background: wait for them, bounded, so the first
    // track resolves through the full extractor set.
    if (client.player) {
        const ready = await whenExtractorsReady(
            client.player,
            STARTUP_EXTRACTOR_WAIT_MS,
        )
        if (!ready) {
            warnLog({
                message:
                    'Startup session sweep: extractors still registering, restoring anyway',
                data: { waitedMs: STARTUP_EXTRACTOR_WAIT_MS },
            })
        }
    }

    // Bound snapshot reads and rejoins separately. A delayed handover
    // or a line of empty channels must not hide a listener later in the list.
    await Promise.all(
        guildIds.map(async (guildId) => {
            // Per-guild deploy handover: the guild came over while this bot
            // was a standby. A restore of it still running is waited for,
            // and one that brought it back is not repeated: that would
            // rejoin and queue every song twice. A guild whose restore
            // failed has no live queue and is tried again here.
            const receiving = guildReceiving(guildId)
            if (receiving) await receiving.catch(() => false)
            if (isGuildReceived(guildId) && hasLiveQueue(client, guildId)) {
                infoLog({
                    message:
                        'Startup session sweep: guild already handed over and playing, skipping',
                    data: { guildId },
                })
                return
            }
            // A received guild whose restore did not bring it back already
            // had its loss recorded by that restore: a retry here must not
            // add one.
            await restoreGuildSession(client, guildId, {
                recordLoss: !isGuildReceived(guildId),
            })
        }),
    )
}

function hasLiveQueue(client: CustomClient, guildId: string): boolean {
    const queue = client.player?.nodes?.get(guildId)
    return (
        !!queue &&
        !queue.deleted &&
        (Boolean(queue.currentTrack) || (queue.tracks?.size ?? 0) > 0)
    )
}

/**
 * Rejoins one guild's saved session: the startup sweep's step, also used by
 * a standby for each guild the old bot hands over (guildReceiver.ts).
 * Returns whether tracks were restored. Never throws.
 */
export async function restoreGuildSession(
    client: CustomClient,
    guildId: string,
    { recordLoss = true }: { recordLoss?: boolean } = {},
): Promise<boolean> {
    // The "new version rolling out" note the old bot posted: edited into
    // a "back" note when the session comes back, deleted otherwise.
    let notice: RestartNoticeLocation | null = null
    let noticeGuild: Guild | undefined
    let restored = false
    let liveQueue: GuildQueue | undefined
    let releaseRead: Release | undefined
    let releaseRejoin: Release | undefined
    // Why this guild's session did not come back, when it did not. Set
    // once a snapshot exists: no snapshot means no session to lose.
    let lossDetail: string | null = null
    // A snapshot with no current track held a queue nobody was hearing:
    // not a session the restart could lose.
    let hadPlayback = true
    try {
        const guild = client.guilds.cache.get(guildId)
        if (!guild) {
            lossDetail = 'guild_missing'
            warnLog({
                message: 'Startup session sweep: guild not in cache, skipping',
                data: { guildId },
            })
            return restored
        }

        releaseRead = await snapshotReads.acquire()
        const snapshot = await musicSessionSnapshotService.getSnapshot(guildId)
        if (!snapshot) {
            lossDetail = null
            return restored
        }
        lossDetail = 'not_restored'
        hadPlayback = Boolean(snapshot.currentTrack)
        notice = restartNoticeFrom(snapshot.currentTrack)
        noticeGuild = guild

        if (!snapshot.voiceChannelId) {
            lossDetail = 'no_voice_channel'
            // The bot had already left the call (disconnect, /leave): the
            // snapshot stays for "continue where you left off", there is
            // nothing to rejoin. Expected, so not a warning.
            infoLog({
                message:
                    'Startup session sweep: snapshot missing voiceChannelId, skipping',
                data: { guildId },
            })
            return restored
        }

        const ageMs = Date.now() - snapshot.savedAt
        if (ageMs > STARTUP_MAX_AGE_MS) {
            lossDetail = 'stale_snapshot'
            await musicSessionSnapshotService.deleteSnapshot(guildId)
            if (hadPlayback && ageMs <= OUTAGE_NOTE_MAX_AGE_MS) {
                await postBackAfterOutage(guild, snapshot)
            }
            warnLog({
                message: 'Startup session sweep: stale snapshot deleted',
                data: { guildId, ageMs, maxAgeMs: STARTUP_MAX_AGE_MS },
            })
            return restored
        }

        const channel = guild.channels.cache.get(snapshot.voiceChannelId)
        if (!channel?.isVoiceBased()) {
            lossDetail = 'channel_gone'
            warnLog({
                message:
                    'Startup session sweep: voice channel not found or not voice-based',
                data: { guildId, voiceChannelId: snapshot.voiceChannelId },
            })
            return restored
        }

        const hasListeners = () =>
            channel.members.filter((member) => !member.user.bot).size > 0
        // 24/7 means the bot waits in the call: rejoin an empty channel
        // too, and hold the session the way discord-player does when
        // everyone leaves at runtime (see pauseInEmptyChannel below).
        const stayConnected = await isStayConnected(guildId)
        releaseRead()
        releaseRead = undefined
        // queue.connect itself triggers a snapshot restore. Admit the Guild
        // before creating its Queue and recheck /stop after waiting.
        if (stayConnected || hasListeners()) {
            releaseRejoin = boundRejoin(
                guildId,
                await rejoins.acquire(hasListeners),
            )
        }
        if (!stayConnected && !hasListeners()) {
            lossDetail = 'no_humans'
            infoLog({
                message:
                    'Startup session sweep: no humans in channel, skipping restore',
                data: { guildId, voiceChannelId: snapshot.voiceChannelId },
            })
            return restored
        }

        // Without a text channel the restored session played on with no
        // panel at all, while the one from before the restart stayed
        // frozen on the old song with live buttons.
        const panelChannel = restoredPanelChannel(
            guild,
            snapshot.currentTrack,
            channel,
        )
        if (panelChannel && snapshot.currentTrack?.panelMessageId) {
            registerNowPlayingMessage(
                guildId,
                snapshot.currentTrack.panelMessageId,
                panelChannel.id,
            )
        }
        // A /stop that landed while the sweep waited (for the
        // extractors, or behind an earlier guild) has no recovery
        // controller to abort yet: honour it here, before the rejoin.
        if (musicWatchdogService.isIntentionalStop(guildId)) {
            lossDetail = null
            infoLog({
                message:
                    'Startup session sweep: stopped by a user before the restore, skipping',
                data: { guildId },
            })
            return restored
        }
        // Registered with the watchdog before the rejoin, so a /stop from
        // here on aborts this restore too: during the connect, and while
        // it waits behind the connection handler's restore for the same
        // guild (#3026).
        const { controller, release } =
            musicWatchdogService.registerRecoveryController(guildId)
        let result: Awaited<
            ReturnType<typeof musicSessionSnapshotService.restoreSnapshot>
        >
        let queue: GuildQueue
        try {
            queue = client.player.nodes.create(guild, {
                metadata: {
                    channel: panelChannel ?? null,
                    requestedBy: null,
                },
                ...leaveOptionsForStayConnected(stayConnected),
            })
            liveQueue = queue
            // Same as /play: without it the queue runs with repeat mode
            // OFF and stops after the restored track (#3061).
            await applyStoredAutoplayPreference(queue, guildId) // NOSONAR: S9382, the mode must be set before the restore

            // Checked on both sides of the connect: a /stop during the
            // preference read must not reconnect the queue it deleted.
            const stoppedDuringRejoin = (): boolean => {
                if (!controller.signal.aborted) return false
                lossDetail = null
                infoLog({
                    message:
                        'Startup session sweep: stopped by a user during the rejoin, skipping',
                    data: { guildId },
                })
                return true
            }
            if (stoppedDuringRejoin()) return restored
            if (!queue.connection) {
                await queue.connect(channel)
            }
            if (stoppedDuringRejoin()) return restored

            result = await musicSessionSnapshotService.restoreSnapshot(
                queue,
                undefined,
                {
                    maxAgeMs: STARTUP_MAX_AGE_MS,
                    signal: controller.signal,
                },
            )
        } finally {
            release()
        }

        if (stayConnected) holdEmptyChannel(guildId, queue)

        restored = result.restoredCount > 0
        if (result.restoredCount > 0) {
            infoLog({
                message: 'Startup session sweep: restored snapshot',
                data: {
                    guildId,
                    restoredCount: result.restoredCount,
                    sessionSnapshotId: result.sessionSnapshotId,
                },
            })
        }
    } catch (error) {
        if (lossDetail) lossDetail = 'restore_error'
        errorLog({
            message:
                'Startup session sweep: failed to restore snapshot for guild',
            error,
            data: { guildId },
        })
    } finally {
        releaseRead?.()
        if (recordLoss && !restored && lossDetail && hadPlayback) {
            void recordRestartLoss(guildId, lossDetail, liveQueue)
        }
        if (notice && noticeGuild) {
            void settleNoticeFromLiveQueue(
                guildId,
                noticeGuild,
                notice,
                restored,
                liveQueue,
            )
        }
        if (releaseRejoin) {
            // The connection handler can return at its deadline while its
            // search still runs. Keep the slot without holding up the caller.
            if (liveQueue)
                void releaseAfterConnectionRestore(guildId, releaseRejoin)
            else releaseRejoin()
        }
    }
    return restored
}

/**
 * A session the restart did not bring back, logged like any other end
 * ("Session ended", endReason restart) once every restore for the guild is
 * done: the connection handler's restore can still bring it back after this
 * sweep found nothing to add.
 */
async function recordRestartLoss(
    guildId: string,
    detail: string,
    queue: GuildQueue | undefined,
): Promise<void> {
    const since = Date.now()
    try {
        if (queue) await musicSessionSnapshotService.restoresSettled(guildId)
        // A /stop, /leave or kick during the wait already recorded how the
        // session ended: that cause stands.
        const endedMeanwhile = lastSessionEndAt(guildId)
        if (endedMeanwhile !== undefined && endedMeanwhile >= since) return
        if (musicWatchdogService.isIntentionalStop(guildId)) return
        const live =
            !!queue &&
            !queue.deleted &&
            (Boolean(queue.currentTrack) || (queue.tracks?.size ?? 0) > 0)
        if (live) return
        recordSessionEnd(guildId, 'restart', detail)
        infoLog({
            message: 'Session ended',
            data: {
                guildId,
                endReason: 'restart',
                endDetail: detail,
                external: !getInternalGuildIds().has(guildId),
            },
        })
    } catch (error) {
        errorLog({
            message: 'Startup session sweep: failed to record a lost session',
            error,
            data: { guildId },
        })
    }
}

/**
 * 24/7 queue: either restore (the sweep's or the connection handler's) may
 * have started the track, and nobody is there to hear it yet. The connection
 * handler's restore can outlive the sweep's wait and call play() later, so
 * hold the channel again once every restore for the guild is done.
 */
function holdEmptyChannel(guildId: string, queue: GuildQueue): void {
    if (pauseInEmptyChannel(queue)) {
        infoLog({
            message:
                'Startup session sweep: 24/7 channel is empty, holding the session paused',
            data: { guildId },
        })
    }
    void musicSessionSnapshotService
        .restoresSettled(guildId)
        .then(() => pauseInEmptyChannel(queue))
}

/**
 * Settles the restart note once every restore for the guild is done, by what
 * the queue holds then: the connection handler's restore can bring the
 * session back while this sweep's own restore found nothing left to add.
 */
async function settleNoticeFromLiveQueue(
    guildId: string,
    guild: Guild,
    notice: RestartNoticeLocation,
    restored: boolean,
    queue: GuildQueue | undefined,
): Promise<void> {
    if (queue) await musicSessionSnapshotService.restoresSettled(guildId)
    const live =
        !!queue &&
        !queue.deleted &&
        (Boolean(queue.currentTrack) || (queue.tracks?.size ?? 0) > 0)
    await settleRestartNotice(guild, notice, restored || live)
}

/**
 * The chat the panel lived in before the restart, else the voice channel's
 * own chat. Undefined when neither can take messages.
 */
function restoredPanelChannel(
    guild: Guild,
    current: SnapshotTrack | null,
    voiceChannel: VoiceBasedChannel,
): NonNullable<QueueMetadata['channel']> | undefined {
    const stored = current?.panelChannelId
        ? guild.channels.cache.get(current.panelChannelId)
        : undefined
    const candidate = stored ?? voiceChannel
    if (!candidate.isTextBased()) return undefined
    return candidate as unknown as NonNullable<QueueMetadata['channel']>
}

/**
 * The bot was down longer than a restore can cover (power cut, host
 * outage): the session it was playing is gone. Three big servers stopped
 * for good after the 2026-12-11 power cut with no word from the bot. One
 * short note in the chat the panel lived in says it is back and how to play
 * again. Once per lost session; best effort, never throws.
 */
async function postBackAfterOutage(
    guild: Guild,
    snapshot: {
        voiceChannelId?: string | null
        currentTrack: SnapshotTrack | null
    },
): Promise<void> {
    try {
        const voice = snapshot.voiceChannelId
            ? guild.channels.cache.get(snapshot.voiceChannelId)
            : undefined
        const target =
            (snapshot.currentTrack?.panelChannelId
                ? guild.channels.cache.get(snapshot.currentTrack.panelChannelId)
                : undefined) ?? voice
        if (!target?.isTextBased()) return
        const t = await translatorForInteraction({ guildId: guild.id, guild })
        await target.send({ content: t('music.restartNotice.backAfterOutage') })
        infoLog({
            message: 'Startup session sweep: posted back-after-outage note',
            data: { guildId: guild.id },
        })
    } catch (error) {
        // Missing permission or a deleted chat: nothing else to do.
        warnLog({
            message:
                'Startup session sweep: could not post back-after-outage note',
            data: { guildId: guild.id },
            error,
        })
    }
}
