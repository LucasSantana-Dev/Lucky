import { QueryResolver, QueryType } from 'discord-player'
import { cleanMusicLink } from './musicLink'

const ID = '0VjIjW4GlUZAMYd2vXMi3b'
const TRACK = `https://open.spotify.com/track/${ID}`

describe('cleanMusicLink', () => {
    it.each([
        [`${TRACK}?utm_source=share&si=abc`, TRACK],
        [`${TRACK}?context=spotify%3Aplaylist%3Aabc`, TRACK],
        [`${TRACK}/`, TRACK],
        [`https://open.spotify.com/intl-pt/track/${ID}?si=abc`, TRACK],
        [`https://open.spotify.com/embed/track/${ID}`, TRACK],
        [`spotify:track:${ID}`, TRACK],
        [
            `https://open.spotify.com/user/someone/playlist/${ID}?go=1`,
            `https://open.spotify.com/playlist/${ID}`,
        ],
        [
            `https://open.spotify.com/album/${ID}?highlight=spotify:track:x`,
            `https://open.spotify.com/album/${ID}`,
        ],
    ])('cleans the Spotify link %s', (link, plain) => {
        expect(cleanMusicLink(link)).toBe(plain)
    })

    it.each([
        [
            'https://music.apple.com/us/album/x/1488408555?i=1488408568&uo=4',
            'https://music.apple.com/us/album/x/1488408555?i=1488408568',
        ],
        [
            'https://geo.music.apple.com/br/album/x/1499378108/?l=pt-BR',
            'https://music.apple.com/br/album/x/1499378108',
        ],
        [
            'https://music.apple.com/us/song/x/1488408568?i=2',
            'https://music.apple.com/us/song/x/1488408568',
        ],
        [
            'https://music.apple.com/us/playlist/hits/pl.f4d106fed2?ls=1',
            'https://music.apple.com/us/playlist/hits/pl.f4d106fed2',
        ],
    ])('cleans the Apple Music link %s', (link, plain) => {
        expect(cleanMusicLink(link)).toBe(plain)
    })

    it.each(['m', 'www'])('uses the main SoundCloud host for %s.', (sub) => {
        expect(cleanMusicLink(`https://${sub}.soundcloud.com/a-b/c-d`)).toBe(
            'https://soundcloud.com/a-b/c-d',
        )
    })

    it.each([
        'https://open.spotify.com/artist/1Xyo4u8uXC1ZmMpatF05PJ?si=abc',
        'https://open.spotify.com.evil.tld/track/' + ID + '?a=1',
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10',
        'https://api.soundcloud.com/tracks/1',
        'http://',
        'spotify',
        'never gonna give you up',
    ])('leaves %s as it is', (query) => {
        expect(cleanMusicLink(query)).toBe(query)
    })

    // The point of the rewrite: what the real resolver makes of each link.
    it.each([
        [`${TRACK}?utm_source=share&si=abc`, QueryType.SPOTIFY_SONG],
        [
            'https://music.apple.com/us/album/x/1488408555?i=1488408568&uo=4',
            QueryType.APPLE_MUSIC_SONG,
        ],
        [
            'https://music.apple.com/br/album/x/1499378108?l=pt-BR',
            QueryType.APPLE_MUSIC_ALBUM,
        ],
        ['https://m.soundcloud.com/a-b/c-d', QueryType.SOUNDCLOUD_TRACK],
    ])('makes discord-player recognise %s', (link, type) => {
        expect(QueryResolver.resolve(link).type).not.toBe(type)
        expect(QueryResolver.resolve(cleanMusicLink(link)).type).toBe(type)
    })
})
