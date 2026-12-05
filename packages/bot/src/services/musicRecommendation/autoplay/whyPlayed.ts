import type { TFunction } from 'i18next'
import type { WhyPlayed } from '@lucky/shared/types'
import { cleanAuthor } from '../../../utils/music/searchQueryCleaner'
import { primaryArtistName } from '../../../utils/music/trackNormalization'
import type {
    RecommendationBasis,
    RecommendationSource,
} from './recommendationBasis'

export type { WhyPlayed }

/** Sources that start from the song playing when the pick was made. */
const SIMILAR_SOURCES: ReadonlySet<RecommendationSource> = new Set([
    'seed-similar',
    'spotify-rec',
    'lastfm-similar',
    'lastfm-genre-fallback',
    'artist-fallback',
])

const LASTFM_SOURCES: ReadonlySet<RecommendationSource> = new Set([
    'lastfm-loved',
    'lastfm-profile',
])

/** Longest name or title kept in the sentence. */
const MAX_PART = 60

function short(value: string): string {
    const clean = value.trim()
    return clean.length > MAX_PART ? `${clean.slice(0, MAX_PART - 1)}…` : clean
}

export interface WhyPlayedContext {
    /** The song playing when autoplay picked this one. */
    seedTitle?: string
    /** Display name of the person whose Last.fm or Spotify was read. */
    requesterName?: string
}

/**
 * The strongest reason a pick can be explained by, in a fixed order:
 * someone asked for more of the artist, someone liked the song, someone
 * likes the artist, the taste of the call, the previous song, a linked
 * account, the server genre. Negative signals are never a reason, and only
 * Last.fm and Spotify name a person (they linked the account themselves).
 */
/** Reasons people in the call gave: "more of", a liked song, a liked artist. */
function whyFromPeople(
    basis: RecommendationBasis,
    artist: string,
): WhyPlayed | null {
    const signals = new Set(basis.signals)
    if (artist && signals.has('preferred artist')) {
        return { kind: 'preferredArtist', artist }
    }
    if (signals.has('liked track')) return { kind: 'likedTrack' }
    if (artist && signals.has('liked artist track')) {
        return { kind: 'likedArtist', artist }
    }
    return null
}

/** Reasons that come from where the pick was found. */
function whyFromSource(
    basis: RecommendationBasis,
    ctx: WhyPlayedContext,
): WhyPlayed | null {
    const { source } = basis
    if (source === 'taste-artist') return { kind: 'taste' }
    const seed = ctx.seedTitle ? short(ctx.seedTitle) : ''
    if (
        seed &&
        !basis.replay &&
        !basis.station &&
        SIMILAR_SOURCES.has(source)
    ) {
        return { kind: 'similar', song: seed }
    }
    const name = ctx.requesterName ? short(ctx.requesterName) : ''
    if (name && LASTFM_SOURCES.has(source)) return { kind: 'lastfm', name }
    if (name && source === 'spotify-taste') return { kind: 'spotify', name }
    if (source === 'genre-tag' && basis.genre) {
        return { kind: 'genre', genre: short(basis.genre) }
    }
    return null
}

/**
 * The strongest reason a pick can be explained by, in a fixed order:
 * someone asked for more of the artist, someone liked the song, someone
 * likes the artist, the taste of the call, the previous song, a linked
 * account, the server genre. Negative signals are never a reason, and only
 * Last.fm and Spotify name a person (they linked the account themselves).
 */
export function buildWhyPlayed(
    basis: RecommendationBasis,
    author: string | undefined,
    ctx: WhyPlayedContext = {},
): WhyPlayed {
    const artist = short(primaryArtistName(cleanAuthor(author ?? '')))
    return (
        whyFromPeople(basis, artist) ??
        whyFromSource(basis, ctx) ?? { kind: 'autoplay' }
    )
}

const KINDS = new Set<WhyPlayed['kind']>([
    'preferredArtist',
    'likedTrack',
    'likedArtist',
    'taste',
    'similar',
    'lastfm',
    'spotify',
    'genre',
    'autoplay',
])

/** Reads a stored reason back from track metadata; null when absent or bad. */
export function readWhyPlayed(value: unknown): WhyPlayed | null {
    if (typeof value !== 'object' || value === null) return null
    const kind = (value as { kind?: unknown }).kind
    if (typeof kind !== 'string' || !KINDS.has(kind as WhyPlayed['kind'])) {
        return null
    }
    const why = value as Record<string, unknown>
    for (const field of ['artist', 'song', 'name', 'genre']) {
        if (field in why && typeof why[field] !== 'string') return null
    }
    return value as WhyPlayed
}

/** The sentence for the card, in the server's language. */
export function describeWhyPlayed(t: TFunction, why: WhyPlayed): string {
    switch (why.kind) {
        case 'preferredArtist':
            return t('music.whyPlayed.preferredArtist', { artist: why.artist })
        case 'likedArtist':
            return t('music.whyPlayed.likedArtist', { artist: why.artist })
        case 'similar':
            return t('music.whyPlayed.similar', { song: why.song })
        case 'lastfm':
            return t('music.whyPlayed.lastfm', { name: why.name })
        case 'spotify':
            return t('music.whyPlayed.spotify', { name: why.name })
        case 'genre':
            return t('music.whyPlayed.genre', { genre: why.genre })
        default:
            return t(`music.whyPlayed.${why.kind}`)
    }
}
