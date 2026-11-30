import type { TrackHistoryEntry } from '@lucky/shared/services'
import { normalizeArtistKey } from '@lucky/shared/utils/artistKey'
import { cleanAuthor } from '../../../utils/music/searchQueryCleaner'
import { primaryArtistName } from '../../../utils/music/trackNormalization'
import type { SpotifyListeningTaste } from '../../../spotify/spotifyListeningTaste'

/**
 * An artist the people in the call like: one they saved as preferred on the
 * Musical taste page, one they keep asking for, or one at the top of their
 * linked Spotify (top artists and the songs they last added to playlists). Autoplay searches these
 * artists directly, so the taste profile brings songs instead of only
 * re-scoring what the other sources found.
 */
export type TasteArtist = {
    name: string
    key: string
    reason: 'preferred' | 'requested'
}

/** A preference saved by someone in the call outweighs a few requests. */
export const PREFERRED_WEIGHT = 3
/** One request by someone in the call. */
export const MEMBER_REQUEST_WEIGHT = 1
/**
 * One request by someone else in this server. Four of them make an artist
 * count, so a server's long-running favourites still show up when nobody in
 * the call has a profile yet, but a one-off request by a stranger does not.
 */
export const GUILD_REQUEST_WEIGHT = 0.25
/** One of the first ten Spotify top artists of someone in the call. */
export const SPOTIFY_TOP_WEIGHT = 1
/** Top artists 11 to 20 count half. */
export const SPOTIFY_TOP_TAIL_WEIGHT = 0.5
/** One song by the artist recently added to one of their playlists. */
export const PLAYLIST_SONG_WEIGHT = 0.25
/** A single playlist full of one artist still counts as a strong signal. */
export const PLAYLIST_ARTIST_CAP = 1.5
export const MIN_TASTE_SCORE = 1
/** Only the strongest few rotate, so a weak signal never steers the session. */
export const TASTE_POOL_SIZE = 8

type Tally = {
    name: string
    score: number
    preferred: boolean
}

function addTally(
    tallies: Map<string, Tally>,
    rawName: string,
    weight: number,
    preferred: boolean,
): void {
    const name = primaryArtistName(cleanAuthor(rawName)).trim()
    const key = normalizeArtistKey(name)
    if (!key) return
    const tally = tallies.get(key)
    if (tally) {
        tally.score += weight
        tally.preferred ||= preferred
        return
    }
    tallies.set(key, { name, score: weight, preferred })
}

function addSpotifyTaste(
    tallies: Map<string, Tally>,
    taste: SpotifyListeningTaste,
): void {
    taste.topArtists.forEach((name, index) => {
        addTally(
            tallies,
            name,
            index < 10 ? SPOTIFY_TOP_WEIGHT : SPOTIFY_TOP_TAIL_WEIGHT,
            false,
        )
    })
    const songs = new Map<string, { name: string; count: number }>()
    for (const name of taste.playlistArtists) {
        const key = normalizeArtistKey(name)
        if (!key) continue
        const entry = songs.get(key) ?? { name, count: 0 }
        entry.count++
        songs.set(key, entry)
    }
    for (const { name, count } of songs.values()) {
        addTally(
            tallies,
            name,
            Math.min(PLAYLIST_ARTIST_CAP, count * PLAYLIST_SONG_WEIGHT),
            false,
        )
    }
}

/**
 * Taste artists for this call, strongest first. Only human requests count
 * (an autoplay pick played through is not taste, #3433), and a request that
 * was skipped does not count either. `excludeKeys` holds normalized artist
 * keys to leave out: blocked artists and the ones playing right now.
 */
export function rankTasteArtists(input: {
    preferredNames: readonly string[]
    history: readonly TrackHistoryEntry[]
    memberIds: readonly string[]
    excludeKeys: ReadonlySet<string>
    /** Linked Spotify accounts of people in the call: top artists, playlists. */
    spotify?: readonly SpotifyListeningTaste[]
}): TasteArtist[] {
    const members = new Set(input.memberIds.filter(Boolean))
    const tallies = new Map<string, Tally>()

    for (const name of input.preferredNames) {
        addTally(tallies, name, PREFERRED_WEIGHT, true)
    }
    for (const entry of input.history) {
        if (entry.isAutoplay || entry.skipped || !entry.author) continue
        const weight =
            entry.playedBy && members.has(entry.playedBy)
                ? MEMBER_REQUEST_WEIGHT
                : GUILD_REQUEST_WEIGHT
        addTally(tallies, entry.author, weight, false)
    }
    for (const taste of input.spotify ?? []) addSpotifyTaste(tallies, taste)

    return [...tallies.entries()]
        .filter(
            ([key, t]) =>
                t.score >= MIN_TASTE_SCORE && !input.excludeKeys.has(key),
        )
        .sort(
            ([, a], [, b]) => b.score - a.score || a.name.localeCompare(b.name),
        )
        .slice(0, TASTE_POOL_SIZE)
        .map(([key, t]) => ({
            name: t.name,
            key,
            reason: t.preferred ? 'preferred' : 'requested',
        }))
}

/**
 * `count` artists for this refill. The window moves on every refill, so a
 * long session walks through the whole taste pool instead of asking the same
 * two artists again and again.
 */
export function pickTasteArtistsForPass(
    ranked: readonly TasteArtist[],
    pass: number,
    count: number,
): TasteArtist[] {
    if (ranked.length <= count) return [...ranked]
    const start = (Math.max(0, pass) * count) % ranked.length
    return Array.from(
        { length: count },
        (_, i) => ranked[(start + i) % ranked.length],
    )
}
