import {
    endLeaveReason,
    markSessionEnd,
} from '../../services/musicManagement/sessionEndReason'
import type { GuildQueue } from 'discord-player'
import type { Client, VoiceState } from 'discord.js'
import { ChannelType } from 'discord.js'
import { infoLog, debugLog, warnLog, errorLog } from '@lucky/shared/utils'
import {
    createErrorEmbed,
    createWarningEmbed,
} from '../../utils/general/embeds'
import {
    ensureStageSpeaker,
    type StageSpeakerOutcome,
} from '../../services/musicManagement/stageSpeaker'
import type { CustomClient } from '../../types'
import * as voiceStatus from './voiceChannelStatusService'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import { musicWatchdogService } from '../../services/musicManagement/watchdog'
import { musicSessionSnapshotService } from '../../services/musicRecommendation/sessionSnapshots'
import {
    replenishQueue,
    waitForReplenish,
} from '../../services/musicManagement/queueOperations'
import { isReplenishSuppressed } from '../../services/musicManagement/replenishSuppressionStore'
import type { QueueMetadata } from '../../types/QueueMetadata'
import { sessionRestoreTotal } from '../../utils/monitoring/prometheus'
import { resolveGuildQueue } from '../../services/musicManagement/queueResolver'
import { offerSessionResume } from './sessionResume'
import { scopeVoiceStateLogs } from './queueLogContext'
import { collaborativePlaylistService } from '../../services/musicRecommendation/collaborativePlaylist'
import { getAllHistoryTracks } from '../../utils/music/historyTracks'
import { getRecentSkipCount } from './autoplayOutcomeTracking'
import {
    guildReceivedAt,
    guildReceiving,
    ownsGuild,
} from '../../services/handover/guildHandoverState'
import { isStandby } from '../../services/handover/handoverState'
import {
    disarmEndLeaveNotice,
    isEmptyLeave,
    isEndLeave,
    postLeaveNotice,
} from '../../services/musicManagement/leaveNotice'

/** How long after a standby received a guild a leave there is the old bot's. */
export const RECEIVE_LEAVE_GRACE_MS = 15_000

function isHandoverLeave(
    guildId: string | undefined,
    now = Date.now(),
): boolean {
    if (!guildId) return false
    if (!ownsGuild(guildId)) return true
    if (!isStandby()) return false
    if (guildReceiving(guildId)) return true
    const at = guildReceivedAt(guildId)
    return at !== undefined && now - at < RECEIVE_LEAVE_GRACE_MS
}

export const setupVoiceKickDetection = (client: Client): void => {
    client.on(
        'voiceStateUpdate',
        scopeVoiceStateLogs(
            async (oldState: VoiceState, newState: VoiceState) => {
                if (newState.member?.id !== client.user?.id) return
                const wasInChannel = Boolean(oldState.channelId)
                const nowDisconnected = !newState.channelId
                // Per-guild deploy handover: a leave in a guild this process
                // does not play, or the old bot's session leaving a guild
                // this standby just received, is the handover's, not a kick.
                // Deleting the snapshot or the queue here would lose the
                // session the standby is restoring.
                if (isHandoverLeave(oldState.guild?.id)) return
                if (wasInChannel && nowDisconnected && oldState.guild) {
                    musicWatchdogService.markIntentionalStop(oldState.guild.id)
                    // A kick ends the session: drop the queue too, like /leave does.
                    // Left alive, the next /play reused it and the kicked session's
                    // requests and autoplay picks kept playing (prod 2026-11-15).
                    // Lookup only (never creates), through every store /play uses.
                    // Runs before the await below, so a /play landing meanwhile
                    // cannot have its fresh session torn down.
                    const { queue } = resolveGuildQueue(
                        client as CustomClient,
                        oldState.guild.id,
                    )
                    // discord-player's leaveOnEnd timer only disconnects:
                    // its queue is deleted here too, so read that leave
                    // before disarming it. Anything else is a kick.
                    const endLeave = queue ? isEndLeave(queue) : false
                    disarmEndLeaveNotice(oldState.guild.id)
                    if (queue && !queue.deleted) {
                        markSessionEnd(
                            oldState.guild.id,
                            endLeaveReason(endLeave, queue.repeatMode),
                        )
                        queue.delete()
                    }
                    // Same per-session state /leave and idle disconnect drop.
                    collaborativePlaylistService.clearGuildState(
                        oldState.guild.id,
                    )
                    // Without this, the intentional-stop flag auto-clears after the
                    // watchdog timeout (by design, so it doesn't block a future
                    // session) while the snapshot from the disconnected session
                    // survives — the orphan-session monitor then rejoins and replays
                    // it as if the disconnect never happened.
                    await musicSessionSnapshotService.deleteSnapshot(
                        oldState.guild.id,
                    )
                    infoLog({
                        message: `Bot was disconnected from voice in ${oldState.guild.name} — marked intentional`,
                    })
                }
            },
        ),
    )
}

const STAGE_NOTICES: Partial<
    Record<StageSpeakerOutcome, { title: string; body: string }>
> = {
    requested: {
        title: '🙋 Waiting for stage approval',
        body: "I joined the stage but Discord keeps bots in the audience, so nobody can hear me yet. I've raised my hand — a moderator needs to invite me to speak.",
    },
    blocked: {
        title: "🔇 I can't speak on this stage",
        body: 'I need **Request to Speak** (or **Mute Members**) on this stage channel. Grant either one and start playback again, or use a normal voice channel instead.',
    },
    failed: {
        title: "🔇 I couldn't get on stage",
        body: 'Discord rejected my request to speak on this stage. Try inviting me to speak manually, or use a normal voice channel instead.',
    },
}

async function notifyStageOutcome(
    queue: GuildQueue | undefined,
    outcome: StageSpeakerOutcome,
): Promise<void> {
    const notice = STAGE_NOTICES[outcome]
    if (!notice) return

    const channel = (queue?.metadata as QueueMetadata | undefined)?.channel
    if (!channel) {
        // Session restore builds queues with `metadata: { channel: null }`, so
        // there is nobody to tell. Log it rather than drop it: silent is the
        // exact failure mode this whole handler exists to end.
        warnLog({
            message: `Cannot explain stage outcome "${outcome}" in ${queue?.guild.name ?? 'unknown guild'}: queue has no text channel`,
            data: { guildId: queue?.guild.id, outcome },
        })
        return
    }

    const embed =
        outcome === 'requested'
            ? createWarningEmbed(notice.title, notice.body)
            : createErrorEmbed(notice.title, notice.body)

    try {
        await channel.send({ embeds: [embed] })
    } catch (error) {
        debugLog({
            message: 'Failed to notify channel about stage speaker outcome',
            error,
            data: { guildId: queue?.guild.id, outcome },
        })
    }
}

/**
 * Keep the bot audible on stage channels.
 *
 * Connecting to a `GuildStageVoice` channel succeeds and streams audio while
 * the bot sits suppressed in the audience — no error, no log, no sound. This
 * listener is the fix, and it hangs off `voiceStateUpdate` rather than the
 * player's `connection` event for two reasons: the voice state is fresh by
 * construction (no race against the gateway populating `members.me.voice`),
 * and it also catches a moderator revoking speaker mid-session, which the
 * connect path never sees.
 */
// Guilds whose queue THIS handler paused because the bot could not speak.
// Without it, approval would resume a queue a user had paused with /pause, and
// a bot moved off a stage while still suppressed would stay paused forever.
const stagePaused = new Set<string>()

/** Test seam: the set is module state and each test needs a clean one. */
export const __resetStagePausedForTests = (): void => {
    stagePaused.clear()
}

function resumeIfStagePaused(guildId: string, queue?: GuildQueue): boolean {
    if (!stagePaused.delete(guildId)) return false
    if (queue?.node.isPaused()) queue.node.resume()
    return true
}

/**
 * The bot's own voice state, in a guild this process plays. During a
 * per-guild deploy handover each guild is kept on stage by the bot that
 * plays it: the old bot the guilds it kept, the standby those it received.
 */
function isOwnLiveVoiceState(client: CustomClient, state: VoiceState): boolean {
    if (state.member?.id !== client.user?.id) return false
    return ownsGuild(state.guild?.id)
}

export const setupStageSpeaker = (client: CustomClient): void => {
    client.on(
        'voiceStateUpdate',
        scopeVoiceStateLogs(
            async (oldState: VoiceState, newState: VoiceState) => {
                if (!isOwnLiveVoiceState(client, newState)) return

                const guildId = newState.guild.id
                const queue = client.player.nodes.get(guildId) ?? undefined

                if (newState.channel?.type !== ChannelType.GuildStageVoice) {
                    // Moved off the stage (or disconnected) while we were holding
                    // playback. Nothing suppresses us here, so let it play.
                    if (resumeIfStagePaused(guildId, queue)) {
                        infoLog({
                            message: `Left the stage in ${newState.guild.name} — resuming held playback`,
                        })
                    }
                    return
                }

                // Our own setRequestToSpeak echoes back as a voiceStateUpdate with
                // the channel and the suppress flag both unchanged. Acting on that
                // echo would ask again, and again, forever.
                const movedChannel = oldState.channelId !== newState.channelId
                const suppressFlipped = oldState.suppress !== newState.suppress
                if (!movedChannel && !suppressFlipped) return

                if (!newState.suppress) {
                    if (resumeIfStagePaused(guildId, queue)) {
                        infoLog({
                            message: `Granted speaker on stage in ${newState.guild.name} — resuming`,
                        })
                    }
                    return
                }

                const outcome = await ensureStageSpeaker(newState)
                infoLog({
                    message: `Stage speaker attempt in ${newState.guild.name}: ${outcome}`,
                })

                // Hold playback whenever the bot is not going to be heard, without
                // asking whether a track has started. Gating on isPlaying() missed
                // the join case entirely, because at join time playback has not
                // begun yet and the first track then drained into a muted channel.
                // Recording the pause is what makes it ours to undo: a queue the
                // user paused is never in this set, so approval never resumes it.
                if (
                    outcome !== 'unsuppressed' &&
                    queue &&
                    !queue.node.isPaused()
                ) {
                    queue.node.pause()
                    stagePaused.add(guildId)
                }

                await notifyStageOutcome(queue, outcome)
            },
        ),
    )
}

// Delay before the one retry of a failed empty-queue refill, as the
// playerStart refill does in trackEventHandlers.
export const EMPTY_QUEUE_REFILL_RETRY_MS = 5_000

/** False once a /stop or /clear asked autoplay to stay quiet. */
function autoplayMayContinue(queue: GuildQueue): boolean {
    const guildId = queue.guild.id
    return (
        // A /repeat off can land while a refill searches.
        queue.repeatMode === 3 &&
        !musicWatchdogService.isIntentionalStop(guildId) &&
        !isReplenishSuppressed(guildId)
    )
}

async function restartPlaybackIfIdle(queue: GuildQueue): Promise<void> {
    const guildId = queue.guild.id
    // Rechecked here: a /stop or /clear can land while a refill searches.
    if (queue.node.isPlaying() || !autoplayMayContinue(queue)) return
    try {
        await queue.node.play()
    } catch (error) {
        errorLog({
            message: 'Failed to restart playback after late refill',
            error,
            data: { guildId },
        })
    }
}

/**
 * The skip and finish handlers await their history and feedback writes
 * before they refill, so in a skip burst their refill may not have started
 * when the queue ends and there is nothing to wait for. Marking a stop then
 * made those handlers bail out, and the session sat silent until
 * leave-on-end. Refill from the last song instead, then play, or mark the
 * stop when it found nothing. Nothing else retries this refill, so a failed
 * one (error or deadline) is retried once here before giving up.
 */
async function refillFromLastPlayed(
    queue: GuildQueue,
    retryOnFailure = true,
): Promise<void> {
    const guildId = queue.guild.id
    const lastPlayed = getAllHistoryTracks(queue)[0]
    if (!lastPlayed || !autoplayMayContinue(queue)) {
        musicWatchdogService.markIntentionalStop(guildId)
        return
    }
    const succeeded = await replenishQueue(
        queue,
        lastPlayed,
        () => getRecentSkipCount(guildId),
        { shouldEnqueue: () => autoplayMayContinue(queue) },
    )
    if (queue.tracks.size > 0) {
        await restartPlaybackIfIdle(queue)
        return
    }
    if (succeeded) {
        musicWatchdogService.markIntentionalStop(guildId)
        return
    }
    if (retryOnFailure) {
        setTimeout(() => {
            if (!autoplayMayContinue(queue)) return
            void refillFromLastPlayed(queue, false)
        }, EMPTY_QUEUE_REFILL_RETRY_MS)
        return
    }
    errorLog({
        message:
            'Empty-queue refill retry failed: autoplay stopped for this guild',
        data: { guildId },
    })
}

export const setupLifecycleHandlers = (player: {
    events: { on: (event: string, handler: Function) => void }
}): void => {
    player.events.on('debug', (queue: GuildQueue, message: string) => {
        debugLog({
            message: `Player debug from ${queue.guild.name}: ${message}`,
        })
    })

    player.events.on('connection', async (queue: GuildQueue) => {
        infoLog({
            message: `Created connection to voice channel in ${queue.guild.name}`,
        })

        if (queue.connection) {
            debugLog({
                message: 'Voice connection details',
                data: {
                    state: queue.connection.state?.status,
                    joinConfig: queue.connection.joinConfig,
                    ready: queue.connection.state?.status === 'ready',
                },
            })
        }

        // Capture the flag state before the restore block so we only clear flags
        // from the previous session, not ones set during the async restore window.
        const wasStoppedBeforeRestore = musicWatchdogService.isIntentionalStop(
            queue.guild.id,
        )

        if (
            ENVIRONMENT_CONFIG.MUSIC.SESSION_RESTORE_ENABLED &&
            !musicWatchdogService.isIntentionalStop(queue.guild.id)
        ) {
            const metadata = queue.metadata as QueueMetadata | undefined
            // Abort the restore if the deadline wins the race, so a slow restore
            // can't keep enqueueing tracks after we've moved on with an empty
            // queue. Registered with the watchdog (not a private
            // AbortController) so a stop landing during THIS restore is also
            // observed here, the same way it is for the watchdog's own
            // orphan-session restore — otherwise a stop could abort that one
            // while this one, unregistered, keeps going and resumes
            // playback (see #2335).
            const {
                controller: restoreController,
                release: releaseRestoreController,
            } = musicWatchdogService.registerRecoveryController(queue.guild.id)
            let deadlineHit = false
            const restoreDeadline = new Promise<never>((_, reject) =>
                setTimeout(() => {
                    deadlineHit = true
                    reject(
                        new Error(
                            `Session restore timed out in ${queue.guild.name}`,
                        ),
                    )
                }, 2000),
            )
            const restore = musicSessionSnapshotService.restoreSnapshot(
                queue,
                metadata?.requestedBy ?? undefined,
                { signal: restoreController.signal },
            )

            try {
                const result = await Promise.race([restore, restoreDeadline])
                sessionRestoreTotal.inc({
                    outcome: result.restoredCount > 0 ? 'restored' : 'empty',
                })
            } catch (error) {
                // Cancel the still-running restore so it stops before enqueuing more.
                restoreController.abort()
                if (deadlineHit) {
                    // The abort is only honoured before play(), which then waits
                    // on the stream bridge for seconds, so a slow restore usually
                    // still completes. Do not call it a failure; report how it
                    // ends (#3076).
                    infoLog({
                        message:
                            'Snapshot restore still running past the deadline, not waiting for it',
                        data: { guildId: queue.guild.id },
                    })
                    void restore.then(
                        (result) => {
                            sessionRestoreTotal.inc({
                                outcome:
                                    result.restoredCount > 0
                                        ? 'late_restored'
                                        : 'late_empty',
                            })
                            infoLog({
                                message:
                                    'Snapshot restore finished after the deadline',
                                data: {
                                    guildId: queue.guild.id,
                                    restoredCount: result.restoredCount,
                                    // The deadline already aborted this restore, so a
                                    // count of 0 can be a rollback, not an empty snapshot.
                                    aborted: restoreController.signal.aborted,
                                },
                            })
                        },
                        (restoreError: unknown) => {
                            sessionRestoreTotal.inc({ outcome: 'late_failed' })
                            infoLog({
                                message:
                                    'Snapshot restore failed after the deadline',
                                data: {
                                    guildId: queue.guild.id,
                                    error:
                                        restoreError instanceof Error
                                            ? restoreError.message
                                            : String(restoreError),
                                },
                            })
                        },
                    )
                } else {
                    sessionRestoreTotal.inc({ outcome: 'failed' })
                    infoLog({
                        message: `Snapshot restore failed, continuing with empty queue`,
                        data: {
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                        },
                    })
                }
            } finally {
                releaseRestoreController()
            }
        }

        musicWatchdogService.arm(queue)

        if (wasStoppedBeforeRestore) {
            // This connection is a new, distinct session arming now — any
            // intentional-stop flag from before the restore started belongs to
            // a previous session and must not mask this session's own
            // disconnect/snapshot handling.
            musicWatchdogService.clearIntentionalStop(queue.guild.id)
        }
    })

    player.events.on('connectionDestroyed', async (queue: GuildQueue) => {
        infoLog({
            message: `Destroyed connection to voice channel in ${queue.guild.name}`,
        })

        // discord-player's leaveOnEnd timer (5 min after the queue ran dry)
        // ends here. Say why, so the leave does not look like a crash.
        // A command, a kick or the idle timeout tears down sooner and is not
        // recognised as this leave (leaveNotice.ts).
        if (isEndLeave(queue)) void postLeaveNotice(queue, 'end')
        await voiceStatus.clearStatus(queue)
        // Queue was explicitly deleted — never attempt recovery here. An
        // intentional /stop already deleted the snapshot; re-saving it here
        // unconditionally resurrected it, which the orphan-session monitor
        // later restored as if it were an accidental disconnect (#2241).
        if (!musicWatchdogService.isIntentionalStop(queue.guild.id)) {
            await musicSessionSnapshotService.saveSnapshot(queue)
        }
    })

    player.events.on('emptyChannel', async (queue: GuildQueue) => {
        infoLog({ message: `Channel is empty in ${queue.guild.name}` })
        // discord-player deletes the queue right before this event when
        // leaveOnEmpty is on (off in 24/7 mode): that is a leave to explain.
        const left = isEmptyLeave(queue)
        if (left) void postLeaveNotice(queue, 'empty')
        await voiceStatus.clearStatus(queue)
        if (!musicWatchdogService.isIntentionalStop(queue.guild.id)) {
            const snapshot =
                await musicSessionSnapshotService.saveSnapshot(queue)
            // saveSnapshot returns null when there was nothing to save, so a
            // snapshot here always holds at least one track. In 24/7 mode the
            // session is only paused and resumes by itself: the button would
            // replace the controls of a live panel and answer every click
            // with "already playing".
            if (snapshot && left) await offerSessionResume(queue)
        }
        musicWatchdogService.clear(queue.guild.id)
    })

    player.events.on('emptyQueue', async (queue: GuildQueue) => {
        const isAutoplayEnabled = queue.repeatMode === 3
        const guildId = queue.guild.id
        if (
            isAutoplayEnabled &&
            queue.currentTrack &&
            !musicWatchdogService.isIntentionalStop(guildId) &&
            !isReplenishSuppressed(guildId)
        ) {
            await replenishQueue(queue)
        } else if (!isAutoplayEnabled) {
            musicWatchdogService.markIntentionalStop(guildId)
        } else if (!queue.currentTrack) {
            // A refill started on playerStart can still be running when the
            // last track ends. Marking a stop here would block exhaustion
            // recovery and the watchdog, and the late tracks would sit
            // unplayed (#2932). Wait for it first.
            const inFlightSucceeded = await waitForReplenish(guildId)
            if (queue.tracks.size > 0) {
                await restartPlaybackIfIdle(queue)
            } else if (inFlightSucceeded) {
                await refillFromLastPlayed(queue)
            }
            // else: the playerStart refill failed and scheduled its own retry
            // (handleQueueReplenishment); a stop mark would make it bail out.
        }
        // else: autoplay would apply but is suppressed/intentional-stop —
        // leave the queue empty without forcing markIntentionalStop; the
        // guarded playerFinish/playerSkip path (queueExhaustion.ts) already
        // owns "nothing left to play" cleanup for that case.
    })

    player.events.on('disconnect', async (queue: GuildQueue) => {
        infoLog({
            message: `Disconnected from voice channel in ${queue.guild.name}`,
        })

        await voiceStatus.clearStatus(queue)
        if (!musicWatchdogService.isIntentionalStop(queue.guild.id)) {
            await musicSessionSnapshotService.saveSnapshot(queue)
            await musicWatchdogService.checkAndRecover(queue)
        }
    })
}
