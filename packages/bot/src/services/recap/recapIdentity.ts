import type { RecapIdentity } from '@lucky/shared/services'
import { cleanAuthor, cleanTitle } from '../../utils/music/searchQueryCleaner'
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
        const key = primaryArtistKey(author)
        if (!key) return { key: `raw:${author}`, name: author }
        return { key, name: primaryArtistName(author) }
    },
}
