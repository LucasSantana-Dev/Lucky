/**
 * Name helpers for the Discover tab, which mixes names from three places:
 * Spotify (already clean), saved preferences (often typed or stored in
 * lowercase by the bot, "marilia mendonça") and track history authors
 * (YouTube channel names, "Taylor Swift - Topic", "TheWeekndVEVO",
 * "Drake feat. Future").
 */

// A second credit starts here; only the first artist is kept. "&" and "e"
// are not cut: duos like "Bruno & Marrone" or "Henrique e Juliano" are one
// act, and a collab like "Drake & Future" still resolves to Drake on Spotify.
const EXTRA_CREDIT_RE = /\s+(?:feat\.?|ft\.?|featuring|x|vs\.?)\s+|\s*[,;/]\s*/i

/**
 * The main artist behind a history `author` field, or '' when nothing is
 * left. Drops YouTube's channel suffixes and any featured credit, so
 * "Drake feat. Future" and "Drake - Topic" both give "Drake".
 */
export function primaryArtistFromAuthor(author: string): string {
    const cleaned = author
        .replaceAll(/\s{0,3}-\s{0,3}topic\b/gi, '')
        .replaceAll(/\s{0,3}vevo\b/gi, '')
        .replaceAll(/\s*\((?:official|oficial)[^)]*\)/gi, '')
        .replaceAll(/\s+(?:official|oficial)\s*$/gi, '')
        .replaceAll(/\s{2,}/g, ' ')
        .trim()
    const cut = cleaned.search(EXTRA_CREDIT_RE)
    return (cut > 0 ? cleaned.slice(0, cut) : cleaned).trim()
}

// Words kept in lowercase inside a name, except as the first word.
const SMALL_WORDS = new Set([
    'a',
    'as',
    'o',
    'os',
    'e',
    'de',
    'da',
    'das',
    'do',
    'dos',
    'del',
    'la',
    'el',
    'y',
    'and',
    'of',
    'the',
])

/**
 * Title case for a name typed all in lowercase ("marilia mendonça" becomes
 * "Marilia Mendonça"). A name with any capital letter is left as written,
 * since "MC Ryan SP" or "iDKHOW" carry their own casing. Spotify's spelling
 * wins over this whenever the name is matched there.
 */
export function capitalizeArtistName(name: string): string {
    if (typeof name !== 'string') return name
    const trimmed = name.trim()
    if (trimmed !== trimmed.toLowerCase()) return trimmed
    if (trimmed === trimmed.toUpperCase()) return trimmed
    return trimmed
        .split(/(\s+)/)
        .map((part, i) => {
            if (/^\s+$/.test(part) || part === '') return part
            if (i > 0 && SMALL_WORDS.has(part)) return part
            return part.charAt(0).toUpperCase() + part.slice(1)
        })
        .join('')
}
