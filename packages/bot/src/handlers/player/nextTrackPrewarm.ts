import type { Readable } from 'node:stream'
import { infoLog } from '@lucky/shared/utils'
import { isHost } from '../../utils/general/urlHost'
import { streamViaYtDlp } from './ytdlpProcess'
import { getSpotifySource, isNegativeEntry } from './spotifySourceCache'
import { youtubeWatchUrl } from './youtubeSearchMatcher'
import {
    prewarmDuration,
    isRequestedPlaylistTrack,
    sameRequestedPlaylist,
    type PrewarmTrack,
} from './prewarmDuration'
import {
    PREWARM_LEAD_MS,
    PREWARM_MAX_AGE_MS,
    recordPrewarmSimulation,
} from './prewarmSimulation'
import {
    capturePrewarmTarget,
    classifyPrewarmIdentity,
    revalidatePrewarmTarget,
    type PrewarmGeneration,
    type PrewarmOccurrence,
    type PrewarmConsumer,
} from './prewarmIdentity'

export { PREWARM_LEAD_MS, PREWARM_MAX_AGE_MS } from './prewarmSimulation'

/**
 * Start the next track's yt-dlp before the current one ends (2026-11-29).
 *
 * yt-dlp takes 2.3 s (p50, 3.1 s p90, n=2691 plain attempts in 7 days) to
 * start a stream, and the player only asks for the next stream once the
 * current track has finished, so every song change was 2 to 3 s of silence.
 * PREWARM_LEAD_MS before the end of the current track, the next track's
 * yt-dlp is spawned and its stream kept; the bridge takes it when the player
 * asks for that URL.
 *
 * A prewarmed stream nobody takes (a skip, a reorder, /stop) is dropped by
 * ytdlpProcess itself: an unread stream is destroyed and its yt-dlp killed
 * after YTDLP_UNREAD_STREAM_GRACE_MS (30 s). The entry here also expires
 * sooner than that, so a stale stream is never handed out.
 */
//
// 15 s, not 10 s (14/12): on 2.110.0 the next track started only ~2.5 to
// 7 s after a 10 s prewarm fired (the song ends before its listed length),
// so 1 in 4 starts still waited on yt-dlp (waitedMs p75 545 ms, p95 1.8 s,
// n=29). 15 s leaves ~8 to 12 s for a ~2.4 s yt-dlp start and stays well
// under PREWARM_MAX_AGE_MS.

type SampleContext = {
    occurrence: PrewarmOccurrence
    durationSource: 'track' | 'spotify-metadata'
    expected?: PlaylistExpectation
    delayMs?: number
    durationMs?: number
}
type Entry = {
    url: string
    at: number
    stream: Promise<Readable>
    context?: SampleContext
}

const prewarmed = new Map<string, Entry>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()

type PrewarmQueue = {
    guild: { id: string }
    tracks: { at(index: number): PrewarmTrack | undefined }
    deleted?: boolean
}

type PlaylistExpectation = {
    track: WeakRef<PrewarmTrack>
    playlist: WeakRef<object>
    durationSource: SampleContext['durationSource'] | 'unknown'
}
let expectations = new WeakMap<PrewarmQueue, PlaylistExpectation>()

function matchesExpectation(
    expected: PlaylistExpectation,
    track: object | undefined,
): boolean {
    const original = expected.track.deref()
    return (
        !!original &&
        original === track &&
        expected.playlist.deref() === original.playlist &&
        isRequestedPlaylistTrack(original)
    )
}

function nextPlaylistCandidate(
    queue: PrewarmQueue,
    current: PrewarmTrack,
): PrewarmTrack | undefined {
    if (!isRequestedPlaylistTrack(current)) return
    return queue.tracks.at?.(0)
}

// Only the next observed start resolves an expectation. A stop without
// another start cannot distinguish voluntary departure from a failed stream.
function observePlaylistStart(
    queue: PrewarmQueue,
    current: PrewarmTrack,
    next: PrewarmTrack | undefined,
    durationSource: PlaylistExpectation['durationSource'],
): void {
    const expected = expectations.get(queue)
    if (expected) {
        expectations.delete(queue)
        const continued = matchesExpectation(expected, current)
        infoLog({
            message: 'Prewarm: playlist transition',
            data: {
                outcome: continued ? 'continued' : 'changed',
                durationSource: expected.durationSource,
            },
        })
    }
    if (!current.playlist || !sameRequestedPlaylist(current, next)) return
    expectations.set(queue, {
        track: new WeakRef(next),
        playlist: new WeakRef(current.playlist),
        durationSource,
    })
    infoLog({
        message: 'Prewarm: playlist transition',
        data: { outcome: 'expected', durationSource },
    })
}

async function streamUrlFor(track: PrewarmTrack): Promise<string | null> {
    const url = track.url
    if (!url) return null
    if (isHost(url, 'youtube.com', 'youtu.be')) return url
    if (track.source === 'spotify' && isHost(url, 'open.spotify.com')) {
        const cached = await getSpotifySource(url).catch(() => null)
        if (cached && !isNegativeEntry(cached) && cached.source === 'youtube')
            return youtubeWatchUrl(cached.id)
    }
    return null
}

function startPrewarm(
    guildId: string,
    url: string,
    context?: SampleContext,
): void {
    const stream = streamViaYtDlp(url)
    // A failed prewarm is not an error: the bridge resolves the track as
    // usual. Handle the rejection so it never goes unhandled.
    stream.catch(() => undefined)
    prewarmed.set(guildId, { url, at: Date.now(), stream, context })
}

function hostOf(url: string | undefined): string | null {
    if (!url) return null
    try {
        return new URL(url).hostname
    } catch {
        return null
    }
}

// Only 816 of 3,629 track starts took a prewarmed stream in the week to
// 13/12; the rest waited ~2.6 s for yt-dlp. These info lines say why, so the
// fix follows the data (Sentry logs `message:"*Prewarm:*"`, by `reason`).
function logPrewarmSkipped(
    guildId: string,
    reason: string,
    extra: Record<string, unknown> = {},
): void {
    infoLog({
        message: 'Prewarm: skipped the next track',
        data: { guildId, reason, ...extra },
    })
}

type PlaylistReservation = {
    expected: PlaylistExpectation
    occurrence: PrewarmOccurrence
}

function reservePlaylistTrack(
    generation: PrewarmGeneration | undefined,
    next: PrewarmTrack | undefined,
    expected: PlaylistExpectation | undefined,
): PlaylistReservation | undefined {
    if (!generation || !next || !expected) return
    return { expected, occurrence: capturePrewarmTarget(generation, next) }
}

function stillRequested(
    reservation: PlaylistReservation,
    next: PrewarmTrack,
): boolean {
    const { occurrence } = reservation
    revalidatePrewarmTarget(occurrence)
    return (
        !occurrence.generation.stale &&
        !occurrence.stale &&
        !occurrence.ambiguous &&
        !occurrence.dispatched &&
        occurrence.track.deref() === next &&
        matchesExpectation(reservation.expected, next)
    )
}

async function prewarmNext(
    queue: PrewarmQueue,
    generation?: PrewarmGeneration,
    delayMs?: number,
    durationMs?: number,
    reservation?: PlaylistReservation,
): Promise<void> {
    const guildId = queue.guild.id
    if (queue.deleted) return logPrewarmSkipped(guildId, 'queue-deleted')
    const next = queue.tracks.at(0)
    if (!next) return logPrewarmSkipped(guildId, 'no-next-track')
    if (reservation && !stillRequested(reservation, next))
        return logPrewarmSkipped(guildId, 'playlist-changed')
    // A new start during the cache lookup can replace the queue's expectation.
    const expected = expectations.get(queue)
    // Refresh the shadow sample at dispatch, after the head has been stable.
    const occurrence = generation && capturePrewarmTarget(generation, next)
    const url = await streamUrlFor(next)
    if (reservation && occurrence) {
        if (!stillRequested({ ...reservation, occurrence }, next))
            return logPrewarmSkipped(guildId, 'playlist-changed')
    } else if (occurrence) revalidatePrewarmTarget(occurrence)
    if (!url) {
        return logPrewarmSkipped(guildId, 'no-youtube-url', {
            source: next.source ?? null,
            host: hostOf(next.url),
        })
    }
    const durationSource = reservation ? 'spotify-metadata' : 'track'
    startPrewarm(
        guildId,
        url,
        occurrence && {
            occurrence,
            delayMs,
            durationMs,
            durationSource,
            expected,
        },
    )
    infoLog({
        message: 'Prewarm: started the next track',
        data: { guildId, source: next.source ?? null, durationSource },
    })
}

// A prewarm still held when the next track starts was not taken: the bridge
// asked for another URL, the stream was too old, or the track did not go
// through yt-dlp at all.
function reportUntaken(guildId: string, startedUrl: string | undefined): void {
    const entry = prewarmed.get(guildId)
    if (!entry) return
    prewarmed.delete(guildId)
    infoLog({
        message: 'Prewarm: stream was not used',
        data: {
            guildId,
            ageMs: Date.now() - entry.at,
            durationSource: entry.context?.durationSource,
            sameUrl: entry.url === startedUrl,
            startedHost: hostOf(startedUrl),
        },
    })
}

/**
 * Starts the stream of one known track for a guild now, for the bridge to
 * take within PREWARM_MAX_AGE_MS. Used at boot for the track a restart held,
 * so the restored session does not wait on a fresh yt-dlp. Resolves whether
 * a stream was started (only YouTube, or Spotify with a cached YouTube match).
 */
export async function prewarmTrackStream(
    guildId: string,
    track: PrewarmTrack,
): Promise<boolean> {
    const url = await streamUrlFor(track)
    if (!url) return false
    startPrewarm(guildId, url)
    return true
}

/**
 * Called when a track starts: schedules the next track's prewarm for
 * PREWARM_LEAD_MS before this one ends. A new start replaces the schedule.
 */
export function scheduleNextTrackPrewarm(
    queue: PrewarmQueue,
    current: PrewarmTrack,
    generation?: PrewarmGeneration,
): void {
    if (generation?.stale || queue.deleted) return
    const guildId = queue.guild.id
    cancelNextTrackPrewarm(guildId)
    reportUntaken(guildId, current.url)
    const observe = generation && !generation.resumed
    const next = observe ? nextPlaylistCandidate(queue, current) : undefined
    const timing = prewarmDuration(current, next, PREWARM_LEAD_MS)
    if (observe) {
        observePlaylistStart(queue, current, next, timing.source)
    } else {
        expectations.delete(queue)
    }
    if (timing.skip)
        return logPrewarmSkipped(guildId, timing.skip, {
            durationMs: timing.duration,
        })
    const { duration } = timing
    let reservation: PlaylistReservation | undefined
    if (timing.source === 'spotify-metadata') {
        reservation = reservePlaylistTrack(
            generation,
            next,
            expectations.get(queue),
        )
        if (!reservation) return
    }
    const delayMs = generation && Date.now() - generation.startedAt
    const durationMs = generation?.resumed ? undefined : duration
    const timer = setTimeout(() => {
        timers.delete(guildId)
        void prewarmNext(
            queue,
            generation,
            delayMs,
            durationMs,
            reservation,
        ).catch(() => undefined)
    }, duration - PREWARM_LEAD_MS)
    timer.unref?.()
    timers.set(guildId, timer)
}

export function cancelNextTrackPrewarm(guildId: string): void {
    const timer = timers.get(guildId)
    if (timer) clearTimeout(timer)
    timers.delete(guildId)
}

/**
 * The prewarmed stream promise for `url`, taken once, or null. Synchronous on
 * purpose: with nothing prewarmed, the caller gets streamViaYtDlp's own
 * promise, so the race against SoundCloud runs exactly as before.
 */
export function takePrewarmedStream(
    url: string,
    now = Date.now(),
    consumer?: PrewarmConsumer,
): Promise<Readable> | null {
    for (const [guildId, entry] of prewarmed) {
        if (now - entry.at > PREWARM_MAX_AGE_MS) {
            prewarmed.delete(guildId)
            continue
        }
        if (entry.url !== url) continue
        const expected = entry.context?.expected
        const playlist =
            !!expected &&
            matchesExpectation(
                expected,
                entry.context?.occurrence.track.deref(),
            )
        if (
            entry.context?.durationSource === 'spotify-metadata' &&
            (!playlist ||
                classifyPrewarmIdentity(entry.context.occurrence, consumer) !==
                    'matched')
        )
            continue
        prewarmed.delete(guildId)
        return entry.stream.then((stream) => {
            if (stream.destroyed) throw new Error('prewarmed stream closed')
            const identity = classifyPrewarmIdentity(
                entry.context?.occurrence,
                consumer,
            )
            const waitedMs = Date.now() - now
            infoLog({
                message: 'Prewarm: next track stream was ready',
                data: {
                    guildId,
                    waitedMs,
                    identity,
                    playlist: playlist && identity === 'matched',
                    durationSource: entry.context?.durationSource,
                },
            })
            recordPrewarmSimulation({
                waitedMs,
                ageMs: now - entry.at,
                delayMs: entry.context?.delayMs,
                durationMs: entry.context?.durationMs,
                headStableMs: entry.context?.occurrence.headStableMs,
                identity,
            })
            return stream
        })
    }
    return null
}

/**
 * yt-dlp for `url`, using the prewarmed stream when there is one. A prewarm
 * that failed or closed falls back to a fresh yt-dlp.
 */
export function streamViaYtDlpPrewarmed(
    url: string,
    consumer?: PrewarmConsumer,
): Promise<Readable> {
    const taken = takePrewarmedStream(url, Date.now(), consumer)
    if (!taken) return streamViaYtDlp(url)
    return taken.catch((error: unknown) => {
        infoLog({
            message: 'Prewarm: stream failed, starting a fresh yt-dlp',
            data: { error: error instanceof Error ? error.message : null },
        })
        return streamViaYtDlp(url)
    })
}

/** Test seam. */
export function resetPrewarmForTests(): void {
    expectations = new WeakMap()
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    prewarmed.clear()
}
