import { safeImageSrc } from './safeImageSrc'

const YOUTUBE_ID = /^[\w-]{11}$/

/** The YouTube video id in a watch, short, music or embed link, if any. */
export function youtubeVideoId(url: string | undefined | null): string | null {
    if (!url) return null
    let parsed: URL
    try {
        parsed = new URL(url)
    } catch {
        return null
    }
    const host = parsed.hostname.replace(/^(www|m|music)\./, '')
    let id: string | null = null
    if (host === 'youtu.be') {
        id = parsed.pathname.slice(1).split('/')[0] ?? null
    } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
        id =
            parsed.searchParams.get('v') ??
            parsed.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/]+)/)?.[1] ??
            null
    }
    return id && YOUTUBE_ID.test(id) ? id : null
}

/**
 * Images to try, in order, for a track's cover: the art the bot saved, then
 * the YouTube frame for a YouTube link (older history rows were saved without
 * art). Only https URLs, so a bad value never reaches the DOM.
 */
export function trackCoverCandidates(
    thumbnail: string | undefined | null,
    url: string | undefined | null,
): string[] {
    const candidates: string[] = []
    const saved = thumbnail ? safeImageSrc(thumbnail, ['https:']) : null
    if (saved) candidates.push(saved)
    const videoId = youtubeVideoId(url)
    if (videoId) {
        const frame = `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`
        if (!candidates.includes(frame)) candidates.push(frame)
    }
    return candidates
}
