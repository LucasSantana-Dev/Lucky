import { nextTrackTimers } from '../../services/musicManagement/nextTrackTimers'
import {
    noteReplacementRemoval,
    reconcileRemovedTracks,
    observeReplacementStart,
} from './replacementHealth'
import { noteQueueAdd } from './playStageTiming'
import { observeStart } from '../../services/musicManagement/playRequestEvidence'
import { autoplayWantsTracks } from './autoplayToggle'
import { observeVoiceAudio } from './voiceAudioQuality'
import type { Track, GuildQueue, PlayerTriggeredReason } from 'discord-player'
import { rememberFinishedTrack } from '../../utils/music/repeatQueuePrevious'
import { scheduleNextTrackPrewarm } from './nextTrackPrewarm'
import {
    beginPrewarmGeneration,
    invalidatePrewarm,
    recheckPrewarmHead,
} from './prewarmIdentity'
import {
    noteSessionSkip,
    noteSessionTrackStart,
    takeSession,
} from '../../services/musicManagement/activeSessions'
import { holdAtTrackStart } from '../../services/musicManagement/restartDrain'
import { pauseInEmptyChannel } from '../../services/musicManagement/queueLeaveOptions'
import { handOverAtTrackStart } from '../../services/handover/guildHandover'
import { isGuildHandedOut } from '../../services/handover/guildHandoverState'
import { postRestartNotice } from '../../services/musicManagement/restartNotice'
import { startTransitionFade, stopTransitionFade } from './transitionFade'
import { chosenVolume } from './chosenVolume'
import { QueueRepeatMode } from 'discord-player'
import {
    infoLog,
    debugLog,
    errorLog,
    telemetryLog,
    warnLog,
} from '@lucky/shared/utils'
import { addTrackToHistory } from '../../utils/music/duplicateDetection'
import { resolveActualStreamSource } from './streamSourceResolver'
import { replenishQueue } from '../../services/musicManagement/queueOperations'
import { keepRequestsAheadOfAutoplay } from '../../services/musicManagement/queueEditOps'
import { clearAutoplayGuildState } from '../../services/musicRecommendation/autoplay/replenisher'
import { resetAutoplayCount } from '../../utils/music/autoplayManager'
import {
    scheduleNowPlayingRefresh,
    sendNowPlayingEmbed,
} from './nowPlayingDisplay'
import {
    updateLastFmNowPlaying,
    scrobbleCurrentTrackIfLastFm,
} from './lastfmScrobbler'
import { musicWatchdogService } from '../../services/musicManagement/watchdog'
import { musicSessionSnapshotService } from '../../services/musicRecommendation/sessionSnapshots'
import * as voiceStatus from './voiceChannelStatusService'
import {
    scheduleIdleDisconnect,
    clearIdleTimer,
} from '../../services/musicManagement/idleDisconnect'
import {
    armEndLeaveNotice,
    clearLeaveNotice,
    isEndLeave,
} from '../../services/musicManagement/leaveNotice'
import {
    clearSessionEndMark,
    recordSessionEnd,
    resolveSessionEndReason,
    type SessionEndReason,
} from '../../services/musicManagement/sessionEndReason'
import { clearVotes } from '../../services/musicManagement/voteSkipStore'
import {
    dropQueuedAutoplayPicksByArtist,
    listenerIds,
    rejectAutoplayPick,
} from './autoplayRejection'
import {
    isReplenishSuppressed,
    setReplenishSuppressed,
} from '../../services/musicManagement/replenishSuppressionStore'
import { handleQueueExhaustion } from './queueExhaustion'
import { recordRecommendationOutcome } from '../../services/musicRecommendation/recommendationTelemetry'
import { scheduleNextSpotifyPrefetch } from './spotifyPrefetch'
import { resetAutoplayFailureStreak } from './autoplayFailureStreak'
import {
    isCollapsedStream,
    recoverCollapsedRequest,
    takeDisplacedAutoplayPick,
} from './collapsedStream'
import { dropAsmrTracks } from '../../utils/music/asmrFilter'
import {
    getRecentSkipCount,
    noteSessionTrackSource,
    noteTrackEnd,
    takeSessionSources,
    takeSkipStreak,
    isAutoplayTrack,
    isRecommendationAutoplay,
    recordImplicitTrackFeedback,
    logAutoplayOutcomeEval,
    setTrackPlayStart,
    setGuildLastStartedTrack,
    takeGuildLastStartedTrack,
    takeTrackPlayStart,
    resetPausedTime,
    markPaused,
    markResumed,
    getPausedMs,
    guildRecentSkipCounts,
    OUTCOME_ACCEPT_PLAY_RATIO,
    takeResumeMarkers,
    type ResumeMarkers,
} from './autoplayOutcomeTracking'

// A manual skip emits playerSkip and then, once the voice player has played
// its silence padding (~100 ms), playerFinish for the same Track instance.
// The skip path scrobbles and records that play, so it marks the track and
// the finish path leaves it alone instead of writing a second history row and
// a second scrobble (#2652). playerStart clears a mark whose finish never came.
const recordedBySkip = new WeakSet<Track>()

// How far into the track this play resumed after a deploy, so the collapsed
// stream check measures from this process's own start of the stream.
const resumeOffsets = new WeakMap<Track, number>()

type PlayerEvents = {
    events: { on: (event: string, handler: Function) => void }
}
type SetupTrackHandlersParams = {
    player: PlayerEvents
    client: { user?: { id: string } | null }
}

export const setupTrackHandlers = ({
    player,
    client,
}: SetupTrackHandlersParams): void => {
    // A filter change replaces the Opus resource without emitting playerStart.
    // Normal triggers are followed by playerStart and must only be observed there.
    player.events.on(
        'playerTrigger',
        (queue: GuildQueue, track: Track, reason: PlayerTriggeredReason) => {
            if (reason === 'filters' && track) {
                observeVoiceAudio(
                    queue,
                    track,
                    resolveActualStreamSource(track),
                    reason,
                )
            }
        },
    )
    player.events.on('playerStart', async (queue: GuildQueue, track: Track) => {
        const generation = beginPrewarmGeneration(queue)
        // A deploy with a standby ready moves this guild to it now, at the
        // first frames of the new track (guildHandover.ts), before any embed,
        // history or scrobble: the standby plays the track and does those.
        // A session created after the migration started moves here too.
        const handingOver = handOverAtTrackStart(queue)
        // Read once: they describe this play of a restored track only.
        const resume = takeResumeMarkers(track)
        generation.resumed = resume.resumedFromMs > 0 || resume.sessionCounted
        // This playerStart is real even if the standby takes over immediately.
        // Only the owner runs the remaining playback side effects.
        void observeStart(queue.guild.id, track, generation.resumed)
        observeReplacementStart(queue, track, generation.resumed)
        if (handingOver) return
        noteSessionTrackStart(
            queue.guild.id,
            track,
            listenerIds(queue).length,
            Date.now(),
            resume.sessionCounted,
        )
        // A teardown mark nothing consumed must not name this session's end.
        clearSessionEndMark(queue.guild.id)
        clearIdleTimer(queue.guild.id)
        // Music is back: a "left the channel" line from earlier is stale.
        clearLeaveNotice(queue.guild.id)
        clearVotes(queue.guild.id)
        resetAutoplayFailureStreak(queue.guild.id)
        const started = handlePlayerStart(queue, track, client, resume)
        holdForEmptyChannel(queue)
        await started
        // A deploy asked for a restart between songs: hold this session at
        // the start of its new track and save it, so the next bot plays the
        // song from the top (restartDrain.ts).
        if (holdAtTrackStart(queue.guild.id, queue)) {
            // A session that started after the request has no notice yet.
            // Saved after the notice, so the snapshot carries where it is.
            void postRestartNotice(queue).finally(
                () => void musicSessionSnapshotService.saveSnapshot(queue),
            )
        } else {
            // Start the next track's yt-dlp shortly before this one ends, so
            // the song change has no 2 to 3 s gap (nextTrackPrewarm.ts).
            scheduleNextTrackPrewarm(queue, track, generation)
        }
        // After handlePlayerStart: it can replenish an empty autoplay queue,
        // and the prefetch peeks at the next track. Delayed past the start of
        // this track so its yt-dlp search does not compete with the stream
        // that just began. The prefetch never throws.
        scheduleNextSpotifyPrefetch(queue, track)
    })
    player.events.on(
        'playerFinish',
        async (queue: GuildQueue, track: Track) => {
            // Before any await: a repeating queue moves the track to its
            // tail right after this event (Back reads it there).
            rememberFinishedTrack(queue, track)
            await handlePlayerFinish(queue, track)
        },
    )
    player.events.on(
        'playerSkip',
        async (queue: GuildQueue, track: Track, reason?: string) => {
            invalidatePrewarm(queue)
            await handlePlayerSkip(queue, track, reason)
        },
    )
    player.events.on('audioTrackAdd', (queue: GuildQueue, track: Track) => {
        noteQueueAdd(track)
        removeAsmr(queue, [track])
        keepRequestsAheadOfAutoplay(queue)
        recheckPrewarmHead(queue)
        scheduleNowPlayingRefresh(queue)
    })
    player.events.on('audioTracksAdd', (queue: GuildQueue, tracks: Track[]) => {
        if (!Array.isArray(tracks)) return
        noteQueueAdd(tracks[0])
        const dropped = new Set(removeAsmr(queue, tracks))
        keepRequestsAheadOfAutoplay(queue)
        recheckPrewarmHead(queue)
        const first = tracks.find((track) => !dropped.has(track))
        if (first) {
            infoLog({
                message: `Added "${first.title}" to queue in ${queue.guild.name}`,
            })
        }
        scheduleNowPlayingRefresh(queue)
    })
    // The panel shows the pause state and what comes next: keep it current.
    player.events.on('audioTrackRemove', (queue: GuildQueue, track: Track) => {
        noteReplacementRemoval(queue, track)
        recheckPrewarmHead(queue)
        scheduleNowPlayingRefresh(queue)
    })
    player.events.on(
        'audioTracksRemove',
        (queue: GuildQueue, tracks: Track[]) => {
            reconcileRemovedTracks(queue, tracks)
            recheckPrewarmHead(queue)
            scheduleNowPlayingRefresh(queue)
        },
    )
    player.events.on('emptyQueue', (queue: GuildQueue) => {
        invalidatePrewarm(queue)
        scheduleIdleDisconnect(queue)
        // discord-player leaves leaveOnEndCooldown from now unless something
        // plays: remember it so that leave can explain itself (leaveNotice.ts).
        armEndLeaveNotice(queue)
    })
    player.events.on('playerPause', (queue: GuildQueue) => {
        invalidatePrewarm(queue)
        // Both discord-player and startup restore mark the empty hold
        // immediately after setPaused emits this event.
        queueMicrotask(() => {
            for (const timers of nextTrackTimers) timers.pause(queue)
        })
        markPaused(queue.guild.id, Date.now())
        scheduleNowPlayingRefresh(queue)
    })
    player.events.on('playerResume', (queue: GuildQueue) => {
        for (const timers of nextTrackTimers) timers.resume(queue)
        markResumed(queue.guild.id, Date.now())
        scheduleNowPlayingRefresh(queue)
    })
    player.events.on('queueDelete', async (queue: GuildQueue) => {
        invalidatePrewarm(queue)
        for (const timers of nextTrackTimers)
            timers.cancel(queue.guild.id, queue)
        stopTransitionFade(queue.guild.id)
        await handleQueueDelete(queue)
    })
}

// Album, artist, playlist and dashboard adds never pass /play's ASMR check.
function removeAsmr(queue: GuildQueue, tracks: Track[]): Track[] {
    const dropped = dropAsmrTracks(queue, tracks)
    for (const track of dropped) {
        infoLog({
            message: 'Removed an ASMR track from the queue',
            data: { guildId: queue.guild.id, title: track.title },
        })
    }
    return dropped
}

function handleAutoplayCounter(
    queue: GuildQueue,
    isAutoplay: boolean,
    isAutoplayEnabled: boolean,
): void {
    if (!isAutoplay && !isAutoplayEnabled) {
        resetAutoplayCount(queue.guild.id)
        debugLog({
            message: `Reset autoplay counter for guild ${queue.guild.id} - manual track played and autoplay disabled`,
        })
    } else if (!isAutoplay && isAutoplayEnabled) {
        debugLog({
            message: `Manual track played but autoplay is enabled - keeping autoplay counter for radio experience`,
        })
    }
}

async function handleQueueReplenishment(
    queue: GuildQueue,
    track: Track,
): Promise<void> {
    if (queue.repeatMode === QueueRepeatMode.AUTOPLAY) {
        const refill = () =>
            replenishQueue(
                queue,
                undefined,
                () => getRecentSkipCount(queue.guild.id),
                { shouldEnqueue: () => autoplayWantsTracks(queue) },
            )
        if (await refill()) {
            debugLog({
                message: 'Queue replenished after track start',
                data: {
                    trackTitle: track.title,
                    guildId: queue.guild.id,
                    queueSize: queue.tracks.size,
                },
            })
        } else {
            // replenishQueue logs and swallows its own errors, so a failure
            // shows up as false here, never as a throw.
            warnLog({
                message: 'Replenish failed, retrying in 5s',
                data: { guildId: queue.guild.id },
            })
            setTimeout(() => {
                // /clear, /stop or a repeat-mode change in the last 5s means
                // autoplay should stay quiet, so the retry must not refill.
                const guildId = queue.guild.id
                if (
                    queue.repeatMode !== QueueRepeatMode.AUTOPLAY ||
                    isReplenishSuppressed(guildId) ||
                    musicWatchdogService.isIntentionalStop(guildId)
                )
                    return
                void refill().then((ok) => {
                    if (ok) return
                    // errorLog, not warnLog: this is the second consecutive
                    // failure, so autoplay has stopped for this guild and will
                    // not retry again. warn only adds a Sentry breadcrumb,
                    // which is transmitted solely if some later error fires,
                    // so the moment autoplay died was invisible (#1995).
                    errorLog({
                        message:
                            'Replenish retry failed: autoplay stopped for this guild',
                        data: { guildId: queue.guild.id },
                    })
                })
            }, 5000)
        }
    } else {
        debugLog({
            message: 'Autoplay feature disabled, skipping queue replenishment',
        })
    }
}

/**
 * A 24/7 queue must not start a track for an empty channel. After a restart
 * the sweep holds the restored track, but when that one fails to stream the
 * next one starts later with nobody there, and no voice event pauses it: one
 * guild played about 130 tracks to an empty call (2026-12-22).
 *
 * In a microtask: this event fires inside the audio player's own state
 * change, which has to finish before the state changes again.
 */
function holdForEmptyChannel(queue: GuildQueue): void {
    queueMicrotask(() => {
        // A pause someone made meanwhile stays theirs.
        if (!queue.node.isPlaying() || !pauseInEmptyChannel(queue)) return
        infoLog({
            message:
                'Track started in an empty 24/7 channel, holding it paused',
            data: { guildId: queue.guild.id },
        })
    })
}

const handlePlayerStart = async (
    queue: GuildQueue,
    track: Track,
    client: { user?: { id: string } | null },
    resume: ResumeMarkers = { resumedFromMs: 0, sessionCounted: false },
): Promise<void> => {
    try {
        // A track resumed after a deploy started, for this play, when the
        // old bot started it: what that bot played counts here, so the
        // history row, the skip rule and the autoplay outcome see one play.
        setTrackPlayStart(track, Date.now() - resume.resumedFromMs)
        resumeOffsets.set(track, resume.resumedFromMs)
        setGuildLastStartedTrack(queue.guild.id, track)
        recordedBySkip.delete(track)
        resetPausedTime(queue.guild.id)
        const requestedQuery = (
            track.metadata as { requestedQuery?: string } | null
        )?.requestedQuery
        infoLog({
            message: `Started playing "${track.title}" in ${queue.guild.name}`,
            data: requestedQuery ? { requestedQuery } : undefined,
        })
        debugLog({ message: `Track URL: ${track.url}` })
        // Activation telemetry (#2471): the actual audio origin, not the
        // search source track_history.source already records.
        const streamSource = resolveActualStreamSource(track)
        observeVoiceAudio(queue, track, streamSource)
        telemetryLog('track_stream_source', {
            guildId: queue.guild.id,
            source: streamSource,
        })
        if (!resume.sessionCounted) {
            noteSessionTrackSource(queue.guild.id, streamSource === 'youtube')
        }
        // The fade leaves the transformer at its last faded level, so every
        // track starts from the level the listeners chose (default 50).
        const startVolume = chosenVolume(queue.guild.id)
        if (queue.node.volume !== startVolume) queue.node.setVolume(startVolume)
        // After the reset above, which would otherwise overwrite the fade's
        // silent start. A fade failure must not skip the bookkeeping below.
        try {
            startTransitionFade(queue)
        } catch (error) {
            errorLog({ message: 'Error starting transition fade:', error })
        }

        const isAutoplay = isAutoplayTrack(track, client.user?.id)
        if (!isAutoplay) {
            // Explicit new content (e.g. /play) supersedes an earlier
            // /clear's suppression window (#1998) — a suppressed guild only
            // ever starts a non-autoplay track, so this can't clear the
            // flag out from under a real autoplay pick.
            setReplenishSuppressed(queue.guild.id, 0)
        }
        // Before the refill and the embed, and not awaited: a failure in
        // either of those must not keep the channel status stale, and a slow
        // REST call must not delay them. The catch keeps a rejection from
        // reaching the process-wide unhandledRejection handler.
        voiceStatus.setTrackStatus(queue).catch((error: unknown) => {
            errorLog({ message: 'Error setting voice channel status:', error })
        })
        const isAutoplayEnabled = queue.repeatMode === QueueRepeatMode.AUTOPLAY
        handleAutoplayCounter(queue, isAutoplay, isAutoplayEnabled)
        await handleQueueReplenishment(queue, track)

        try {
            await sendNowPlayingEmbed(queue, track, isAutoplay)
        } catch (error) {
            errorLog({ message: 'Error sending now playing message:', error })
        }
        // Not awaited: matching the track to Last.fm's catalog can take a few
        // requests, and the snapshot and watchdog must not wait on them.
        updateLastFmNowPlaying(queue, track).catch((error: unknown) => {
            errorLog({ message: 'Error updating Last.fm now playing:', error })
        })

        await musicSessionSnapshotService.saveSnapshot(queue)
        musicWatchdogService.arm(queue)
    } catch (error) {
        errorLog({ message: 'Error in player start handler:', error })
    }
}

async function replenishIfAutoplay(
    queue: GuildQueue,
    finishedTrack?: Track,
): Promise<void> {
    if (isReplenishSuppressed(queue.guild.id)) {
        debugLog({
            message: 'Autoplay replenish suppressed after explicit stop/clear',
            data: { guildId: queue.guild.id },
        })
        return
    }
    if (queue.repeatMode === QueueRepeatMode.AUTOPLAY) {
        await replenishQueue(
            queue,
            finishedTrack,
            () => getRecentSkipCount(queue.guild.id),
            { shouldEnqueue: () => autoplayWantsTracks(queue) },
        )
    }
}

/**
 * Seconds actually played: wall-clock since playerStart minus the time spent
 * paused. Read it at handler entry, before any await, so the pause total and
 * the clock are sampled at the same instant as the start-time claim.
 */
function playedSeconds(
    startTime: number | undefined,
    guildId: string,
): number | undefined {
    if (startTime === undefined) return undefined
    const now = Date.now()
    const playedMs = now - startTime - getPausedMs(guildId, now)
    return Math.max(0, Math.round(playedMs / 1000))
}

// An autoplay pick of real length (>20s) that ended before
// OUTCOME_ACCEPT_PLAY_RATIO of audio actually played (pauses excluded) was
// rejected by the room. Returns whether it was a rejection.
function recordEarlyAutoplayRejection(
    queue: GuildQueue,
    track: Track | undefined,
    startTime: number | undefined,
    strength: number,
): track is Track {
    if (!track || !startTime || !track.durationMS) return false
    if (track.durationMS <= 20_000 || !isRecommendationAutoplay(track)) {
        return false
    }
    const now = Date.now()
    const playedMs = now - startTime - getPausedMs(queue.guild.id, now)
    if (playedMs / track.durationMS >= OUTCOME_ACCEPT_PLAY_RATIO) return false

    rejectAutoplayPick(queue, track, strength)
    return true
}

async function scrobbleAndRecord(
    queue: GuildQueue,
    track: Track | undefined,
    playDuration: number | undefined,
): Promise<void> {
    const trackToRecord = track ?? queue.currentTrack
    if (!trackToRecord) return
    // Every ending goes through Last.fm's play-time rule: discord-player v7
    // routes some manual skips through playerFinish, so a finish is not
    // proof of a full play. An unknown play time is not judged here; callers
    // that know the stream never started must not call this at all.
    await scrobbleCurrentTrackIfLastFm(queue, trackToRecord, playDuration)
    await addTrackToHistory(trackToRecord, queue.guild.id, { playDuration })
}

/**
 * Feeds the session's skip streak from a finish or a skip. Called before the
 * handler's first await, so a queue deletion that follows reads a streak that
 * already counts this track, and a slow write cannot let an older finish
 * clear a newer skip. The ratio uses the seconds actually played (pauses
 * excluded): a track heard past the accept ratio resets the streak on either
 * path, since a late skip is not a rejection. A track whose stream never
 * started has no played time and is ignored.
 */
function noteEndForSkipStreak(
    guildId: string,
    track: Track | undefined,
    played: number | undefined,
    alreadyCounted = false,
): void {
    // A skip the skip handler already counted is not counted twice.
    if (alreadyCounted || !track?.durationMS || played === undefined) return
    const skipped =
        (played * 1000) / track.durationMS < OUTCOME_ACCEPT_PLAY_RATIO
    if (skipped) noteSessionSkip(guildId)
    noteTrackEnd(guildId, {
        skipped,
        autoplay: isRecommendationAutoplay(track),
    })
}

async function handleCollapsedFinish(
    queue: GuildQueue,
    track: Track,
): Promise<void> {
    if (!isRecommendationAutoplay(track)) {
        void recoverCollapsedRequest(queue, track)
    }
    await handleQueueExhaustion(queue, (q, t) =>
        replenishIfAutoplay(q, t ?? track),
    )
}

const handlePlayerFinish = async (
    queue: GuildQueue,
    track?: Track,
): Promise<void> => {
    try {
        // Claimed before the awaits below: this event ends one play, and the
        // entry has to be taken while nothing else can interleave with it.
        const startTime = track ? takeTrackPlayStart(track) : undefined
        const played = playedSeconds(startTime, queue.guild.id)
        const recordedOnSkip = track ? recordedBySkip.delete(track) : false
        // A stream that died right after it started was never heard: it is
        // not a play, not a skip and not a rejection of an autoplay pick. A
        // requested one is found again and played before the autoplay.
        // Measured from this process's own start of the stream.
        const streamStart =
            startTime === undefined
                ? undefined
                : startTime + (track ? (resumeOffsets.get(track) ?? 0) : 0)
        if (!recordedOnSkip && isCollapsedStream(track, streamStart)) {
            await handleCollapsedFinish(queue, track)
            return
        }
        noteEndForSkipStreak(queue.guild.id, track, played, recordedOnSkip)

        // A finish for a track with no play-start entry is not a play: its
        // stream never started (discord-player's #throw emits playerFinish
        // with the failed track after an ERR_NO_STREAM skip when nothing is
        // queued next). Recording or scrobbling it would log a song nobody
        // heard. The autoplay and queue-exhaustion handling below still runs.
        const neverStarted = track !== undefined && startTime === undefined

        // discord-player v7 routes some manual skips through playerFinish.
        if (recordEarlyAutoplayRejection(queue, track, startTime, 1)) {
            dropQueuedAutoplayPicksByArtist(queue, track)
        }

        if (!recordedOnSkip && !neverStarted) {
            await scrobbleAndRecord(queue, track, played)
        }

        if (track) {
            if (isRecommendationAutoplay(track)) {
                logAutoplayOutcomeEval('finish', queue, track, startTime)
            }
            if (startTime && track.durationMS) {
                const completionRatio =
                    (Date.now() - startTime) / track.durationMS
                if (completionRatio > 0.8) {
                    await recordImplicitTrackFeedback(track, 'implicit_like')
                    guildRecentSkipCounts.delete(queue.guild.id)
                }
                // Record the autoplay recommendation outcome. playerFinish fires
                // for BOTH a natural end (high completion) and an early
                // termination — including manual skips that route through
                // 'playerFinish' rather than 'playerSkip' in discord-player v7.
                // Classify by completion (mirror of the skip path): >30% played
                // = accepted, ≤30% = rejected. Previously a ≤30% finish recorded
                // nothing, so real skips were lost as 'pending' (issue #1275).
                if (isRecommendationAutoplay(track)) {
                    await recordRecommendationOutcome({
                        guildId: queue.guild.id,
                        trackId: track.id,
                        // < threshold = rejected (same condition as the skip
                        // path, so the 30% boundary classifies identically).
                        outcome:
                            completionRatio < OUTCOME_ACCEPT_PLAY_RATIO
                                ? 'rejected'
                                : 'accepted',
                    })
                }
            }
        }

        await handleQueueExhaustion(queue, (q, t) =>
            replenishIfAutoplay(q, t ?? track),
        )
    } catch (error) {
        errorLog({ message: 'Error in playerFinish event:', error })
    }
}

/**
 * One line per session end, read in aggregate: how many tracks were skipped
 * back to back right before it ended ("skipped N in a row, then left"), and
 * whether the session ran with no YouTube audio. `withoutYoutube` is only
 * present for a session that started at least one track.
 */
function logSessionEnd(queue: GuildQueue): SessionEndReason {
    const guildId = queue.guild.id
    const streak = takeSkipStreak(guildId)
    const sources = takeSessionSources(guildId)
    const session = takeSession(guildId)
    const listeners = listenerIds(queue).length
    const endReason = resolveSessionEndReason(guildId, {
        endLeave: isEndLeave(queue),
        autoplay: queue.repeatMode === QueueRepeatMode.AUTOPLAY,
        emptyLeave: queue.options?.leaveOnEmpty === true && listeners === 0,
    })
    // A queue that never started a track (a failed connect, a resume that
    // found nothing) is not a session anyone heard: logged, not recorded.
    if (session) recordSessionEnd(guildId, endReason)
    infoLog({
        message: 'Session ended',
        data: {
            guildId,
            guildName: queue.guild.name,
            endReason,
            ...(session ?? {}),
            skipsBeforeEnd: streak.skips,
            autoplaySkipsBeforeEnd: streak.autoplaySkips,
            listeners,
            tracks: sources.tracks,
            youtubeTracks: sources.youtubeTracks,
            ...(sources.tracks > 0
                ? { withoutYoutube: sources.youtubeTracks === 0 }
                : {}),
        },
    })
    return endReason
}

// Ends a person asked for. The others (a failed recovery, the idle timeout)
// say nothing about the song that was on.
const ENDED_BY_A_PERSON: ReadonlySet<SessionEndReason> = new Set([
    'stop',
    'stop_web',
    'leave',
])

/**
 * Records the play that a queue deletion cut short.
 *
 * GuildQueue.emit() returns early once the queue is deleted, so the
 * playerFinish that /stop, /leave, a voice disconnect, the empty-channel leave
 * and the idle disconnect would otherwise cause is swallowed, and the track
 * was never written to track_history. delete() emits queueDelete itself,
 * after the node manager has already stopped the voice player, so the audio
 * resource is gone and queue.currentTrack is null here. The interrupted track
 * is therefore the guild's last started track.
 *
 * The play-start entry is what keeps this exclusive with the other paths:
 * playerFinish and playerSkip each consume exactly one entry per play, so a
 * track that already finished or was skipped has none left and is ignored, as
 * is a stream that never started (no playerStart, no entry).
 */
const handleQueueDelete = async (queue: GuildQueue): Promise<void> => {
    // A /stop or disconnect ends the session; its failures must not count
    // against the next one.
    resetAutoplayFailureStreak(queue.guild.id)
    // An idle-disconnect timer armed for this session would otherwise fire
    // against whatever new session starts before playerStart clears it.
    clearIdleTimer(queue.guild.id)
    // Refill counter and mood cache belong to the session that just ended
    // (#3280); /leave and the idle disconnect both land here via delete().
    void clearAutoplayGuildState(queue.guild.id)
    if (
        isGuildHandedOut(queue.guild.id) ||
        musicSessionSnapshotService.isLeftForNextBot(queue.guild.id)
    ) {
        // Handed to the standby (deploy), or torn down by this process's
        // own shutdown after it saved the session: the session goes on in
        // the next bot, which carries its tally over (sessionTally.ts). Not
        // an end, and the track it was on was not stopped by anyone, so no
        // "Session ended" and no history row for it here.
        takeGuildLastStartedTrack(queue.guild.id)
        if (queue.currentTrack) takeTrackPlayStart(queue.currentTrack)
        infoLog({
            message: isGuildHandedOut(queue.guild.id)
                ? 'Session handed over to the standby'
                : 'Session left for the next bot (shutdown)',
            data: { guildId: queue.guild.id },
        })
        return
    }
    const endReason = logSessionEnd(queue)
    try {
        const lastStarted = takeGuildLastStartedTrack(queue.guild.id)
        const track = queue.currentTrack ?? lastStarted
        // Claimed before the awaits below, like the finish and skip paths.
        const startTime = track ? takeTrackPlayStart(track) : undefined
        if (!track || startTime === undefined) return
        const played = playedSeconds(startTime, queue.guild.id)
        // A stop early in an autoplay pick is a mild rejection; a late stop
        // just ends the session, and the panel can stop an empty call.
        if (ENDED_BY_A_PERSON.has(endReason) && listenerIds(queue).length > 0) {
            recordEarlyAutoplayRejection(queue, track, startTime, 0.5)
        }

        debugLog({
            message: 'Queue deleted mid-track, recording the interrupted play',
            data: { guildId: queue.guild.id, title: track.title },
        })
        await scrobbleAndRecord(queue, track, played)
    } catch (error) {
        errorLog({ message: 'Error in queueDelete event:', error })
    }
}

const handlePlayerSkip = async (
    queue: GuildQueue,
    track?: Track,
    reason?: string,
): Promise<void> => {
    try {
        // Claimed before the awaits below, for the same reason as in
        // handlePlayerFinish.
        const startTime = track ? takeTrackPlayStart(track) : undefined
        // Set aside for a recovered request (collapsedStream.ts): nobody
        // skipped it, and it plays again right after the request.
        if (takeDisplacedAutoplayPick(track)) return
        const played = playedSeconds(startTime, queue.guild.id)
        if (reason !== 'ERR_NO_STREAM') {
            noteEndForSkipStreak(queue.guild.id, track, played)
        }

        infoLog({
            message: 'Track skipped',
            data: {
                guildId: queue.guild.id,
                skippedTrack: track?.title ?? 'unknown',
                skippedUrl: track?.url ?? '',
                queueSizeAfter: queue.tracks.size,
                currentTrack: queue.currentTrack?.title ?? 'none',
            },
        })
        // Before the awaited writes below, so a refill that runs meanwhile
        // already sees the rejection.
        if (recordEarlyAutoplayRejection(queue, track, startTime, 1)) {
            dropQueuedAutoplayPicksByArtist(queue, track)
        }

        // ERR_NO_STREAM: the stream never started, so there is no play to
        // record or scrobble, and no playerFinish follows.
        if (reason !== 'ERR_NO_STREAM') {
            if (track) {
                recordedBySkip.add(track)
                await addTrackToHistory(track, queue.guild.id, {
                    skipped: true,
                    playDuration: played,
                })
            }
            await scrobbleCurrentTrackIfLastFm(queue, track, played)
        }

        if (track) await recordSkipOutcome(queue, track, startTime)

        await handleQueueExhaustion(queue, (q, t) =>
            replenishIfAutoplay(q, t ?? track),
        )
    } catch (error) {
        errorLog({ message: 'Error in playerSkip event:', error })
    }
}

async function recordSkipOutcome(
    queue: GuildQueue,
    track: Track,
    startTime: number | undefined,
): Promise<void> {
    if (isRecommendationAutoplay(track)) {
        logAutoplayOutcomeEval('skip', queue, track, startTime)
    }
    if (!startTime || !track.durationMS) return
    const skipRatio = (Date.now() - startTime) / track.durationMS
    // Implicit-dislike noise filter: only for tracks long enough that
    // an early-skip ratio is meaningful (>20s).
    if (track.durationMS > 20_000 && skipRatio < OUTCOME_ACCEPT_PLAY_RATIO) {
        await recordImplicitTrackFeedback(track, 'implicit_dislike')
        const current = guildRecentSkipCounts.get(queue.guild.id) ?? 0
        guildRecentSkipCounts.set(queue.guild.id, current + 1)
    }
    // Record the autoplay recommendation outcome on skip, duration-agnostic,
    // consistent with the playerFinish path: a skip before 30% played is a
    // rejection (mirror of the accept threshold). Skips after 30% are
    // ambiguous (a meaningful chunk was heard) and left unrecorded.
    // Previously only sub-5s skips counted, so the common "heard ~15s, wrong,
    // skip" rejection was lost (#1275).
    if (
        isRecommendationAutoplay(track) &&
        skipRatio < OUTCOME_ACCEPT_PLAY_RATIO
    ) {
        await recordRecommendationOutcome({
            guildId: queue.guild.id,
            trackId: track.id,
            outcome: 'rejected',
        })
    }
}
