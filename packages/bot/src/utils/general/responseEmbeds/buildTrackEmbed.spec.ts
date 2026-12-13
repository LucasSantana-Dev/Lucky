import { partial } from '../../../../tests/utils/partial.js'
import type { Track } from 'discord-player'
import {
    buildTrackEmbed,
    buildCommandTrackEmbed,
    playerTrackToData,
    trackToData,
} from './buildTrackEmbed'
import { detectSource } from '../../music/nowPlayingEmbed'

const fakeUser = {
    tag: 'Admin#0001',
    displayAvatarURL: () => 'https://cdn.discordapp.com/avatars/1/abc.png',
}

describe('detectSource', () => {
    it.each([
        [{ source: 'spotify' }, 'Spotify'],
        [{ url: 'https://youtube.com/watch?v=abc' }, 'YouTube'],
        [{ url: 'https://open.spotify.com/track/abc' }, 'Spotify'],
        [{ url: 'https://soundcloud.com/artist/track' }, 'SoundCloud'],
    ])('detects source from source or URL', (input, expected) => {
        expect(detectSource(input).label).toBe(expected)
    })

    it('returns generic "Music" badge when nothing matches', () => {
        expect(
            detectSource({ url: 'https://example.com/track.mp3' }).label,
        ).toBe('Music')
        expect(detectSource({}).label).toBe('Music')
    })
})

describe('buildTrackEmbed', () => {
    const baseTrack = {
        title: 'Bohemian Rhapsody',
        author: 'Queen',
        url: 'https://youtube.com/watch?v=abc',
        thumbnail: 'https://img.youtube.com/vi/abc/hq.jpg',
        duration: '5:55',
    }

    it.each([
        ['playing', 'Now Playing', true],
        ['recommended', 'Recommended', false],
    ] as const)(
        'produces %s embed with expected header',
        (kind, expectedHeader, hasFooter) => {
            const embed = buildTrackEmbed(
                baseTrack,
                kind,
                hasFooter ? fakeUser : undefined,
            )
            expect(embed.data.author?.name).toContain(expectedHeader)
            if (hasFooter) {
                expect(embed.data.title).toBe('Bohemian Rhapsody')
                expect(embed.data.footer?.text).toContain('Admin#0001')
            }
        },
    )

    it('buildCommandTrackEmbed colors by the action that happened', () => {
        const track = {
            title: 'Bohemian Rhapsody',
            author: 'Queen',
            url: 'https://open.spotify.com/track/abc',
            thumbnail: '',
            durationMS: 355000,
            source: 'spotify',
        }
        const skipped = buildCommandTrackEmbed(
            partial<Track>(track),
            '⏭️ Song skipped - Now playing',
            fakeUser,
            'skipped',
        )
        const paused = buildCommandTrackEmbed(
            partial<Track>(track),
            '⏸️ Paused',
            fakeUser,
            'paused',
        )
        expect(skipped.data.color).toBe(0xffd700)
        expect(paused.data.color).toBe(0x6b7280)
        expect(skipped.data.author?.name).toBe('⏭️ Song skipped - Now playing')
    })

    it('adds a Progress field when a progress bar is provided', () => {
        const bar = '00:30 ┃🔘▬▬▬ 05:55'
        const embed = buildTrackEmbed(baseTrack, 'playing', fakeUser, {
            progressBar: bar,
        })
        const progress = embed.data.fields?.find((f) => f.name === 'Progress')
        expect(progress?.value).toBe(bar)
        expect(progress?.inline).toBe(false)
    })

    it('adds a readable Why this track field for an autoplay pick', () => {
        const embed = buildTrackEmbed(
            {
                ...baseTrack,
                recommendationReason: 'similar vibes',
                recommendationWhy: { kind: 'likedArtist', artist: 'SZA' },
            },
            'playing',
            fakeUser,
        )
        const why = embed.data.fields?.find((f) => f.name === 'Why this track')
        expect(why?.value).toBe('👍 Because someone in the call likes SZA')
    })

    it('falls back to "Picked by autoplay" for a raw reason only', () => {
        const embed = buildTrackEmbed(
            { ...baseTrack, recommendationReason: 'similar vibes' },
            'playing',
            fakeUser,
        )
        const why = embed.data.fields?.find((f) => f.name === 'Why this track')
        expect(why?.value).toBe('🔄 Picked by autoplay')
    })

    it('omits the Progress field when no/null progress bar', () => {
        const noOpts = buildTrackEmbed(baseTrack, 'playing', fakeUser)
        const nullBar = buildTrackEmbed(baseTrack, 'playing', fakeUser, {
            progressBar: null,
        })
        expect(noOpts.data.fields?.some((f) => f.name === 'Progress')).toBe(
            false,
        )
        expect(nullBar.data.fields?.some((f) => f.name === 'Progress')).toBe(
            false,
        )
    })

    it('handles missing/unknown fields and edge cases', () => {
        const noTitle = buildTrackEmbed(
            { ...baseTrack, title: undefined },
            'playing',
        )
        expect(noTitle.data.title).toBe('Unknown Track')

        const noAuthor = buildTrackEmbed(
            { ...baseTrack, author: undefined },
            'playing',
        )
        expect(noAuthor.data.description).toContain('Unknown artist')

        const noThumb = buildTrackEmbed(
            { ...baseTrack, thumbnail: undefined },
            'playing',
        )
        expect(noThumb.data.thumbnail).toBeUndefined()

        const noUrl = buildTrackEmbed(
            { ...baseTrack, url: undefined },
            'playing',
        )
        expect(noUrl.data.url).toBeUndefined()

        const unknownDur = buildTrackEmbed(
            { ...baseTrack, duration: '0:00' },
            'playing',
        )
        const fields = unknownDur.data.fields ?? []
        expect(fields.find((f) => f.name === 'Duration')).toBeUndefined()

        const noFooter = buildTrackEmbed(baseTrack, 'playing')
        expect(noFooter.data.footer).toBeUndefined()
    })
})

describe('trackToData', () => {
    const fakeTrack = {
        title: 'Test Song',
        author: 'Test Artist',
        url: 'https://youtube.com/watch?v=test',
        thumbnail: 'https://img.youtube.com/test.jpg',
        durationMS: 215000,
        source: 'youtube',
    }

    it('maps all fields and formats duration correctly', () => {
        const data = trackToData(fakeTrack)
        expect(data.title).toBe('Test Song')
        expect(data.author).toBe('Test Artist')
        expect(data.url).toBe(fakeTrack.url)
        expect(data.thumbnail).toBe(fakeTrack.thumbnail)
        expect(data.source).toBe('youtube')
        expect(data.duration).toBe('3:35')
    })

    it('forwards recommendationReason from track metadata', () => {
        const data = trackToData({
            ...fakeTrack,
            metadata: { recommendationReason: 'same artist' },
        })
        expect(data.recommendationReason).toBe('same artist')
    })

    it('rejects invalid recommendation metadata from discord-player', () => {
        const data = playerTrackToData({
            ...fakeTrack,
            metadata: { recommendationReason: 123 },
        })
        expect(data.recommendationReason).toBeUndefined()
    })

    it.each([
        [0, undefined],
        [65000, '1:05'],
    ])('handles edge cases: durationMS=%i → %s', (durationMS, expected) => {
        const data = trackToData({ ...fakeTrack, durationMS })
        expect(data.duration).toBe(expected)
        if (durationMS === 0) {
            const noSource = trackToData({
                ...fakeTrack,
                source: undefined,
            })
            expect(noSource.source).toBeNull()
        }
    })
})

describe('buildCommandTrackEmbed', () => {
    const track = {
        title: 'Test Song',
        author: 'Test Artist',
        url: 'https://youtube.com/watch?v=test',
        thumbnail: 'https://img.youtube.com/test.jpg',
        durationMS: 60000,
        source: 'youtube',
    }

    it('is the status line plus the track on one line', () => {
        const embed = buildCommandTrackEmbed(track, '⏸️ Paused', fakeUser)
        expect(embed.data.author?.name).toBe('⏸️ Paused')
        expect(embed.data.description).toBe(
            '[**Test Song**](https://youtube.com/watch?v=test) · Test Artist (1:00)',
        )
        // The now-playing message already carries these.
        expect(embed.data.title).toBeUndefined()
        expect(embed.data.thumbnail).toBeUndefined()
        expect(embed.data.fields).toBeUndefined()
        expect(embed.data.footer).toBeUndefined()
    })
})

describe('buildTrackEmbed title (Discord rejects empty or >256 titles)', () => {
    it('falls back when the title is empty, as a restored track can be', () => {
        const embed = buildTrackEmbed(
            { title: '', author: '', url: 'https://youtu.be/abc' },
            'playing',
            fakeUser,
        )
        expect(embed.data.title).toBe('Unknown Track')
        expect(embed.data.description).toBe('by **Unknown artist**')
    })

    it('falls back when the title is only whitespace', () => {
        const embed = buildTrackEmbed({ title: '   ' }, 'playing')
        expect(embed.data.title).toBe('Unknown Track')
    })

    it('cuts a title longer than 256 characters', () => {
        const embed = buildTrackEmbed({ title: 'a'.repeat(300) }, 'playing')
        expect(embed.data.title).toBe(`${'a'.repeat(255)}\u2026`)
    })

    it('does not cut an emoji in half or leave a lone backslash', () => {
        const emoji = buildTrackEmbed(
            { title: `${'a'.repeat(254)}\u{1F3B5}tail` },
            'playing',
        )
        expect(emoji.data.title).toBe(`${'a'.repeat(254)}\u2026`)

        const escaped = buildTrackEmbed(
            { title: `${'a'.repeat(254)}\\[Live]` },
            'playing',
        )
        expect(escaped.data.title).toBe(`${'a'.repeat(254)}\u2026`)
    })
})
