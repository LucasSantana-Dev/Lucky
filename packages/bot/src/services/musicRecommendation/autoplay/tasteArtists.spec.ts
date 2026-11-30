import type { TrackHistoryEntry } from '@lucky/shared/services'
import {
    pickTasteArtistsForPass,
    rankTasteArtists,
    TASTE_POOL_SIZE,
    type TasteArtist,
} from './tasteArtists'

function entry(
    author: string,
    playedBy: string | undefined,
    extra: Partial<TrackHistoryEntry> = {},
): TrackHistoryEntry {
    return {
        trackId: `${author}-${Math.random()}`,
        title: 'Song',
        author,
        duration: '3:00',
        url: 'https://example.com',
        timestamp: 0,
        guildId: 'g1',
        playedBy,
        isAutoplay: false,
        ...extra,
    }
}

const none = new Set<string>()

describe('rankTasteArtists', () => {
    it('adds the linked Spotify of people in the call', () => {
        const ranked = rankTasteArtists({
            preferredNames: [],
            history: [],
            memberIds: ['u1'],
            excludeKeys: none,
            spotify: [
                {
                    topArtists: [
                        'Djavan',
                        ...Array.from({ length: 12 }, (_, i) => `Top ${i}`),
                    ],
                    playlistArtists: [
                        ...Array.from({ length: 10 }, () => 'Liniker'),
                        'Gal Costa',
                        'Gal Costa',
                    ],
                    playlistsAllowed: true,
                },
            ],
        })
        const names = ranked.map((a) => a.name)
        // A playlist full of one artist is capped at 1.5, above one top artist.
        expect(names[0]).toBe('Liniker')
        expect(names).toContain('Djavan')
        // Two playlist songs (0.5) or a top artist past the tenth (0.5) alone
        // are not enough.
        expect(names).not.toContain('Gal Costa')
        expect(names).not.toContain('Top 11')
    })

    it('adds up the same artist across people and sources', () => {
        const ranked = rankTasteArtists({
            preferredNames: [],
            history: [],
            memberIds: ['u1', 'u2'],
            excludeKeys: none,
            spotify: [
                {
                    topArtists: [],
                    playlistArtists: ['SZA', 'SZA'],
                    playlistsAllowed: true,
                },
                {
                    topArtists: [],
                    playlistArtists: ['SZA', 'SZA'],
                    playlistsAllowed: true,
                },
            ],
        })
        expect(ranked.map((a) => a.name)).toEqual(['SZA'])
    })

    it('puts a preferred artist of someone in the call above requested ones', () => {
        const ranked = rankTasteArtists({
            preferredNames: ['Frank Ocean'],
            history: [entry('SZA', 'u1'), entry('SZA', 'u1')],
            memberIds: ['u1'],
            excludeKeys: none,
        })
        expect(ranked.map((a) => a.name)).toEqual(['Frank Ocean', 'SZA'])
        expect(ranked[0].reason).toBe('preferred')
        expect(ranked[1].reason).toBe('requested')
    })

    it('ignores autoplay picks and skipped requests', () => {
        const ranked = rankTasteArtists({
            preferredNames: [],
            history: [
                entry('miseryswin', 'u1', { isAutoplay: true }),
                entry('miseryswin', 'u1', { isAutoplay: true }),
                entry('Djavan', 'u1', { skipped: true }),
            ],
            memberIds: ['u1'],
            excludeKeys: none,
        })
        expect(ranked).toEqual([])
    })

    it('needs four requests by people outside the call to count an artist', () => {
        const three = Array.from({ length: 3 }, () => entry('Pitty', 'other'))
        expect(
            rankTasteArtists({
                preferredNames: [],
                history: three,
                memberIds: ['u1'],
                excludeKeys: none,
            }),
        ).toEqual([])
        const four = [...three, entry('Pitty', 'other')]
        expect(
            rankTasteArtists({
                preferredNames: [],
                history: four,
                memberIds: ['u1'],
                excludeKeys: none,
            }).map((a) => a.name),
        ).toEqual(['Pitty'])
    })

    it('merges spellings and featured credits into one artist', () => {
        const ranked = rankTasteArtists({
            preferredNames: ['beyoncé'],
            history: [
                entry('Beyoncé feat. JAY-Z', 'u1'),
                entry('Beyoncé - Topic', 'u1'),
            ],
            memberIds: ['u1'],
            excludeKeys: none,
        })
        expect(ranked).toHaveLength(1)
        expect(ranked[0].key).toBe('beyoncé')
    })

    it('keeps non latin names', () => {
        const ranked = rankTasteArtists({
            preferredNames: ['米津玄師'],
            history: [],
            memberIds: ['u1'],
            excludeKeys: none,
        })
        expect(ranked.map((a) => a.key)).toEqual(['米津玄師'])
    })

    it('leaves out excluded keys (blocked or playing now)', () => {
        const ranked = rankTasteArtists({
            preferredNames: ['Frank Ocean', 'SZA'],
            history: [],
            memberIds: ['u1'],
            excludeKeys: new Set(['frankocean']),
        })
        expect(ranked.map((a) => a.name)).toEqual(['SZA'])
    })

    it('caps the pool', () => {
        const names = Array.from({ length: 20 }, (_, i) => `Artist ${i}`)
        const ranked = rankTasteArtists({
            preferredNames: names,
            history: [],
            memberIds: ['u1'],
            excludeKeys: none,
        })
        expect(ranked).toHaveLength(TASTE_POOL_SIZE)
    })
})

describe('pickTasteArtistsForPass', () => {
    const pool: TasteArtist[] = ['a', 'b', 'c', 'd', 'e'].map((n) => ({
        name: n,
        key: n,
        reason: 'requested',
    }))

    it('walks the pool across refills', () => {
        const names = (pass: number) =>
            pickTasteArtistsForPass(pool, pass, 2).map((a) => a.name)
        expect(names(0)).toEqual(['a', 'b'])
        expect(names(1)).toEqual(['c', 'd'])
        expect(names(2)).toEqual(['e', 'a'])
    })

    it('returns the whole pool when it is small', () => {
        expect(pickTasteArtistsForPass(pool.slice(0, 1), 7, 2)).toHaveLength(1)
        expect(pickTasteArtistsForPass([], 0, 2)).toEqual([])
    })
})
