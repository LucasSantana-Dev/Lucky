import type { Track } from 'discord-player'
import type { TrackHistoryEntry } from '@lucky/shared/services'
import { hitsByArtist, isByArtist, withoutAutoplayEchoes } from './lastFmHits'

function track(title: string, author: string): Track {
    return { title, author, url: `u:${title}:${author}` } as unknown as Track
}

function entry(
    title: string,
    author: string,
    isAutoplay: boolean,
): TrackHistoryEntry {
    return {
        trackId: `${title}-${author}`,
        title,
        author,
        duration: '3:00',
        url: 'u',
        timestamp: 0,
        guildId: 'g',
        isAutoplay,
    }
}

describe('isByArtist', () => {
    it('accepts the artist channel, its Topic and VEVO channels', () => {
        expect(isByArtist(track('Numb', '8 Graves'), '8 Graves')).toBe(true)
        expect(isByArtist(track('Numb', '8 Graves - Topic'), '8 Graves')).toBe(
            true,
        )
        expect(isByArtist(track('Hello', 'AdeleVEVO'), 'Adele')).toBe(true)
    })

    it('refuses re-uploads by other channels even when the title names the artist', () => {
        expect(
            isByArtist(
                track('Froid - Negro É Foda (prod. Froid)', 'Gusttavo Cabral'),
                'Froid',
            ),
        ).toBe(false)
        expect(
            isByArtist(
                track('Alvin e os Esquilos cantam Link do Zap', 'MrAlvine'),
                'Link do Zap',
            ),
        ).toBe(false)
    })

    it('refuses everything when the expected artist is blank', () => {
        expect(isByArtist(track('x', ''), '')).toBe(false)
    })
})

describe('hitsByArtist', () => {
    it('keeps the first hit by the artist only', () => {
        const hits = hitsByArtist(
            [
                track('Song (sped up)', 'random edits'),
                track('Song', 'Band'),
                track('Other', 'Band'),
            ],
            'Band',
        )
        expect(hits.map((t) => t.title)).toEqual(['Song'])
    })

    it('returns nothing when no hit is by the artist', () => {
        expect(hitsByArtist([track('Song', 'fan')], 'Band')).toEqual([])
    })
})

describe('withoutAutoplayEchoes', () => {
    const seeds = [
        { artist: 'Arrested Youth', title: 'Sob Story' },
        { artist: 'Michael Jackson', title: 'Beat It' },
        { artist: 'Nando Reis', title: 'All Star' },
    ]

    it('drops seeds the guild only heard from the autoplay', () => {
        const kept = withoutAutoplayEchoes(seeds, [
            entry('Sob Story', 'Arrested Youth', true),
            entry('Beat It', 'Michael Jackson', true),
            entry('Beat It', 'Michael Jackson', false),
        ])
        expect(kept.map((s) => s.title)).toEqual(['Beat It', 'All Star'])
    })

    it('keeps every seed without history', () => {
        expect(withoutAutoplayEchoes(seeds, undefined)).toHaveLength(3)
        expect(withoutAutoplayEchoes(seeds, [])).toHaveLength(3)
    })
})
