import { isHost } from '../../../../utils/general/urlHost'

/**
 * Query type detection utilities
 */

export function detectQueryType(
    query: string,
): 'youtube' | 'spotify' | 'search' | 'url' {
    const isRealUrl =
        query.startsWith('http://') || query.startsWith('https://')

    // Match by host only, so a spoofed lookalike (evil-youtube.com.attacker.tld)
    // or a path/query segment that merely mentions the host is not misdetected.
    // Bare text without a protocol (a user pasting "youtube.com/..." without
    // https://) is parsed the same way after prefixing https://, so it gets
    // the host check instead of a substring match.
    const candidate = isRealUrl ? query : `https://${query}`

    if (isHost(candidate, 'youtube.com', 'youtu.be')) {
        return 'youtube'
    }

    if (isHost(candidate, 'spotify.com')) {
        return 'spotify'
    }

    if (isRealUrl) {
        return 'url'
    }

    return 'search'
}

export type YoutubeLink =
    { kind: 'video'; videoId: string } | { kind: 'playlist' }

const YOUTUBE_VIDEO_ID = /^[\w-]{6,}$/

/**
 * The link inside pasted text: "(https://...)", "<https://...>", a Markdown
 * "[title](https://...)" or "play https://...". Sent whole, such text is
 * searched as a song name and finds nothing. Text with no link, or with more
 * than one, is returned as it came.
 */
export function extractPastedLink(input: string): string {
    const text = input.trim()
    if (/^https?:\/\/\S+$/i.test(text)) return text

    const links = text.match(/https?:\/\/[^\s<>"|]+/gi) ?? []
    if (links.length !== 1) return text

    // A closing bracket belongs to the link only when the link opens it.
    const [link] = links
    return link.includes('(') ? link : link.replace(/[)\]'`.,;!]+$/, '')
}

/**
 * Classifies a pasted YouTube link (youtube.com, music.youtube.com, m.,
 * youtu.be) as a single video or a playlist-only link. A watch link that
 * also carries `&list=` counts as the video: that is the song the user was
 * looking at. Anything else (channel, search page, text) returns null.
 */
export function parseYoutubeLink(query: string): YoutubeLink | null {
    const trimmed = query.trim()
    if (!/^https?:\/\//i.test(trimmed)) return null
    if (!isHost(trimmed, 'youtube.com', 'youtu.be')) return null

    let parsed: URL
    try {
        parsed = new URL(trimmed)
    } catch {
        return null
    }

    const video = (id: string | null | undefined): YoutubeLink | null =>
        id && YOUTUBE_VIDEO_ID.test(id) ? { kind: 'video', videoId: id } : null

    if (isHost(trimmed, 'youtu.be')) {
        return video(parsed.pathname.split('/')[1])
    }

    const path = parsed.pathname.replace(/\/+$/, '')
    const hasList = Boolean(parsed.searchParams.get('list'))
    if (path === '/watch') {
        const id = parsed.searchParams.get('v')
        if (!id && hasList) return { kind: 'playlist' }
        return video(id)
    }
    if (
        path.startsWith('/shorts/') ||
        path.startsWith('/live/') ||
        path.startsWith('/embed/')
    ) {
        return video(path.split('/')[2])
    }
    if (path === '/playlist' && hasList) return { kind: 'playlist' }
    return null
}
