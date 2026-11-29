import { describe, test, expect } from '@jest/globals'
import {
    capitalizeArtistName,
    primaryArtistFromAuthor,
} from '../../../src/services/artistNames'

describe('primaryArtistFromAuthor', () => {
    test.each([
        ['Taylor Swift - Topic', 'Taylor Swift'],
        ['TheWeekndVEVO', 'TheWeeknd'],
        ['Drake feat. Future', 'Drake'],
        ['Anitta ft. Cardi B', 'Anitta'],
        ['Kendrick Lamar, SZA', 'Kendrick Lamar'],
        ['Bruno & Marrone', 'Bruno & Marrone'],
        ['Henrique e Juliano', 'Henrique e Juliano'],
        ['Matuê (Official)', 'Matuê'],
    ])('%s gives %s', (author, expected) => {
        expect(primaryArtistFromAuthor(author)).toBe(expected)
    })
})

describe('capitalizeArtistName', () => {
    test('title cases a name saved in lowercase', () => {
        expect(capitalizeArtistName('marilia mendonça')).toBe(
            'Marilia Mendonça',
        )
        expect(capitalizeArtistName('michael jackson')).toBe('Michael Jackson')
        expect(capitalizeArtistName('zeca pagodinho e os amigos')).toBe(
            'Zeca Pagodinho e os Amigos',
        )
    })

    test('keeps a name that already has its own casing', () => {
        expect(capitalizeArtistName('MC Ryan SP')).toBe('MC Ryan SP')
        expect(capitalizeArtistName('deadmau5')).toBe('Deadmau5')
        expect(capitalizeArtistName('iDKHOW')).toBe('iDKHOW')
    })
})
