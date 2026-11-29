import { describe, expect, it } from 'vitest'
import { displayName, humanizeEnum, titleCase } from './textFormat'

describe('titleCase', () => {
    it.each([
        ['rock', 'Rock'],
        ['hip-hop', 'Hip-Hop'],
        ['r&b', 'R&B'],
        ['drum and bass', 'Drum And Bass'],
        ['edm', 'EDM'],
        ['', ''],
    ])('%s -> %s', (input, expected) => {
        expect(titleCase(input)).toBe(expected)
    })
})

describe('humanizeEnum', () => {
    it('turns an enum value into a sentence-case label', () => {
        expect(humanizeEnum('LASTFM_GENRE_FALLBACK')).toBe(
            'Lastfm genre fallback',
        )
    })
})

describe('displayName', () => {
    it('capitalizes an all-lowercase name and keeps a styled one', () => {
        expect(displayName('marilia mendonça')).toBe('Marilia Mendonça')
        expect(displayName('DUDA BEAT')).toBe('DUDA BEAT')
        expect(displayName('J. Cole')).toBe('J. Cole')
    })
})
