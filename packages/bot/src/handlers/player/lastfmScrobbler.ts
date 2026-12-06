import type { Track, GuildQueue } from 'discord-player'
import { LRUCache } from 'lru-cache'
import { debugLog, errorLog } from '@lucky/shared/utils'
import { featureToggleService } from '@lucky/shared/services'
import type { QueueMetadata } from '../../types/QueueMetadata'
import {
    isLastFmConfigured,
    getSessionKeyForUser,
    resolveLastFmTrack,
    isLastFmInvalidSessionError,
    handleDeadLastFmSession,
    updateNowPlaying as lastFmUpdateNowPlaying,
    scrobble as lastFmScrobble,
} from '../../lastfm'
import type { LastFmTrackMetadata, ResolvedLastFmTrack } from '../../lastfm'

/**
 * The resolved track as the metadata payload updateNowPlaying/scrobble take,
 * so they send the catalog artist, title and album instead of the upload's.
 */
function toLastFmMetadata(resolved: ResolvedLastFmTrack): LastFmTrackMetadata {
    return {
        artist: resolved.artist,
        title: resolved.title,
        album: resolved.album,
        albumArtist: resolved.albumArtist,
        mbid: resolved.mbid,
        duration: 0,
    }
}

async function resolveForLastFm(
    track: Track,
): Promise<LastFmTrackMetadata | undefined> {
    const resolved = await resolveLastFmTrack(track).catch((err: unknown) => {
        errorLog({
            message: 'Last.fm track resolution failed',
            error: err,
            data: { artist: track.author, title: track.title },
        })
        return null
    })
    if (!resolved) return undefined
    if (!resolved.matched) {
        debugLog({
            message: 'Last.fm catalog match not found, sending cleaned names',
            data: {
                artist: track.author,
                title: track.title,
                sent: { artist: resolved.artist, title: resolved.title },
            },
        })
    }
    return toLastFmMetadata(resolved)
}

/**
 * Module-level state for Last.fm track timing (when a track started playing).
 * Used to calculate the scrobble timestamp and lifetime.
 */
const lastFmTrackStartTime = new LRUCache<string, number>({
    max: 5000,
    ttl: 30 * 60 * 1000,
})

/**
 * Clear the Last.fm track start time for a guild (called by nowPlayingDisplay cleanup).
 */
export function clearLastFmTrackTiming(guildId: string): void {
    lastFmTrackStartTime.delete(guildId)
}

/**
 * Test hook: set the Last.fm track start time for a guild (used by tests only).
 */
export function __setLastFmTrackStartTime(
    guildId: string,
    timestamp: number,
): void {
    lastFmTrackStartTime.set(guildId, timestamp)
}

/**
 * Get the Last.fm requester ID from track or queue metadata.
 * Falls back through metadata.requestedById, queue.requestedBy, or undefined.
 */
function getLastFmRequesterId(
    queue: GuildQueue,
    track: Track,
): string | undefined {
    const metadataRequester = (
        track.metadata as { requestedById?: unknown } | undefined
    )?.requestedById
    const queueRequester = (queue.metadata as QueueMetadata | undefined)
        ?.requestedBy?.id
    const fallbackRequester =
        typeof metadataRequester === 'string' ? metadataRequester : undefined
    return track.requestedBy?.id ?? fallbackRequester ?? queueRequester
}

/** Caps the session lookups per track in a crowded channel. */
const MAX_LASTFM_LISTENERS = 25

type LastFmTarget = {
    discordId: string | undefined
    sessionKey: string
    envFallbackUsed: boolean
}

/**
 * Humans in the bot's voice channel who can hear it (not deafened).
 */
function getListeningMemberIds(queue: GuildQueue): string[] {
    const members = queue.channel?.members
    if (!members) return []
    const ids: string[] = []
    for (const member of members.values()) {
        if (member.user?.bot) continue
        if (member.voice?.deaf) continue
        ids.push(member.id)
        if (ids.length >= MAX_LASTFM_LISTENERS) break
    }
    return ids
}

/**
 * Who gets this play on Last.fm: the requester plus every linked listener
 * in the voice channel. Before 2026-12-01 only the requester scrobbled, so
 * a friend who linked and listened to someone else's queue (or autoplay)
 * got nothing. The env account keeps its old role: it only takes
 * requester-less (autoplay/radio) tracks, and an identified-but-unlinked
 * requester never falls back to it. See
 * decisions/2026-08-03-lastfm-dead-session-handling.md
 */
async function getLastFmTargets(
    queue: GuildQueue,
    track: Track,
): Promise<LastFmTarget[]> {
    const requesterId = getLastFmRequesterId(queue, track)
    const ids = Array.from(
        new Set([
            ...(requesterId ? [requesterId] : []),
            ...getListeningMemberIds(queue),
        ]),
    ).slice(0, MAX_LASTFM_LISTENERS)
    const keys = await Promise.all(
        ids.map((id) =>
            getSessionKeyForUser(id, { allowEnvFallback: false }).catch(
                (err: unknown) => {
                    errorLog({
                        message: 'Last.fm session lookup failed',
                        error: err,
                        data: { discordId: id },
                    })
                    return null
                },
            ),
        ),
    )
    const targets: LastFmTarget[] = []
    const seenKeys = new Set<string>()
    ids.forEach((id, index) => {
        const sessionKey = keys[index]
        if (!sessionKey || seenKeys.has(sessionKey)) return
        seenKeys.add(sessionKey)
        targets.push({ discordId: id, sessionKey, envFallbackUsed: false })
    })
    if (requesterId === undefined) {
        const envKey = await getSessionKeyForUser(undefined, {
            allowEnvFallback: true,
        })
        if (envKey && !seenKeys.has(envKey)) {
            targets.push({
                discordId: undefined,
                sessionKey: envKey,
                envFallbackUsed: true,
            })
        }
    }
    return targets
}

async function handleTargetFailure(
    queue: GuildQueue,
    target: LastFmTarget,
    err: unknown,
    via: 'updateNowPlaying' | 'scrobble',
): Promise<void> {
    if (isLastFmInvalidSessionError(err)) {
        await handleDeadLastFmSession(
            target.discordId,
            target.sessionKey,
            queue.player.client,
            { envFallbackUsed: target.envFallbackUsed, via },
        )
        return
    }
    errorLog({
        message: `Last.fm ${via} failed`,
        error: err,
        data: { discordId: target.discordId },
    })
}

/** LASTFM_INTEGRATION switched off in the admin panel stops scrobbling. */
function isLastFmEnabledFor(guildId: string): Promise<boolean> {
    return featureToggleService.isEnabled('LASTFM_INTEGRATION', { guildId })
}

/**
 * Update Last.fm "now playing" for the requester and every linked listener.
 * Stores the track's start timestamp for later scrobbling.
 */
export async function updateLastFmNowPlaying(
    queue: GuildQueue,
    track: Track,
): Promise<void> {
    if (!isLastFmConfigured()) return
    // Capture the start time before any async call so it records when THIS
    // track started, not when the requests complete.
    const trackStartTime = Math.floor(Date.now() / 1000)
    if (!(await isLastFmEnabledFor(queue.guild.id))) return
    const targets = await getLastFmTargets(queue, track)
    if (targets.length === 0) return
    const durationSec =
        track.durationMS > 0 ? Math.round(track.durationMS / 1000) : undefined
    const meta = await resolveForLastFm(track)
    // The lookups above can outlast a short track: if another one started
    // meanwhile, neither store this start time nor send a stale now playing.
    if (track !== queue.currentTrack) return
    lastFmTrackStartTime.set(queue.guild.id, trackStartTime)
    await Promise.all(
        targets.map(async (target) => {
            try {
                await lastFmUpdateNowPlaying(
                    track.author,
                    track.title,
                    durationSec,
                    target.sessionKey,
                    meta,
                )
            } catch (err) {
                await handleTargetFailure(
                    queue,
                    target,
                    err,
                    'updateNowPlaying',
                )
            }
        }),
    )
}

const SCROBBLE_MIN_TRACK_SECONDS = 30
const SCROBBLE_MAX_REQUIRED_PLAY_SECONDS = 240

/**
 * Last.fm's scrobble rule: the track is longer than 30 seconds AND it played
 * for at least half its duration or 4 minutes, whichever comes first. With an
 * unknown duration (live streams, missing metadata) neither bound can be
 * checked, so only the 4 minute bound is enforced: the conservative reading,
 * since it never scrobbles a short play of something we cannot measure.
 */
export function meetsScrobbleRule(
    durationMS: number | undefined,
    playedSeconds: number,
): boolean {
    if (!durationMS || durationMS <= 0) {
        return playedSeconds >= SCROBBLE_MAX_REQUIRED_PLAY_SECONDS
    }
    const durationSeconds = durationMS / 1000
    if (durationSeconds <= SCROBBLE_MIN_TRACK_SECONDS) return false
    return (
        playedSeconds >=
        Math.min(durationSeconds / 2, SCROBBLE_MAX_REQUIRED_PLAY_SECONDS)
    )
}

/**
 * Scrobble the currently-playing (or specified) track to Last.fm.
 * Uses the stored track start timestamp if available, otherwise uses current time.
 * When `playedSeconds` is given (finish, skip and stop all pass it), the
 * scrobble is skipped unless Last.fm's rule holds. A natural finish does not
 * always satisfy it: a track of 30 seconds or less never does, and discord-
 * player v7 also routes some manual skips through playerFinish. Omit it only
 * when the play time is unknown, in which case nothing is judged.
 */
export async function scrobbleCurrentTrackIfLastFm(
    queue: GuildQueue,
    track?: Track,
    playedSeconds?: number,
): Promise<void> {
    const trackToScrobble = track ?? queue.currentTrack
    if (!trackToScrobble || !isLastFmConfigured()) return
    if (!(await isLastFmEnabledFor(queue.guild.id))) return
    if (
        playedSeconds !== undefined &&
        !meetsScrobbleRule(trackToScrobble.durationMS, playedSeconds)
    ) {
        lastFmTrackStartTime.delete(queue.guild.id)
        debugLog({
            message: 'Last.fm scrobble skipped: play too short',
            data: {
                title: trackToScrobble.title,
                playedSeconds,
                durationMS: trackToScrobble.durationMS,
            },
        })
        return
    }
    const targets = await getLastFmTargets(queue, trackToScrobble)
    const startedAt = lastFmTrackStartTime.get(queue.guild.id)
    lastFmTrackStartTime.delete(queue.guild.id)
    if (targets.length === 0) return
    const timestamp = startedAt ?? Math.floor(Date.now() / 1000)
    const durationSec =
        trackToScrobble.durationMS > 0
            ? Math.round(trackToScrobble.durationMS / 1000)
            : undefined
    const meta = await resolveForLastFm(trackToScrobble)
    await Promise.all(
        targets.map(async (target) => {
            try {
                await lastFmScrobble(
                    trackToScrobble.author,
                    trackToScrobble.title,
                    timestamp,
                    durationSec,
                    target.sessionKey,
                    meta,
                )
            } catch (err) {
                await handleTargetFailure(queue, target, err, 'scrobble')
            }
        }),
    )
}
