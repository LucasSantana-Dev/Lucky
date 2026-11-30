import { randomInt } from 'node:crypto'
import { QueryType, type GuildQueue, type Track } from 'discord-player'
import type { User } from 'discord.js'
import type { TrackHistoryEntry } from '@lucky/shared/services'
import { normalizeTrackKey } from '../../../utils/music/trackNormalization'
import { isHostedYoutubeEnabled } from '../../../config/featureFlags'
import { isHost } from '../../../utils/general/urlHost'
import {
    buildExcludedKeys,
    buildExcludedUrls,
    isDuplicateCandidate,
} from './diversitySelector'

// Budget for resolving persisted history URLs. Same order as the broad
// fallback so the refill cycle stays bounded when a source stalls (#2870).
const PERSISTENT_REPLAY_TIMEOUT_MS = 4_000

type ReplayItem = { url: string; title: string; author: string }

/**
 * Keep items with a url that is not playing or queued, and only one item per
 * url and per normalized title/artist key: history holds a song once per play,
 * so without this one song could fill every replay slot (#3077).
 */
export function dedupeReplayPool<T extends ReplayItem>(
    items: T[],
    excludedUrls: Set<string>,
    excludedKeys: Set<string>,
): T[] {
    const seenUrls = new Set<string>()
    const seenKeys = new Set<string>()
    return items.filter((item) => {
        if (!item.url || excludedUrls.has(item.url)) return false
        if (seenUrls.has(item.url)) return false
        seenUrls.add(item.url)
        const key = normalizeTrackKey(item.title, item.author)
        if (excludedKeys.has(key) || seenKeys.has(key)) return false
        seenKeys.add(key)
        return true
    })
}

/**
 * Items a person asked for, or every item when there are none. Autoplay's own
 * past picks only fill in when the history holds nothing else, so a replay
 * does not bring back an artist no one chose.
 */
export function preferRequested<T>(
    items: T[],
    isAutoplay: (item: T) => boolean,
): T[] {
    const requested = items.filter((item) => !isAutoplay(item))
    return requested.length > 0 ? requested : items
}

/**
 * Plays a song sits out before the last-resort replay may bring it back,
 * about an hour of music. Without it, a 3.5 h session where every autoplay
 * source came back empty (Spotify rate-limited, 2026-11-28) drew the same
 * song from a pool of ~20 every 25 minutes until the server left.
 */
export const REPLAY_COOLDOWN_PLAYS = 15

/**
 * Song identity keys of the last `plays` plays. `recentFirst` is ordered most
 * recent first, as queue history is (discord-player keeps it LIFO).
 */
export function recentlyPlayedKeys(
    recentFirst: Pick<ReplayItem, 'title' | 'author'>[],
    plays = REPLAY_COOLDOWN_PLAYS,
): Set<string> {
    return new Set(
        recentFirst
            .slice(0, plays)
            .map((t) => normalizeTrackKey(t.title, t.author)),
    )
}

/**
 * A recent-first pool reordered so the song heard longest ago leads: when a
 * replay has to repeat, the loop is as long as the history allows instead of
 * a random draw that can bring one song back twice in a row.
 */
export function leastRecentFirst<T>(recentFirst: T[]): T[] {
    return [...recentFirst].reverse()
}

/** Fisher-Yates shuffle in place, so successive passes vary the replay. */
export function shuffleInPlace<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
        const j = randomInt(i + 1)
        const picked = items[j] as T
        items[j] = items[i] as T
        items[i] = picked
    }
    return items
}

async function resolveEntry(
    queue: GuildQueue,
    entry: TrackHistoryEntry,
    requestedBy: User | null,
): Promise<Track | null> {
    try {
        const result = await queue.player.search(entry.url, {
            searchEngine: QueryType.AUTO,
            ...(requestedBy ? { requestedBy } : {}),
        })
        return result.tracks[0] ?? null
    } catch {
        return null
    }
}

/**
 * Last-resort autoplay source when the session has no history to replay, as
 * after a restart restores a queue (#3277): resolve a few shuffled, non-skipped
 * URLs from the guild history persisted across restarts. What is playing or
 * queued is excluded with the same url, video id and song identity keys as
 * queue duplicate detection, before and after search. Searches run in parallel
 * under one deadline; on timeout nothing is returned, so a stalled source
 * cannot enqueue into a later pass.
 */
export async function resolvePersistentHistoryReplay(
    queue: GuildQueue,
    currentTrack: Track,
    persistentHistory: TrackHistoryEntry[],
    limit: number,
    requestedBy: User | null,
    timeoutMs = PERSISTENT_REPLAY_TIMEOUT_MS,
    /** Songs heard too recently to come back (see REPLAY_COOLDOWN_PLAYS). */
    restingKeys: Set<string> = new Set(),
): Promise<Track[]> {
    // Only playing/queued state: passing persistentHistory here would
    // exclude every entry this replay could pick.
    const excludedUrls = buildExcludedUrls(queue, currentTrack, [])
    const excludedKeys = new Set([
        ...buildExcludedKeys(queue, currentTrack, []),
        ...restingKeys,
    ])
    // No YouTube extractor is registered when hosted YouTube is off, so
    // those entries are guaranteed misses (#2486).
    const youtubeOff = !isHostedYoutubeEnabled()
    const playable = persistentHistory.filter(
        (e) =>
            !e.skipped &&
            !(youtubeOff && isHost(e.url, 'youtube.com', 'youtu.be')) &&
            !isDuplicateCandidate(
                { url: e.url, title: e.title, author: e.author } as Track,
                excludedUrls,
                excludedKeys,
            ),
    )
    // Over-fetch once: a search can miss or resolve to something queued.
    const picks = shuffleInPlace(
        // Songs someone asked for first (see preferRequested).
        preferRequested(
            dedupeReplayPool(playable, excludedUrls, excludedKeys),
            (e) => e.isAutoplay === true,
        ),
    ).slice(0, limit * 2)
    if (picks.length === 0) return []

    let timer: ReturnType<typeof setTimeout> | undefined
    const resolved = await Promise.race([
        Promise.all(picks.map((e) => resolveEntry(queue, e, requestedBy))),
        new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), timeoutMs)
        }),
    ])
    clearTimeout(timer)
    if (!resolved) return []

    const found = resolved.filter(
        (t): t is Track =>
            t !== null && !isDuplicateCandidate(t, excludedUrls, excludedKeys),
    )
    return dedupeReplayPool(found, excludedUrls, excludedKeys).slice(0, limit)
}
