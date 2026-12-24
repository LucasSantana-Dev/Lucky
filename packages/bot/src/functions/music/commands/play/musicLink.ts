/**
 * discord-player recognises a music link by a strict pattern, and a link with
 * anything extra ("?utm_source=...", "?context=...", "&uo=4", "?l=pt-BR", the
 * mobile host m.soundcloud.com) matches none. The whole address was then
 * searched as if it were a song name. These rules rewrite such a link to the
 * plain form the extractors accept.
 */

const SPOTIFY_HOSTS = ['open.spotify.com', 'embed.spotify.com']
const SPOTIFY_PATH = /\/(track|album|playlist)\/([A-Za-z0-9]{22})(?:\/|$)/
const SPOTIFY_URI = /^spotify:(track|album|playlist):([A-Za-z0-9]{22})$/

const APPLE_HOSTS = [
    'music.apple.com',
    'geo.music.apple.com',
    'embed.music.apple.com',
]

const SOUNDCLOUD_HOSTS = ['m.soundcloud.com', 'www.soundcloud.com']

function spotifyLink(kind: string, id: string): string {
    return `https://open.spotify.com/${kind}/${id}`
}

function cleanAppleLink(url: URL): string {
    // `i` is the song inside an album link; nothing else changes the target.
    const song = url.pathname.includes('/album/')
        ? url.searchParams.get('i')
        : null
    const path = url.pathname.replace(/\/+$/, '')
    const query = song ? `?i=${encodeURIComponent(song)}` : ''
    return `https://music.apple.com${path}${query}`
}

/** The plain form of a Spotify, Apple Music or SoundCloud link. */
export function cleanMusicLink(link: string): string {
    const uri = SPOTIFY_URI.exec(link)
    if (uri) return spotifyLink(uri[1], uri[2])
    if (!/^https?:\/\//i.test(link)) return link

    let url: URL
    try {
        url = new URL(link)
    } catch {
        return link
    }

    if (SPOTIFY_HOSTS.includes(url.hostname)) {
        const match = SPOTIFY_PATH.exec(url.pathname)
        return match ? spotifyLink(match[1], match[2]) : link
    }
    if (APPLE_HOSTS.includes(url.hostname)) return cleanAppleLink(url)
    if (SOUNDCLOUD_HOSTS.includes(url.hostname)) {
        url.hostname = 'soundcloud.com'
        return url.toString()
    }
    return link
}
