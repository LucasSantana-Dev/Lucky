import type { GuildQueue, Track } from 'discord-player'
import { debugLog, warnLog } from '@lucky/shared/utils'
import {
    cleanTitle,
    cleanAuthor,
    cleanSearchQuery,
} from '../../utils/music/searchQueryCleaner'
import { isHost } from '../../utils/general/urlHost'
import { isYtDlpBlocked } from './ytdlpBlockBreaker'
import { searchYouTubeCandidates } from './youtubeSearch'
import { pickYouTubeCandidate } from './youtubeSearchMatcher'
import {
    getSpotifySource,
    isNegativeEntry,
    normalizeCacheKey,
    setSpotifySource,
} from './spotifySourceCache'
import { ensureSpotifyIsrc } from './spotifyIsrc'

// Cache key (Spotify URL without `?si=`) -> in-flight prefetch. playerStart can fire for the same next
// track more than once (replays, quick skips), and each prefetch spawns
// yt-dlp, so a concurrent call for the same track joins the running one.
const inFlight = new Map<string, Promise<void>>()

/**
 * How long after a track starts the next Spotify track is resolved. The
 * prefetch spawns a yt-dlp search, and at the very start of a track the CPU
 * is already busy with that track's own stream (prod 2026-11-30: event loop
 * stalls of 1.2 to 1.5 s at track starts, audio stuttering). A few seconds in,
 * the start is over and the search still finishes long before the track ends.
 */
export const SPOTIFY_PREFETCH_DELAY_MS = 15_000
/**
 * The prefetch must be done before the next track's prewarm, which starts
 * PREWARM_LEAD_MS (10 s) before the end: on a short track the delay shrinks
 * so the search (5 s budget, plus margin) still lands first.
 */
const PREFETCH_DONE_BEFORE_END_MS = 20_000

const timers = new Map<string, ReturnType<typeof setTimeout>>()

type PrefetchQueue = GuildQueue & { deleted?: boolean }

export type PrefetchTrack = Pick<
    Track,
    'title' | 'author' | 'duration' | 'url' | 'metadata' | 'setMetadata'
>

// Tracks whose search answered with no match. The prewarm asks again shortly
// before the track plays, and the same search would get the same answer.
const noMatch = new WeakSet<object>()

/**
 * Called when a track starts: prefetches the next Spotify track once the
 * start is over. A new start for the guild replaces the pending one, and a
 * track that is no longer the current one when the timer fires does nothing.
 */
export function scheduleNextSpotifyPrefetch(
    queue: PrefetchQueue,
    current: Track,
): void {
    const guildId = queue.guild.id
    cancelNextSpotifyPrefetch(guildId)
    const durationMs = current.durationMS ?? 0
    const delayMs =
        durationMs > 0
            ? Math.min(
                  SPOTIFY_PREFETCH_DELAY_MS,
                  Math.max(0, durationMs - PREFETCH_DONE_BEFORE_END_MS),
              )
            : SPOTIFY_PREFETCH_DELAY_MS
    const timer = setTimeout(() => {
        timers.delete(guildId)
        if (queue.deleted || queue.currentTrack !== current) return
        void prefetchNextSpotifyTrack(queue)
    }, delayMs)
    timer.unref?.()
    timers.set(guildId, timer)
}

export function cancelNextSpotifyPrefetch(guildId: string): void {
    const timer = timers.get(guildId)
    if (timer) clearTimeout(timer)
    timers.delete(guildId)
}

/** Test seam. */
export function resetSpotifyPrefetchTimersForTests(): void {
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
}

/**
 * When a track starts playing, peek at the next track in queue. If it is a
 * Spotify track that is not yet cached, resolve its YouTube URL in the
 * background so the cache is warm before playback reaches it.
 *
 * Called fire-and-forget from the `playerStart` event handler; every error is
 * swallowed so a prefetch failure never affects the current track and never
 * becomes an unhandled rejection.
 *
 * Prefetch only ever writes positive entries. A failure here (timeout,
 * sign-in wall, kill switch) says nothing about whether the track can be
 * played, so it must not poison the cache with a negative entry that makes
 * playback skip YouTube for 5 minutes.
 */
export async function prefetchNextSpotifyTrack(
    queue: GuildQueue,
): Promise<void> {
    try {
        const nextTrack = queue.tracks.at(0)
        if (nextTrack) await prefetchSpotifyTrack(nextTrack)
    } catch (error) {
        warnLog({
            message: 'Prefetch: unexpected failure',
            data: { error: (error as Error).message },
        })
    }
}

/** Resolves one queued Spotify track to its YouTube match. Never throws. */
export async function prefetchSpotifyTrack(
    nextTrack: PrefetchTrack,
): Promise<void> {
    try {
        if (isYtDlpBlocked() || noMatch.has(nextTrack)) return

        const spotifyUrl = nextTrack.url
        if (!spotifyUrl || !isHost(spotifyUrl, 'open.spotify.com')) return

        // Same key the cache uses, so share links that differ only in `?si=`
        // join one prefetch.
        const key = normalizeCacheKey(spotifyUrl)
        const running = inFlight.get(key)
        // Awaited inside the try so a rejection of the shared task is logged
        // here instead of escaping to the fire-and-forget caller.
        if (running) return await running

        const task = resolveAndCache(spotifyUrl, nextTrack).finally(() => {
            inFlight.delete(key)
        })
        inFlight.set(key, task)
        await task
    } catch (error) {
        warnLog({
            message: 'Prefetch: unexpected failure',
            data: { error: (error as Error).message },
        })
    }
}

async function resolveAndCache(
    spotifyUrl: string,
    nextTrack: PrefetchTrack,
): Promise<void> {
    // Also leaves the ISRC on the queued track, so its play skips the lookup.
    const isrc = await ensureSpotifyIsrc(nextTrack)
    const already = await getSpotifySource(spotifyUrl, isrc).catch(() => null)
    if (already !== null) return // already cached (positive or negative)

    const cleanedTitle = cleanTitle(nextTrack.title)
    const cleanedAuthor = cleanAuthor(nextTrack.author)
    const ytQuery = `${cleanSearchQuery(cleanedTitle, cleanedAuthor)} official audio`

    try {
        const { candidates } = await searchYouTubeCandidates(ytQuery)
        const { pick } = pickYouTubeCandidate(
            {
                title: cleanedTitle,
                author: cleanedAuthor,
                sourceTitle: nextTrack.title,
                duration: nextTrack.duration,
            },
            candidates,
        )
        if (!pick) {
            noMatch.add(nextTrack)
            debugLog({
                message: 'Prefetch: no validated YouTube hit for next track',
                data: { title: nextTrack.title, cleanedTitle },
            })
            return
        }

        // Playback may have cached a result while the search ran.
        const current = await getSpotifySource(spotifyUrl, isrc).catch(
            () => null,
        )
        if (current !== null && !isNegativeEntry(current)) return

        await setSpotifySource(
            spotifyUrl,
            {
                source: 'youtube',
                id: pick.id,
                ...(typeof pick.durationSec === 'number'
                    ? { matchedDurationSec: pick.durationSec }
                    : {}),
                method: 'prefetch-ytdlp-search',
            },
            isrc,
        )
        debugLog({
            message: 'Prefetch: cached YouTube URL for next Spotify track',
            data: { title: nextTrack.title, cleanedTitle, videoId: pick.id },
        })
    } catch (error) {
        warnLog({
            message: 'Prefetch: failed to resolve next Spotify track',
            data: {
                title: nextTrack.title,
                query: ytQuery,
                error: (error as Error).message,
            },
        })
    }
}
