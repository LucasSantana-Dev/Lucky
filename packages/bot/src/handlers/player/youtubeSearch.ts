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

/**
 * Top YouTube hits for a query, for the caller to validate.
 *
 * Tries youtubei.js first: a search through yt-dlp spawns a Python process
 * and took 1.8 to 2.1 s of a 4.3 to 4.7 s Spotify play start (prod logs,
 * 2026-11-27), all of it before the stream itself could start. The
 * Innertube instance is already up inside the bot, so its search is a
 * single request. An error or an empty answer falls back to the yt-dlp
 * search, which keeps the old behavior as the safety net.
 */
export async function searchYouTubeCandidates(
    query: string,
): Promise<YouTubeSearchResult> {
    try {
        const candidates = await searchYoutubeiCandidates(
            query,
            5,
            YOUTUBEI_FAST_SEARCH_TIMEOUT_MS,
        )
        if (candidates.length > 0) return { candidates, via: 'youtubei' }
    } catch (error) {
        debugLog({
            message: 'YouTube search: youtubei failed, using yt-dlp',
            data: { error: (error as Error).message },
        })
    }
    return { candidates: await searchYtDlpCandidates(query), via: 'yt-dlp' }
}
