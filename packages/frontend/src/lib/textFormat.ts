const UPPER_WORDS = new Set(['r&b', 'edm', 'dj', 'uk', 'us', 'lofi'])

/**
 * Display form of a lowercase label the backend normalized, such as a genre:
 * "hip-hop" -> "Hip-Hop", "r&b" -> "R&B", "drum and bass" -> "Drum And Bass".
 * Only for display: stored and sent values stay as they are.
 */
export function titleCase(value: string): string {
    return value
        .split(/(\s+|-)/)
        .map((part) => {
            const lower = part.toLowerCase()
            if (UPPER_WORDS.has(lower)) return lower.toUpperCase()
            return part.charAt(0).toUpperCase() + part.slice(1)
        })
        .join('')
}

/** "LASTFM_GENRE_FALLBACK" -> "Lastfm genre fallback": a last-resort label. */
export function humanizeEnum(value: string): string {
    const words = value.toLowerCase().split('_').filter(Boolean).join(' ')
    return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * Display form of a name typed by people or returned lowercased by a search
 * ("marilia mendonça" -> "Marilia Mendonça"). A name with any capital letter
 * ("DUDA BEAT", "J. Cole") is kept as written.
 */
export function displayName(value: string): string {
    return value === value.toLowerCase() ? titleCase(value) : value
}
