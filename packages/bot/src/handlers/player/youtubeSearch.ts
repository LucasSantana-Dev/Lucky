import { debugLog } from '@lucky/shared/utils'
import { searchYoutubeiCandidates } from './youtubeiNativeStream'
import { searchYtDlpCandidates } from './ytdlpProcess'
import type { YtSearchCandidate } from './ytdlpProcess'

/**
 * Budget for the in-process search before falling back to yt-dlp. Innertube
 * search is one HTTP round trip (~0.6 s measured, see youtubeiNativeStream),
 * so 2 s is generous and caps what a hanging call can add.
 */
export const YOUTUBEI_FAST_SEARCH_TIMEOUT_MS = 2_000

export type YouTubeSearchVia = 'youtubei' | 'yt-dlp'

export type YouTubeSearchResult = {
    candidates: YtSearchCandidate[]
    via: YouTubeSearchVia
}

// Words that make a logged-out YouTube search answer with an age check
// ("Confirme sua idade") and zero videos, while the same song is found once
// the word is left out. Seen on "Sexo, Violencia y Llantas" (ROSALÍA),
// "Sexo" (Foto em Grupo) and "Sex and House" (2026-11-23 to 2026-12-03); all
// three plays ended "not found" after the Spotify autocomplete suggested them.
const AGE_GATED_WORDS = [
    'sex',
    'sexo',
    'sexual',
    'porn',
    'porno',
    'xxx',
    'nsfw',
]

const AGE_GATED_RE = new RegExp(
    `(^|[^\\p{L}\\p{N}])(?:${AGE_GATED_WORDS.join('|')})(?=$|[^\\p{L}\\p{N}])`,
    'giu',
)

/**
 * The query without the words that trigger YouTube's age check, or null when
 * it has none (or nothing would be left). The video title still carries the
 * word, so pickYouTubeCandidate validates the hit against the full title.
 */
export function withoutAgeGatedWords(query: string): string | null {
    const stripped = query
        .replace(AGE_GATED_RE, '$1')
        .replace(/\s*,\s*(?=,|$)/g, '')
        .replace(/^[\s,]+/, '')
        .replace(/\s{2,}/g, ' ')
        .trim()
    if (stripped === query.trim() || !stripped) return null
    return stripped
}

async function searchYoutubeiFast(
    query: string,
): Promise<YtSearchCandidate[] | null> {
    try {
        const candidates = await searchYoutubeiCandidates(
            query,
            5,
            YOUTUBEI_FAST_SEARCH_TIMEOUT_MS,
        )
        return candidates.length > 0 ? candidates : null
    } catch (error) {
        debugLog({
            message: 'YouTube search: youtubei failed, using yt-dlp',
            data: { error: (error as Error).message },
        })
        return null
    }
}

/**
 * Top YouTube hits for a query, for the caller to validate.
 *
 * Tries youtubei.js first: a search through yt-dlp spawns a Python process
 * and took 1.8 to 2.1 s of a 4.3 to 4.7 s Spotify play start (prod logs,
 * 2026-11-27), all of it before the stream itself could start. The
 * Innertube instance is already up inside the bot, so its search is a
 * single request. An error or an empty answer falls back to the yt-dlp
 * search, which keeps the old behavior as the safety net.
 *
 * A query with an age-gated word ("Sexo") gets zero results from YouTube
 * without login, so when the original query finds nothing it is retried
 * without that word, first on youtubei and then on yt-dlp.
 */
export async function searchYouTubeCandidates(
    query: string,
): Promise<YouTubeSearchResult> {
    const ungated = withoutAgeGatedWords(query)
    const queries = ungated ? [query, ungated] : [query]

    for (const q of queries) {
        const candidates = await searchYoutubeiFast(q)
        if (candidates) return { candidates, via: 'youtubei' }
    }

    let firstError: unknown = null
    for (const q of queries) {
        try {
            const candidates = await searchYtDlpCandidates(q)
            if (candidates.length > 0) return { candidates, via: 'yt-dlp' }
        } catch (error) {
            firstError ??= error
        }
    }
    if (firstError) throw firstError
    return { candidates: [], via: 'yt-dlp' }
}
