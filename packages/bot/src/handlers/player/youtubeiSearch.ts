import { isHostedYoutubeEnabled } from '../../config/featureFlags'
import { withTimeout } from './withTimeout'
import type { YtSearchCandidate } from './ytdlpProcess'

// YouTube search through youtubei.js (the Innertube instance
// discord-player-youtubei creates when it activates). Streaming always goes
// through the bridge (yt-dlp, then SoundCloud); this module only searches.
//
// The package ships ESM only, so it is loaded on first use rather than
// imported at the top (ts-jest's CommonJS transform cannot load it).

// Innertube search is one HTTP round trip (measured ~0.6 s).
export const YOUTUBEI_SEARCH_TIMEOUT_MS = 4_000

const KILL_SWITCH_ERROR = 'youtubei: YouTube disabled (HOSTED_YOUTUBE_ENABLED)'

type SearchVideoNode = {
    video_id?: unknown
    title?: { toString(): string }
    author?: { name?: string }
    duration?: { seconds?: number }
}

async function getTube() {
    const { getInnertube } = await import('discord-player-youtubei')
    // Returns the singleton the registered extractor already created; the
    // empty options object is required (getInnertube reads options.cookie).
    return getInnertube({})
}

/**
 * Makes the shared YouTube client a new visitor, to get out of a search
 * block. The block seems to follow the visitor, not the address: on
 * 2026-12-22, while this client's searches hung, yt-dlp searched fine from
 * the same machine. The client itself keeps one visitor until the bot restarts.
 */
export async function renewYoutubeSession(): Promise<void> {
    const tube = await getTube()
    const { create } = tube.constructor as unknown as {
        create(options: { retrieve_player: boolean }): Promise<typeof tube>
    }
    const fresh = await create({ retrieve_player: false })
    // The browser name goes in both the body and a header: they have to match.
    tube.session.context = fresh.session.context
    tube.session.user_agent = fresh.session.user_agent
}

/**
 * Top YouTube video hits for a query through youtubei.js, in the shape the
 * yt-dlp search returns so pickYouTubeCandidate can validate them.
 */
export async function searchYoutubeiCandidates(
    query: string,
    limit = 5,
    timeoutMs = YOUTUBEI_SEARCH_TIMEOUT_MS,
): Promise<YtSearchCandidate[]> {
    if (!query.trim()) throw new Error('youtubei search: empty query')
    if (!isHostedYoutubeEnabled()) throw new Error(KILL_SWITCH_ERROR)
    const results = await withTimeout(
        getTube().then((tube) => tube.search(query, { type: 'video' })),
        timeoutMs,
        'youtubei search',
    )
    const candidates: YtSearchCandidate[] = []
    for (const node of results.videos as unknown as SearchVideoNode[]) {
        if (typeof node.video_id !== 'string' || !node.title) continue
        candidates.push({
            id: node.video_id,
            title: node.title.toString(),
            channel: node.author?.name ?? '',
            durationSec: node.duration?.seconds ?? null,
        })
        if (candidates.length >= limit) break
    }
    return candidates
}
