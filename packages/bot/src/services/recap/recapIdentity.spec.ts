import {
    rankArtists,
    recapIdentity,
} from '@lucky/shared/services/render/recapIdentity'

describe('recapIdentity', () => {
    it('gives the uploads of one song the same key and a clean label', () => {
        const video = recapIdentity.track('Song (Official Video)', 'ArtistVEVO')
        const topic = recapIdentity.track('Song', 'Artist - Topic')

        expect(video.key).toBe(topic.key)
        expect(video).toMatchObject({ title: 'Song', author: 'Artist' })
    })

    it('keeps different songs apart', () => {
        expect(recapIdentity.track('Song A', 'Artist').key).not.toBe(
            recapIdentity.track('Song B', 'Artist').key,
        )
    })

    it('does not merge two titles that normalize to nothing', () => {
        const a = recapIdentity.track('🔥', 'X')
        const b = recapIdentity.track('💧', 'X')

        expect(a.key).not.toBe(b.key)
        expect(a).toMatchObject({ title: '🔥', author: 'X' })
    })

    it('does not merge one title by two authors that normalize to nothing', () => {
        const a = recapIdentity.track('Song', '🔥')
        const b = recapIdentity.track('Song', '💧')

        expect(a.key).not.toBe(b.key)
    })

    it('credits a featured track to the first artist', () => {
        const solo = recapIdentity.artist('Artist - Topic')
        const duo = recapIdentity.artist('Artist, Guest')
        const feat = recapIdentity.artist('artist feat. Guest')

        expect(duo.key).toBe(solo.key)
        expect(feat.key).toBe(solo.key)
        expect(solo.name).toBe('Artist')
    })

    it('falls back to the raw author when nothing is left', () => {
        expect(recapIdentity.artist('   ')).toEqual({
            key: 'raw:   ',
            name: '   ',
        })
    })

    it('gives one artist the same key whatever the casing or spacing', () => {
        const keys = [
            'Milo j',
            'MILO J',
            'milo  j',
            'Milo J.',
            'ＭＩＬＯ Ｊ',
        ].map((a) => recapIdentity.artist(a).key)

        expect(new Set(keys).size).toBe(1)
    })

    it('keeps accented and unaccented names apart', () => {
        expect(recapIdentity.artist('Beyoncé').key).not.toBe(
            recapIdentity.artist('Beyonce').key,
        )
    })

    it('keeps duos and AC/DC whole', () => {
        expect(recapIdentity.artist('AC/DC').name).toBe('AC/DC')
        expect(recapIdentity.artist('Simon & Garfunkel').key).not.toBe(
            recapIdentity.artist('Simon').key,
        )
    })
})

describe('rankArtists', () => {
    it('adds up the spellings of one artist under the most played one', () => {
        expect(
            rankArtists(
                [
                    { author: 'MILO J', plays: 3 },
                    { author: 'Milo j', plays: 40 },
                    { author: 'Duki', plays: 20 },
                ],
                10,
            ),
        ).toEqual([
            { name: 'Milo j', plays: 43 },
            { name: 'Duki', plays: 20 },
        ])
    })

    it('sums every row of a spelling before picking the label', () => {
        const rows = [
            { author: 'MILO J', plays: 1 },
            { author: 'Milo j', plays: 1 },
            { author: 'MILO J', plays: 1 },
        ]

        expect(rankArtists(rows, 5)).toEqual([{ name: 'MILO J', plays: 3 }])
    })

    it('sorts ties by name and respects the limit', () => {
        expect(
            rankArtists(
                [
                    { author: 'B', plays: 2 },
                    { author: 'A', plays: 2 },
                    { author: 'C', plays: 1 },
                ],
                2,
            ),
        ).toEqual([
            { name: 'A', plays: 2 },
            { name: 'B', plays: 2 },
        ])
    })
})
