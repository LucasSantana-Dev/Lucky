const cleanTitleMock = jest.fn()
const cleanAuthorMock = jest.fn()

jest.mock('@lucky/shared/utils/music/searchQueryCleaner', () => ({
    cleanTitle: (...args: unknown[]) => cleanTitleMock(...args),
    cleanAuthor: (...args: unknown[]) => cleanAuthorMock(...args),
}))

import {
    normalizeText,
    normalizeTrackKey,
    primaryArtist,
    primaryArtistKey,
    primaryArtistName,
    getGenreFamilies,
    calculateGenreFamilyPenalty,
} from './trackNormalization'

describe('normalizeText', () => {
    it.each([
        ['Hello, World!', 'helloworld'],
        [undefined, ''],
        ['Track 42', 'track42'],
        // Combining marks are letters in some scripts (#2951): the key must
        // keep them so different artists do not collapse into one.
        ['कु', 'कु'],
    ])('normalizes %p → %p', (input, expected) => {
        expect(normalizeText(input)).toBe(expected)
    })

    it('keeps two Devanagari names that differ only by a vowel sign apart', () => {
        expect(normalizeText('कु')).not.toBe(normalizeText('क'))
    })
})

describe('normalizeTrackKey', () => {
    beforeEach(() => {
        cleanTitleMock.mockImplementation((s: unknown) => s)
        cleanAuthorMock.mockImplementation((s: unknown) => s)
    })

    it.each([
        ['My Song', 'Artist One', 'mysong::artistone'],
        ['Song', 'Artist A, Artist B', 'song::artista'],
        ['Song', 'Main Artist feat Featuring', 'song::mainartist'],
        ['Song', 'Artist con Otro', 'song::artist'],
        [undefined, undefined, '::'],
    ])('%p / %p → %p', (title, author, expected) => {
        expect(normalizeTrackKey(title, author)).toBe(expected)
    })
})

describe('getGenreFamilies', () => {
    it.each([
        { genres: ['rock'], expected: 'rock_metal' },
        { genres: ['pop'], expected: 'pop' },
        { genres: ['rock', 'house'], expected: ['rock_metal', 'electronic'] },
        { genres: [], expected: undefined },
    ])('maps %p to %p', ({ genres, expected }) => {
        const families = getGenreFamilies(genres)
        if (expected === undefined) {
            expect(families.size).toBe(0)
        } else {
            const expectedList = Array.isArray(expected) ? expected : [expected]
            expectedList.forEach((fam) => {
                expect(families.has(fam)).toBe(true)
            })
        }
    })
})

describe('calculateGenreFamilyPenalty', () => {
    it.each([
        { current: ['rock'], candidate: ['metal'], expected: 0 },
        { current: [], candidate: ['rock'], expected: -0.1 },
        { current: ['hip hop'], candidate: ['rock'], expected: -0.6 },
        { current: ['pop'], candidate: ['jazz'], expected: -0.3 },
    ])('penalty %p/%p → %p', ({ current, candidate, expected }) => {
        expect(calculateGenreFamilyPenalty(current, candidate)).toBe(expected)
    })
})

describe('primaryArtistKey', () => {
    beforeEach(() => {
        cleanAuthorMock.mockImplementation((author: unknown) => author)
    })

    it.each([
        ['Michael Jackson', 'michael jackson'],
        ['Michael Jackson, Steve Aoki', 'michael jackson'],
        ['Michael Jackson feat. Steve Aoki', 'michael jackson'],
        ['Michael Jackson ft. Steve Aoki', 'michael jackson'],
        ['Michael Jackson featuring Steve Aoki', 'michael jackson'],
        ['Michael Jackson; Steve Aoki', 'michael jackson'],
        ['Michael Jackson (feat. Steve Aoki)', 'michael jackson'],
        ['Michael Jackson (ft Steve Aoki)', 'michael jackson'],
        ['Daft Punk', 'daft punk'],
    ])('keys %s as %s', (author, expected) => {
        expect(primaryArtistKey(author)).toBe(expected)
    })

    it('keys a composed and a decomposed accent as one artist', () => {
        expect(primaryArtistKey('ANAVITÓRIA')).toBe(
            primaryArtistKey('ANAVITÓRIA'),
        )
    })

    it('keeps names with their own comma whole', () => {
        expect(primaryArtistName('Tyler, The Creator')).toBe(
            'Tyler, The Creator',
        )
        expect(primaryArtistName('Earth, Wind & Fire, Other')).toBe(
            'Earth, Wind & Fire',
        )
        expect(primaryArtistName('Anitta, Pedro Sampaio')).toBe('Anitta')
    })

    it('keeps the casing in primaryArtistName', () => {
        expect(primaryArtistName('Michael Jackson feat. Steve Aoki')).toBe(
            'Michael Jackson',
        )
    })

    it('leaves primaryArtist, and so stored vote keys, unchanged', () => {
        expect(primaryArtist('Michael Jackson feat. Steve Aoki')).toBe(
            'Michael Jackson feat. Steve Aoki',
        )
        expect(primaryArtist('Michael Jackson; Steve Aoki')).toBe(
            'Michael Jackson; Steve Aoki',
        )
    })
})
