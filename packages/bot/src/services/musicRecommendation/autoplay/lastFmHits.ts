import type { Track } from 'discord-player'
import type { TrackHistoryEntry } from '@lucky/shared/services'
import { primaryArtistKey } from '../../../utils/music/trackNormalization'
import { cleanAuthor } from '../../../utils/music/searchQueryCleaner'
import { normalizeTrackKey } from './scoringUtils'

/**
 * Text searches for a Last.fm song (profile, loved, similar, genre tag) return
 * lyric re-uploads, sped-up and chipmunk edits, fan remixes and other songs
 * by unrelated channels next to the real track. With Spotify blocked the
 * YouTube arm answers, and every one of those hits used to become a
 * candidate ("Alvin e os Esquilos cantam Link do Zap", 2026-12-01). Keep the
 * first hit credited to the artist Last.fm named, like the seed-similar spine
 * does since #3042.
 */
export const LASTFM_HITS_PER_SEARCH = 1

function artistKey(name: string | undefined): string {
    return primaryArtistKey(cleanAuthor(name ?? ''))
}

export function isByArtist(track: Track, artist: string): boolean {
    const expected = artistKey(artist)
    return expected !== '' && artistKey(track.author) === expected
}

export function hitsByArtist(
    tracks: readonly Track[],
    artist: string,
    limit = LASTFM_HITS_PER_SEARCH,
): Track[] {
    return tracks.filter((track) => isByArtist(track, artist)).slice(0, limit)
}

/**
 * Last.fm scrobbles what the bot played for every linked listener, autoplay
 * picks included (#3505), so a listener's recent tracks hand the autoplay its
 * own picks back as "your profile". Drop the seeds this guild only ever heard
 * from the autoplay; a song someone requested stays a seed.
 */
export function withoutAutoplayEchoes<
    T extends { artist: string; title: string },
>(seeds: readonly T[], history: readonly TrackHistoryEntry[] | undefined): T[] {
    if (!history || history.length === 0) return [...seeds]
    const autoplayOnly = new Set<string>()
    const requested = new Set<string>()
    for (const entry of history) {
        const key = normalizeTrackKey(entry.title, entry.author)
        if (entry.isAutoplay) autoplayOnly.add(key)
        else requested.add(key)
    }
    for (const key of requested) autoplayOnly.delete(key)
    if (autoplayOnly.size === 0) return [...seeds]
    return seeds.filter(
        (seed) => !autoplayOnly.has(normalizeTrackKey(seed.title, seed.artist)),
    )
}
