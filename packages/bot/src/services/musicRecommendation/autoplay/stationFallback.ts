import type { GuildQueue, Track } from 'discord-player'
import type { User } from 'discord.js'
import type { SpotifySearchBudget } from './autoplayContext'
import { searchLastFmQuery } from './lastFmSeeder'
import {
    buildExcludedKeys,
    buildExcludedUrls,
    isDuplicateCandidate,
} from './diversitySelector'
import {
    REPLAY_COOLDOWN_PLAYS,
    dedupeReplayPool,
} from './persistentHistoryReplay'

/**
 * Broad, genre-neutral searches in the spirit of the onboarding station
 * (handlers/onboardingStation.ts). Used only when every collector and every
 * history replay came back empty: a new guild whose first track has no
 * Last.fm or Deezer match has no history to replay, and the queue ended
 * seconds later (prod 2026-12-02, two guilds on their first session).
 */
export const STATION_FALLBACK_QUERIES: readonly string[] = [
    'popular music hits',
    'pop hits',
    'lofi hip hop beats to relax',
    'gaming music',
]

// Same bounds as the onboarding station seed: no hour-long DJ compilations,
// no short clips.
const STATION_MIN_MS = 60_000
const STATION_MAX_MS = 8 * 60_000
// Same budget as the persisted history replay, so the refill stays bounded.
const STATION_FALLBACK_TIMEOUT_MS = 4_000

function isSongLength(track: Track): boolean {
    return (
        track.durationMS >= STATION_MIN_MS && track.durationMS <= STATION_MAX_MS
    )
}

/**
 * Last-resort autoplay picks from a station search. Never returns a song
 * that is playing, queued, or among the last `REPLAY_COOLDOWN_PLAYS` plays of
 * the session. `attempt` rotates the starting query so successive empty
 * passes do not search the same thing. On timeout nothing is returned, so a
 * stalled search cannot enqueue into a later pass.
 */
export async function resolveStationFallback(
    queue: GuildQueue,
    currentTrack: Track,
    options: {
        /** Session history, most recent first. */
        sessionHistory: Track[]
        limit: number
        requestedBy: User | null
        attempt: number
        spotifyBudget?: SpotifySearchBudget
        timeoutMs?: number
    },
): Promise<Track[]> {
    const {
        sessionHistory,
        limit,
        requestedBy,
        attempt,
        spotifyBudget,
        timeoutMs = STATION_FALLBACK_TIMEOUT_MS,
    } = options
    const recentPlays = sessionHistory.slice(0, REPLAY_COOLDOWN_PLAYS)
    const excludedUrls = buildExcludedUrls(queue, currentTrack, recentPlays)
    const excludedKeys = buildExcludedKeys(queue, currentTrack, recentPlays)
    const accept = (track: Track) =>
        isSongLength(track) &&
        !isDuplicateCandidate(track, excludedUrls, excludedKeys)

    const search = async (): Promise<Track[]> => {
        const count = STATION_FALLBACK_QUERIES.length
        for (let i = 0; i < count; i++) {
            const query = STATION_FALLBACK_QUERIES[
                (Math.abs(attempt) + i) % count
            ] as string
            const found = await searchLastFmQuery(
                queue,
                query,
                requestedBy,
                spotifyBudget,
                accept,
            )
            const picks = dedupeReplayPool(
                found.filter(accept),
                new Set<string>(),
                new Set<string>(),
            ).slice(0, limit)
            if (picks.length > 0) return picks
        }
        return []
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    try {
        const result = await Promise.race([
            search(),
            new Promise<null>((resolve) => {
                timer = setTimeout(() => resolve(null), timeoutMs)
            }),
        ])
        return result ?? []
    } catch {
        return []
    } finally {
        clearTimeout(timer)
    }
}
