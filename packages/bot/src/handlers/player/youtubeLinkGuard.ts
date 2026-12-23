import { QueryType } from 'discord-player'
import type { BaseExtractor } from 'discord-player'
import { isHost } from '../../utils/general/urlHost'

const YOUTUBE_HOSTS = [
    'youtube.com',
    'youtu.be',
    'youtube-nocookie.com',
    'youtubekids.com',
]

function isWebLink(query: string): boolean {
    try {
        return /^https?:$/.test(new URL(query).protocol)
    } catch {
        return false
    }
}

/**
 * The YouTube extractor accepts every string and is asked before the
 * attachment extractor, so it took direct audio links ("https://host/a.mp3")
 * and failed on them. This leaves those links to the extractors after it.
 *
 * discord-player types a link as ARBITRARY when it knows no site for the host.
 * That covers YouTube hosts it does not list ("www.youtu.be") and text that
 * parses as a URL ("Artist: Song"): YouTube still takes both. Links of other
 * types stay with YouTube too: the next extractor, SoundCloud, would search an
 * artist page address as if it were a song name.
 */
export function leaveDirectLinks(extractor: BaseExtractor): void {
    const { validate } = extractor
    extractor.validate = (query, type) => {
        if (
            type === QueryType.ARBITRARY &&
            isWebLink(query) &&
            !isHost(query, ...YOUTUBE_HOSTS)
        ) {
            return Promise.resolve(false)
        }
        return validate.call(extractor, query, type)
    }
}
