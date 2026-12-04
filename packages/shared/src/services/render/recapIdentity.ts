import type { RecapIdentity } from '../weeklyRecap'
import { cleanAuthor, cleanTitle } from '../../utils/music/searchQueryCleaner'
import { normalizeArtistKey } from '../../utils/artistKey'
import {
    normalizeTrackKey,
    primaryArtistKey,
    primaryArtistName,
} from '../../utils/music/trackNormalization'

/**
 * The bot's notion of "same song" and "same artist" for the recap ranking:
 * the key the dedupe and votes already use, so "Song (Official Video)" by
 * "ArtistVEVO" and "Song" by "Artist - Topic" add up. When the title or the
 * author normalizes to nothing (only emoji or symbols, or blank), the raw pair
 * is the key, so two such tracks are not merged into one.
 *
 * Artists are keyed like the taste preferences (normalizeArtistKey): case,
 * spaces, punctuation and full-width forms do not split one artist, so
 * "Milo j" and "MILO J" rank as one entry. Accents are kept: "Beyoncé" and
 * "Beyonce" are never merged by this rule.
 */
export const recapIdentity: RecapIdentity = {
    track(title, author) {
        const key = normalizeTrackKey(title, author)
        const [cleanKeyTitle, cleanKeyAuthor] = key.split('::')
        if (!cleanKeyTitle || !cleanKeyAuthor) {
            return {
                key: `raw:${JSON.stringify([title, author])}`,
                title,
                author,
            }
        }
        return {
            key,
            title: cleanTitle(title) || title,
            author: cleanAuthor(author) || author,
        }
    },
    artist(author) {
        const name = primaryArtistName(author)
        const key = normalizeArtistKey(name)
        if (!primaryArtistKey(author) || !key) {
            return { key: `raw:${author}`, name: author }
        }
        return { key, name }
    },
}

/**
 * Ranks raw history rows (one per stored author spelling) as artists: rows
 * of one artist add up, and the entry shows the spelling with the most plays,
 * so "MILO J" (3) and "Milo j" (40) show once as "Milo j" with 43. Ties keep
 * the spelling seen first; entries tied on plays sort by name.
 */
export function rankArtists(
    rows: ReadonlyArray<{ author: string; plays: number }>,
    limit: number,
): Array<{ name: string; plays: number }> {
    const byKey = new Map<
        string,
        { plays: number; spellings: Map<string, number> }
    >()
    for (const row of rows) {
        const { key, name } = recapIdentity.artist(row.author)
        const entry = byKey.get(key) ?? { plays: 0, spellings: new Map() }
        entry.plays += row.plays
        entry.spellings.set(name, (entry.spellings.get(name) ?? 0) + row.plays)
        byKey.set(key, entry)
    }
    return [...byKey.values()]
        .map((entry) => {
            let name = ''
            let best = -1
            for (const [spelling, plays] of entry.spellings) {
                if (plays > best) {
                    name = spelling
                    best = plays
                }
            }
            return { name, plays: entry.plays }
        })
        .sort((a, b) =>
            b.plays !== a.plays
                ? b.plays - a.plays
                : a.name < b.name
                  ? -1
                  : a.name > b.name
                    ? 1
                    : 0,
        )
        .slice(0, Math.max(0, limit))
}
