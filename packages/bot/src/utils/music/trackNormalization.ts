import { cleanTitle, cleanAuthor } from './searchQueryCleaner'
import { firstCreditedArtist } from './artistCredits'

function stripFeaturing(author: string): string {
    const lower = author.toLowerCase()
    for (const kw of [' feat ', ' ft ', ' con ', ' with ']) {
        const idx = lower.indexOf(kw)
        if (idx >= 0) return author.slice(0, idx)
    }
    return author
}

/** First credited artist: "A, B" / "A feat B" / "A - Topic" → "A". */
export function primaryArtist(author: string): string {
    return stripFeaturing(cleanAuthor(author).split(',')[0] ?? '').trim()
}

const EXTRA_CREDIT_RE = /;|\s\(?(?:feat\.|ft\.|(?:feat|ft|featuring)\s)/i

/**
 * Lowercased artist identity for same-artist checks and per-artist caps.
 * Also cuts "feat." / "ft." / "featuring" / ";" credits, bare or in
 * parentheses, which `primaryArtist` keeps: that one feeds
 * `normalizeTrackKey`, and changing it would orphan stored vote keys.
 * NFC so a composed and a decomposed "é" from two providers are one artist.
 */
export function primaryArtistKey(author: string): string {
    return primaryArtistName(author).normalize('NFC').toLowerCase()
}

/** `primaryArtistKey` with the original casing, for artist lookups. */
export function primaryArtistName(author: string): string {
    // firstCreditedArtist, not primaryArtist's bare comma split: "Tyler,
    // The Creator" is one artist in the taste profile and the rankings.
    const primary = stripFeaturing(
        firstCreditedArtist(cleanAuthor(author)),
    ).trim()
    const cut = primary.search(EXTRA_CREDIT_RE)
    return (cut >= 0 ? primary.slice(0, cut) : primary).trim()
}

export function normalizeTrackKey(title?: string, author?: string): string {
    const cleanedTitle = title ? cleanTitle(title) : ''
    const primaryAuthor = author ? primaryArtist(author) : ''
    return `${normalizeText(cleanedTitle)}::${normalizeText(primaryAuthor)}`
}

export function normalizeText(value?: string): string {
    return (value ?? '')
        .normalize('NFKC')
        .toLowerCase()
        .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, '')
        .trim()
}

export const FUZZY_TITLE_THRESHOLD = 0.82

const GENRE_FAMILIES = {
    rap_hiphop: ['hip hop', 'rap', 'trap', 'drill', 'gangster rap', 'g-funk'],
    rnb_soul: ['r&b', 'soul', 'neo soul'],
    electronic: [
        'edm',
        'house',
        'techno',
        'trance',
        'dubstep',
        'drum and bass',
        'electro',
        'synthwave',
    ],
    rock_metal: ['rock', 'metal', 'punk', 'grunge', 'alternative'],
    pop: ['pop', 'dance pop', 'latin pop', 'k-pop', 'indie pop'],
    latin: [
        'reggaeton',
        'forró',
        'samba',
        'bossa nova',
        'latin trap',
        'trap latino',
    ],
    country_folk: ['country', 'folk', 'bluegrass'],
    jazz_classical: ['jazz', 'classical', 'orchestral'],
    world: ['afrobeat', 'desi', 'bhangra'],
    ambient_chill: ['lofi', 'chillwave', 'downtempo', 'ambient'],
}

export function getGenreFamilies(genres: string[]): Set<string> {
    const families = new Set<string>()
    const lowerGenres = genres.map((g) => g.toLowerCase())

    for (const [family, keywords] of Object.entries(GENRE_FAMILIES)) {
        for (const keyword of keywords) {
            if (lowerGenres.some((g) => g.includes(keyword))) {
                families.add(family)
                break
            }
        }
    }

    return families
}

export function calculateGenreFamilyPenalty(
    currentGenres: string[],
    candidateGenres: string[],
): number {
    const currentFamilies = getGenreFamilies(currentGenres)
    const candidateFamilies = getGenreFamilies(candidateGenres)

    if (currentFamilies.size === 0 || candidateFamilies.size === 0) {
        return -0.1
    }

    for (const family of currentFamilies) {
        if (candidateFamilies.has(family)) {
            return 0
        }
    }

    const strongGenres = ['rap_hiphop', 'rock_metal', 'latin']
    const isStrongGenre = Array.from(currentFamilies).some((f) =>
        strongGenres.includes(f),
    )

    return isStrongGenre ? -0.6 : -0.3
}
