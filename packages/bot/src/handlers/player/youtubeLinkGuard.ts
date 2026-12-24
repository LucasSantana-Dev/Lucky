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

function isTypeOfOtherSite(extractor: BaseExtractor, type: unknown): boolean {
    switch (type) {
        // No site known for the host: a direct audio link.
        case QueryType.ARBITRARY:
        case QueryType.APPLE_MUSIC_SONG:
        case QueryType.APPLE_MUSIC_ALBUM:
        case QueryType.APPLE_MUSIC_PLAYLIST:
        case QueryType.VIMEO:
            return true
        case QueryType.SOUNDCLOUD_TRACK:
        case QueryType.SOUNDCLOUD_PLAYLIST:
            // Searching, not about to play.
            return extractor.context.getContext() === null
        default:
            return false
    }
}

/**
 * The YouTube extractor accepts every string and is asked before SoundCloud,
 * Apple Music, Vimeo and the attachment extractor, so it took their links and
 * failed on them. This leaves those links to the extractors after it.
 *
 * YouTube still takes:
 * - its own hosts that discord-player does not list ("www.youtu.be") and text
 *   that parses as a URL ("Artist: Song"), both typed ARBITRARY;
 * - links typed AUTO_SEARCH (an artist page, a SoundCloud profile): the next
 *   extractor, SoundCloud, would search the address as if it were a song name;
 * - SoundCloud tracks about to play. discord-player asks again before it
 *   streams, inside a context that a search does not have, and this extractor
 *   is what carries them to `createResilientStream`.
 */
export function leaveLinksOfOtherSites(extractor: BaseExtractor): void {
    const { validate } = extractor
    extractor.validate = (query, type) => {
        if (
            isTypeOfOtherSite(extractor, type) &&
            isWebLink(query) &&
            !isHost(query, ...YOUTUBE_HOSTS)
        ) {
            return Promise.resolve(false)
        }
        return validate.call(extractor, query, type)
    }
}
