import { QueryType, type SearchResult } from 'discord-player'
import { warnLog } from '@lucky/shared/utils'
import type { CustomClient } from '../../types'
import {
    SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS,
    TEXT_SEARCH_BLOCKED_EXTRACTORS,
} from '../../functions/music/commands/play/handlers/resolveProvider'
import { isUrl } from '../../functions/music/commands/play/queryUtils'
import { isHostedYoutubeEnabled } from '../../config/featureFlags'

type RequestedBy = NonNullable<
    Parameters<CustomClient['player']['search']>[1]
>['requestedBy']

const hasTracks = (result: SearchResult | null | undefined): boolean =>
    Boolean(result?.tracks?.length)

/**
 * Searches a query the way /play does, for callers that search without
 * playing (dashboard, recap mix, server playlist).
 *
 * Engine AUTO sends plain text to SpotifyExtractor first (its validate()
 * claims any text), and discord-player does not try the next extractor when
 * Spotify is empty or blocked by a 429. So a plain text query that finds
 * nothing, or throws, is retried on YouTube (when hosted) and SoundCloud with
 * the same block lists as the /play fallback arms. URLs resolve to a known
 * target and are not retried. When every arm misses, the primary result is
 * returned, or the primary error rethrown when that search threw.
 */
export async function searchTextWithFallbacks(
    client: CustomClient,
    query: string,
    requestedBy?: RequestedBy,
    logLabel = 'Fallback search failed',
): Promise<SearchResult | undefined> {
    let result: SearchResult | undefined
    let primaryError: unknown
    try {
        result = await client.player.search(query, { requestedBy })
    } catch (error) {
        primaryError = error
    }
    // Trimmed so a pasted link with stray spaces still counts as a link.
    if (hasTracks(result) || isUrl(query.trim())) {
        if (primaryError !== undefined) throw primaryError
        return result
    }

    const fallbackEngines = isHostedYoutubeEnabled()
        ? [QueryType.YOUTUBE_SEARCH, QueryType.SOUNDCLOUD_SEARCH]
        : [QueryType.SOUNDCLOUD_SEARCH]
    for (const searchEngine of fallbackEngines) {
        try {
            const fallback = await client.player.search(query, {
                requestedBy,
                searchEngine,
                blockExtractors:
                    searchEngine === QueryType.SOUNDCLOUD_SEARCH
                        ? SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS
                        : TEXT_SEARCH_BLOCKED_EXTRACTORS,
            })
            if (fallback && hasTracks(fallback)) return fallback
        } catch (error) {
            warnLog({
                message: logLabel,
                data: { query, searchEngine, error: String(error) },
            })
        }
    }
    if (primaryError !== undefined) throw primaryError
    return result
}
