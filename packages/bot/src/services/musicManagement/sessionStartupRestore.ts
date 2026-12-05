import type { CustomClient } from '../../types'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import { errorLog, infoLog, warnLog } from '@lucky/shared/utils'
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
import { applyStoredAutoplayPreference } from '../../functions/music/commands/play/handlers/autoplayPreference'

const STARTUP_MAX_AGE_MS = 30 * 60 * 1_000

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

    for (const guildId of guildIds) {
        // The "new version rolling out" note the old bot posted: edited into
        // a "back" note when the session comes back, deleted otherwise.
        let notice: RestartNoticeLocation | null = null
        let noticeGuild: Guild | undefined
        let restored = false
        let liveQueue: GuildQueue | undefined
        try {
            const guild = client.guilds.cache.get(guildId)
            if (!guild) {
                warnLog({
                    message:
                        'Startup session sweep: guild not in cache, skipping',
                    data: { guildId },
                })
                continue
            }

            const snapshot =
                await musicSessionSnapshotService.getSnapshot(guildId)
            if (!snapshot) continue
            notice = restartNoticeFrom(snapshot.currentTrack)
            noticeGuild = guild

            if (!snapshot.voiceChannelId) {
                warnLog({
                    message:
                        'Startup session sweep: snapshot missing voiceChannelId, skipping',
                    data: { guildId },
                })
                continue
            }

            const ageMs = Date.now() - snapshot.savedAt
            if (ageMs > STARTUP_MAX_AGE_MS) {
                await musicSessionSnapshotService.deleteSnapshot(guildId)
                warnLog({
                    message: 'Startup session sweep: stale snapshot deleted',
                    data: { guildId, ageMs, maxAgeMs: STARTUP_MAX_AGE_MS },
                })
                continue
            }

            const channel = guild.channels.cache.get(snapshot.voiceChannelId)
            if (!channel?.isVoiceBased()) {
                warnLog({
                    message:
                        'Startup session sweep: voice channel not found or not voice-based',
                    data: { guildId, voiceChannelId: snapshot.voiceChannelId },
                })
                continue
            }

            const humansPresent = channel.members.filter(
                (member) => !member.user.bot,
            ).size
            // 24/7 means the bot waits in the call: rejoin an empty channel
            // too, and hold the session the way discord-player does when
            // everyone leaves at runtime (see pauseInEmptyChannel below).
            const stayConnected = await isStayConnected(guildId)
            if (humansPresent === 0 && !stayConnected) {
                infoLog({
                    message:
                        'Startup session sweep: no humans in channel, skipping restore',
                    data: { guildId, voiceChannelId: snapshot.voiceChannelId },
                })
                continue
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
            const queue = client.player.nodes.create(guild, {
                metadata: { channel: panelChannel ?? null, requestedBy: null },
                ...leaveOptionsForStayConnected(stayConnected),
            })
            liveQueue = queue
            // Same as /play: without it the queue runs with repeat mode OFF
            // and stops after the restored track (#3061).
            await applyStoredAutoplayPreference(queue, guildId) // NOSONAR: S9382, guilds restore one at a time and the mode must be set before the restore

            if (!queue.connection) {
                await queue.connect(channel)
            }

            // Registered with the watchdog so a /stop during startup aborts
            // this restore too, including while it waits behind the
            // connection handler's restore for the same guild (#3026).
            const { controller, release } =
                musicWatchdogService.registerRecoveryController(guildId)
            let result: Awaited<
                ReturnType<typeof musicSessionSnapshotService.restoreSnapshot>
            >
            try {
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
            errorLog({
                message:
                    'Startup session sweep: failed to restore snapshot for guild',
                error,
                data: { guildId },
            })
        } finally {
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
