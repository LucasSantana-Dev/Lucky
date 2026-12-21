import {
    hadPlayback as snapshotHadPlayback,
    snapshotEndKey,
    bindRestoringSession,
} from './sessionEndIdentity'
import { lastSessionEndAt, recordSessionEnd } from './sessionEndReason'
import { confirmRestartLoss } from './sessionTally'
import type { CustomClient } from '../../types'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import {
    errorLog,
    infoLog,
    warnLog,
    runWithLogContext,
} from '@lucky/shared/utils'
import { mapWithConcurrency } from '@lucky/shared/utils/async'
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
// Guilds rejoined at once by the startup sweep. Matches the 3 streams the
// boot prewarms (startupStreamPrewarm.ts).
export const STARTUP_RESTORE_CONCURRENCY = 3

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

    // A few guilds at a time: one after another, the last of 4 sessions
    // waited for the 3 before it and heard nothing for 28 s (v2.107.0; the
    // budget is 7 s per swap). Bounded, because every rejoin starts a
    // yt-dlp on the bot's 2 CPUs. restoreGuildSession never throws.
    await mapWithConcurrency(
        guildIds,
        STARTUP_RESTORE_CONCURRENCY,
        async (guildId) => {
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
        },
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
    // Why this guild's session did not come back, when it did not. Set
    // once a snapshot exists: no snapshot means no session to lose.
    let lossDetail: string | null = null
    // A snapshot with no current track held a queue nobody was hearing:
    // not a session the restart could lose.
    let sessionEndKey: string | undefined
    let hadPlayback = false
    try {
        const snapshot = await musicSessionSnapshotService.getSnapshot(guildId)
        if (!snapshot) {
            lossDetail = null
            return restored
        }
        lossDetail = 'not_restored'
        hadPlayback = snapshotHadPlayback(snapshot)
        sessionEndKey = snapshotEndKey(snapshot)
        const guild = client.guilds.cache.get(guildId)
        if (!guild) {
            lossDetail = 'guild_missing'
            warnLog({
                message: 'Startup session sweep: guild not in cache, skipping',
                data: { guildId },
            })
            return restored
        }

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

        const humansPresent = channel.members.filter(
            (member) => !member.user.bot,
        ).size
        // 24/7 means the bot waits in the call: rejoin an empty channel
        // too, and hold the session the way discord-player does when
        // everyone leaves at runtime (see pauseInEmptyChannel below).
        const stayConnected = await isStayConnected(guildId)
        if (humansPresent === 0 && !stayConnected) {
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
        let releaseIdentity: (() => void) | undefined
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
            releaseIdentity = bindRestoringSession(
                queue,
                sessionEndKey,
                controller.signal,
            )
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
            releaseIdentity?.()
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
        if (recordLoss && !restored && lossDetail && hadPlayback) {
            void recordRestartLoss(
                guildId,
                lossDetail,
                liveQueue,
                sessionEndKey,
            )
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
    sessionEndKey?: string,
): Promise<void> {
    const since = Date.now()
    try {
        if (queue) await musicSessionSnapshotService.restoresSettled(guildId)
        // A /stop, /leave or kick during the wait already recorded how the
        // session ended: that cause stands.
        const endedMeanwhile = lastSessionEndAt(guildId, sessionEndKey)
        if (endedMeanwhile !== undefined && endedMeanwhile >= since) return
        if (musicWatchdogService.isIntentionalStop(guildId)) return
        const live =
            !!queue &&
            !queue.deleted &&
            (Boolean(queue.currentTrack) || (queue.tracks?.size ?? 0) > 0)
        if (live) return
        if (
            queue &&
            sessionEndKey &&
            !confirmRestartLoss(guildId, sessionEndKey)
        ) {
            return
        }
        const outcome = await recordSessionEnd(
            guildId,
            'restart',
            detail,
            sessionEndKey,
        )

        runWithLogContext({}, () =>
            infoLog({
                message:
                    outcome === 'inserted'
                        ? 'Session ended'
                        : 'Session end diagnostic',
                data: {
                    endReason: 'restart',
                    endDetail: detail,
                    outcome,
                    external: outcome !== 'internal',
                },
            }),
        )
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
