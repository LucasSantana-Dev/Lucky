import { translatorFor } from '../../../i18n'
import { buildWhyPlayed, describeWhyPlayed, readWhyPlayed } from './whyPlayed'

describe('buildWhyPlayed', () => {
    it('prefers "more of the artist" over every other reason', () => {
        expect(
            buildWhyPlayed(
                {
                    source: 'taste-artist',
                    signals: ['liked track', 'preferred artist'],
                },
                'Frank Ocean - Topic',
                { seedTitle: 'Ivy' },
            ),
        ).toEqual({ kind: 'preferredArtist', artist: 'Frank Ocean' })
    })

    it('then a liked song, then a liked artist', () => {
        expect(
            buildWhyPlayed(
                {
                    source: 'seed-similar',
                    signals: ['liked artist track', 'liked track'],
                },
                'SZA',
            ),
        ).toEqual({ kind: 'likedTrack' })
        expect(
            buildWhyPlayed(
                { source: 'seed-similar', signals: ['liked artist track'] },
                'Beyoncé feat. JAY-Z',
            ),
        ).toEqual({ kind: 'likedArtist', artist: 'Beyoncé' })
    })

    it('names the taste of the call for the taste source', () => {
        expect(
            buildWhyPlayed({ source: 'taste-artist', signals: [] }, 'SZA', {
                seedTitle: 'Ivy',
            }),
        ).toEqual({ kind: 'taste' })
    })

    it('names the previous song for similar sources, but not on a replay', () => {
        expect(
            buildWhyPlayed({ source: 'lastfm-similar', signals: [] }, 'SZA', {
                seedTitle: 'Ivy',
            }),
        ).toEqual({ kind: 'similar', song: 'Ivy' })
        expect(
            buildWhyPlayed(
                { source: 'artist-fallback', signals: [], replay: true },
                'SZA',
                { seedTitle: 'Ivy' },
            ),
        ).toEqual({ kind: 'autoplay' })
    })

    it('does not call a station pick similar to the previous song', () => {
        expect(
            buildWhyPlayed(
                { source: 'artist-fallback', signals: [], station: true },
                'SZA',
                { seedTitle: 'Ivy' },
            ),
        ).toEqual({ kind: 'autoplay' })
    })

    it('names the person only for their own Last.fm or Spotify', () => {
        expect(
            buildWhyPlayed({ source: 'lastfm-loved', signals: [] }, 'SZA', {
                requesterName: 'Luk',
            }),
        ).toEqual({ kind: 'lastfm', name: 'Luk' })
        expect(
            buildWhyPlayed({ source: 'spotify-taste', signals: [] }, 'SZA', {
                requesterName: 'Luk',
            }),
        ).toEqual({ kind: 'spotify', name: 'Luk' })
        expect(
            buildWhyPlayed({ source: 'lastfm-profile', signals: [] }, 'SZA'),
        ).toEqual({ kind: 'autoplay' })
    })

    it('names the server genre, and never a negative signal', () => {
        expect(
            buildWhyPlayed(
                {
                    source: 'genre-tag',
                    signals: ['disliked artist'],
                    genre: 'jazz',
                },
                'SZA',
            ),
        ).toEqual({ kind: 'genre', genre: 'jazz' })
        expect(
            buildWhyPlayed(
                { source: 'genre-tag', signals: ['skipped before'] },
                'SZA',
            ),
        ).toEqual({ kind: 'autoplay' })
    })

    it('shortens long names', () => {
        const why = buildWhyPlayed(
            { source: 'seed-similar', signals: [] },
            'SZA',
            { seedTitle: 'x'.repeat(200) },
        )
        expect(why.kind === 'similar' && why.song.length).toBe(60)
    })
})

describe('readWhyPlayed', () => {
    it('keeps a stored reason and drops anything malformed', () => {
        expect(readWhyPlayed({ kind: 'taste' })).toEqual({ kind: 'taste' })
        expect(readWhyPlayed({ kind: 'similar', song: 'Ivy' })).toEqual({
            kind: 'similar',
            song: 'Ivy',
        })
        expect(readWhyPlayed({ kind: 'similar', song: 3 })).toBeNull()
        expect(readWhyPlayed({ kind: 'hack' })).toBeNull()
        expect(readWhyPlayed('taste')).toBeNull()
        expect(readWhyPlayed(null)).toBeNull()
    })
})

describe('describeWhyPlayed', () => {
    it('reads in each language', () => {
        expect(
            describeWhyPlayed(translatorFor('pt-BR'), {
                kind: 'preferredArtist',
                artist: 'SZA',
            }),
        ).toBe('🎧 Porque alguém na call pediu mais de SZA')
        expect(
            describeWhyPlayed(translatorFor('es'), {
                kind: 'lastfm',
                name: 'Luk',
            }),
        ).toBe('📻 Del Last.fm de Luk')
        expect(
            describeWhyPlayed(translatorFor('en'), { kind: 'autoplay' }),
        ).toBe('🔄 Picked by autoplay')
    })

    it('has every sentence in every language', () => {
        const kinds = [
            { kind: 'preferredArtist', artist: 'A' },
            { kind: 'likedTrack' },
            { kind: 'likedArtist', artist: 'A' },
            { kind: 'taste' },
            { kind: 'similar', song: 'S' },
            { kind: 'lastfm', name: 'N' },
            { kind: 'spotify', name: 'N' },
            { kind: 'genre', genre: 'G' },
            { kind: 'autoplay' },
        ] as const
        for (const locale of ['en', 'pt-BR', 'es'] as const) {
            const t = translatorFor(locale)
            for (const why of kinds) {
                expect(describeWhyPlayed(t, why)).not.toContain(
                    'music.whyPlayed',
                )
            }
        }
    })
})
