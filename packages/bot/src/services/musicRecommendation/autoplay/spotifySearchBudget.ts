import { infoLog } from '@lucky/shared/utils'
import type { SpotifySearchBudget } from './autoplayContext'
import { isSpotifyBlocked } from '../../../handlers/player/spotifyApiFailureLog'

// Spotify text searches one replenish pass may spend. A replenish can fan out
// to ~20 searches and each one counts against a development-mode quota that
// a single 429 can lock for hours (#2971, #2972). Kept out of lastFmSeeder so
// candidateCollector can claim from it without an import cycle.
// 5 per pass ran the quota out on 2026-12-01 (QUOTA_EXCEEDED, ~20 h block):
// two guilds made 111 passes in 3 h, up to ~185 searches an hour. The other
// arms only keep hits by the named artist (#3515), so 3 is enough.
export const MAX_SPOTIFY_SEARCHES_PER_REPLENISH = 3

// The per-pass cap still let autoplay spend most of the quota: on 2026-12-06
// the bot made 104 and then 112 Spotify calls an hour (~35 replenish passes
// an hour, up to 3 searches each, plus the ISRC lookup of every Spotify pick)
// and hit QUOTA_EXCEEDED at 15:01 UTC. /play, the typing suggestions and
// Spotify links then had nothing left. Autoplay runs in the background and
// every one of its searches has a YouTube/SoundCloud arm right after it, so
// it gets a fixed share per hour and the rest of the quota stays for what a
// person asked for. AUTOPLAY_SPOTIFY_HOURLY_CAP overrides it (0 = autoplay
// never searches Spotify).
export const DEFAULT_AUTOPLAY_SPOTIFY_HOURLY_CAP = 24
const HOUR_MS = 60 * 60 * 1000

const claimedAt: number[] = []
let capLoggedForWindowStart = 0

export function autoplaySpotifyHourlyCap(): number {
    const raw = process.env.AUTOPLAY_SPOTIFY_HOURLY_CAP
    if (raw === undefined || raw.trim() === '') {
        return DEFAULT_AUTOPLAY_SPOTIFY_HOURLY_CAP
    }
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed >= 0
        ? Math.floor(parsed)
        : DEFAULT_AUTOPLAY_SPOTIFY_HOURLY_CAP
}

function pruneOlderThanAnHour(now: number): void {
    while (claimedAt.length > 0 && now - claimedAt[0] >= HOUR_MS) {
        claimedAt.shift()
    }
}

/** Spotify searches autoplay made in the last hour (this process). */
export function autoplaySpotifySearchesLastHour(now = Date.now()): number {
    pruneOlderThanAnHour(now)
    return claimedAt.length
}

function hourlyAllowanceLeft(now: number): boolean {
    pruneOlderThanAnHour(now)
    const cap = autoplaySpotifyHourlyCap()
    if (claimedAt.length < cap) return true
    // Once per window, so the log shows how often the cap is what stops it.
    const windowStart = claimedAt[0] ?? now
    if (capLoggedForWindowStart !== windowStart) {
        capLoggedForWindowStart = windowStart
        infoLog({
            message:
                'Autoplay Spotify hourly cap reached, resolving picks on YouTube/SoundCloud',
            data: { cap, searchesLastHour: claimedAt.length },
        })
    }
    return false
}

export function spotifySearchBudgetFor(ctx: {
    spotifySearchBudget?: SpotifySearchBudget
}): SpotifySearchBudget {
    ctx.spotifySearchBudget ??= {
        remaining: MAX_SPOTIFY_SEARCHES_PER_REPLENISH,
    }
    return ctx.spotifySearchBudget
}

/**
 * True, and spends one search from the budget, when a Spotify text search is
 * allowed: Spotify is not 429-blocked, the budget (when given) is left and
 * autoplay has not used its hourly share.
 */
export function claimSpotifySearch(
    budget?: SpotifySearchBudget,
    now = Date.now(),
): boolean {
    if (isSpotifyBlocked()) return false
    if (budget && budget.remaining <= 0) return false
    if (!hourlyAllowanceLeft(now)) return false
    if (budget) budget.remaining -= 1
    claimedAt.push(now)
    return true
}

/** Test seam: forget the hourly window. */
export function resetAutoplaySpotifyWindowForTests(): void {
    claimedAt.length = 0
    capLoggedForWindowStart = 0
}
