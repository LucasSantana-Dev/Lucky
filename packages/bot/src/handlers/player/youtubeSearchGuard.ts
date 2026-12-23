import { QueryType } from 'discord-player'
import type {
    BaseExtractor,
    ExtractorInfo,
    ExtractorSearchContext,
} from 'discord-player'
import { debugLog, warnLog } from '@lucky/shared/utils'
import { TimeoutError, withTimeout } from '@lucky/shared/utils/async'
import {
    isYoutubeSearchStalled,
    recordYoutubeSearch,
    setYoutubeProbe,
} from '../../services/musicRecommendation/autoplay/youtubeSearchBreaker'
import { renewYoutubeSession } from './youtubeiSearch'

/**
 * Ceiling for a text search on the YouTube extractor. The slowest of 4,080
 * searches that answered took 4.06 s and 95% took under 1 s (Sentry spans,
 * 2026-12-16 to 12-23). When YouTube stops answering, the extractor itself
 * waits without limit: a /play took 15 to 20 s before SoundCloud was asked.
 */
export const YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS = 4_000

function isTextSearch(
    query: string,
    { type }: ExtractorSearchContext,
): boolean {
    return (
        type !== QueryType.YOUTUBE_PLAYLIST &&
        type !== QueryType.YOUTUBE_VIDEO &&
        !/^https?:\/\//i.test(query)
    )
}

/** Says how a search that was given up on ended, to find out why it hung. */
function logLateEnding(
    search: Promise<ExtractorInfo>,
    startedAt: number,
): void {
    const log = (outcome: 'answered' | 'failed', error?: unknown): void => {
        const cause = (error as { cause?: { code?: string } } | undefined)
            ?.cause
        warnLog({
            message: 'YouTube search: a search given up on has ended',
            data: {
                outcome,
                ms: Date.now() - startedAt,
                ...(error === undefined
                    ? {}
                    : { error: String(error), code: cause?.code }),
            },
        })
    }
    search.then(
        () => log('answered'),
        (error: unknown) => log('failed', error),
    )
}

/** A block may also refuse the new session: the search is checked anyway. */
async function tryNewSession(): Promise<void> {
    try {
        await withTimeout(
            renewYoutubeSession(),
            YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS,
            'YouTube session',
        )
    } catch (error) {
        debugLog({ message: 'YouTube search: no new session', error })
    }
}

/**
 * Bounds the extractor's text searches and stops asking while YouTube is
 * silent (youtubeSearchBreaker), so the caller moves on to the next source.
 * The last search asked is repeated in the background, as a new visitor, to
 * see it is back.
 * Links keep the extractor's own behavior: a long playlist takes many pages.
 */
export function guardYoutubeSearch(extractor: BaseExtractor): void {
    const handle = extractor.handle.bind(extractor)
    const bounded = (search: Promise<ExtractorInfo>): Promise<ExtractorInfo> =>
        withTimeout(
            search,
            YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS,
            'YouTube search',
        )
    extractor.handle = async (query, context) => {
        if (!isTextSearch(query, context)) return handle(query, context)
        if (isYoutubeSearchStalled()) {
            throw new Error('YouTube search is not answering, not asked')
        }
        setYoutubeProbe(async () => {
            await tryNewSession()
            return bounded(handle(query, context))
        })
        const startedAt = Date.now()
        const search = handle(query, context)
        try {
            const result = await bounded(search)
            recordYoutubeSearch()
            return result
        } catch (error) {
            recordYoutubeSearch(error)
            if (error instanceof TimeoutError) logLateEnding(search, startedAt)
            throw error
        }
    }
}
