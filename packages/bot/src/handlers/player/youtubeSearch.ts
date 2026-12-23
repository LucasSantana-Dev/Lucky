import { debugLog } from '@lucky/shared/utils'
import { searchYoutubeiCandidates } from './youtubeiSearch'
import { searchYtDlpCandidates } from './ytdlpProcess'
import type { YtSearchCandidate } from './ytdlpProcess'
import { isYoutubeSearchStalled } from '../../services/musicRecommendation/autoplay/youtubeSearchBreaker'

/**
 * Budget for the in-process search before falling back to yt-dlp. Innertube
 * search is one HTTP round trip (~0.6 s measured, see youtubeiSearch),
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

const AGE_GATED_ALTERNATION = `(?:${AGE_GATED_WORDS.join('|')})`
// A hyphen glued to the next word goes with the removed word, so
// "Sex-Pistols" leaves "Pistols" and not "-Pistols".
const AGE_GATED_RE = new RegExp(
    `(^|[^\\p{L}\\p{N}])${AGE_GATED_ALTERNATION}(?:-(?=[\\p{L}\\p{N}]))?(?=$|[^\\p{L}\\p{N}])`,
    'giu',
)
const MENTIONS_AGE_GATED_RE = new RegExp(
    `(^|[^\\p{L}\\p{N}])${AGE_GATED_ALTERNATION}(?=$|[^\\p{L}\\p{N}])`,
    'iu',
)

/**
 * The query without the words that trigger YouTube's age check, or null when
 * it has none (or no letter or digit would be left).
 */
export function withoutAgeGatedWords(query: string): string | null {
    const trimmed = query.trim()
    const removed = trimmed.replace(AGE_GATED_RE, '$1 ')
    if (removed === trimmed) return null
    const stripped = removed
        .split(/\s+/)
        // Drop what removal left behind: a lone comma, dash or "!".
        .filter((token) => /[\p{L}\p{N}]/u.test(token))
        .join(' ')
        .replace(/^[^\p{L}\p{N}]+/u, '')
        .trim()
    return stripped || null
}

// A hit from the retry has to carry the removed word in its title or
// channel: without it, "Violencia y Llantas" alone passes the 3-of-4 title
// gate of pickYouTubeCandidate and could be a different song.
function mentionsAgeGatedWord(candidate: YtSearchCandidate): boolean {
    return MENTIONS_AGE_GATED_RE.test(`${candidate.title} ${candidate.channel}`)
}

async function searchYoutubeiFast(
    query: string,
): Promise<YtSearchCandidate[] | null> {
    // yt-dlp still answers while the in-process search hangs.
    if (isYoutubeSearchStalled()) return null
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
    const searches = ungated
        ? [
              { q: query, keep: () => true },
              { q: ungated, keep: mentionsAgeGatedWord },
          ]
        : [{ q: query, keep: () => true }]

    for (const { q, keep } of searches) {
        const candidates = (await searchYoutubeiFast(q))?.filter(keep)
        if (candidates?.length) return { candidates, via: 'youtubei' }
    }

    let firstError: unknown = null
    for (const { q, keep } of searches) {
        try {
            const candidates = (await searchYtDlpCandidates(q)).filter(keep)
            if (candidates.length > 0) return { candidates, via: 'yt-dlp' }
        } catch (error) {
            firstError ??= error
        }
    }
    if (firstError) throw firstError
    return { candidates: [], via: 'yt-dlp' }
}
