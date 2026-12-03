/**
 * Where one credited artist ends in an author string. Kept free of
 * imports so every music helper (and their mocks) can share it.
 */

// Artists whose own name has a comma. Spotify joins several credited
// artists with ", ", so a comma usually means a second artist; these are
// the exceptions, kept whole ("Tyler, The Creator" is not "Tyler").
const COMMA_ARTISTS: readonly string[] = [
    'tyler, the creator',
    'earth, wind & fire',
    'crosby, stills, nash & young',
    'crosby, stills & nash',
    'emerson, lake & palmer',
    'blood, sweat & tears',
    'peter, bjorn and john',
    'black country, new road',
    'now, now',
    'bell, book & candle',
    'nash, crosby & stills',
    'lake, emerson & palmer',
    'wind, sand and stars',
]

/**
 * The first credited artist of an author string: "A, B" and "A / B" give
 * "A". A name with its own comma ("Tyler, The Creator") or a slash with no
 * spaces ("AC/DC") is one artist and stays whole. Feature credits ("feat.")
 * are left to the caller.
 */
export function firstCreditedArtist(author: string): string {
    const trimmed = author.trim()
    const lower = trimmed.toLowerCase()
    for (const name of COMMA_ARTISTS) {
        if (lower === name || lower.startsWith(`${name},`)) {
            return trimmed.slice(0, name.length)
        }
    }
    const comma = trimmed.indexOf(',')
    const slash = trimmed.search(/\s\/\s/)
    const cuts = [comma, slash].filter((i) => i > 0)
    return (cuts.length ? trimmed.slice(0, Math.min(...cuts)) : trimmed).trim()
}
