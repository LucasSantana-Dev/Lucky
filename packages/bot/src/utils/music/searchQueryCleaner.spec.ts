import {
    cleanTitle,
    cleanAuthor,
    cleanSearchQuery,
    isSpamChannel,
    extractSongCore,
    hasVersionMarker,
    splitArtistAndSong,
    songIdentityKeys,
} from './searchQueryCleaner'
import { firstCreditedArtist } from './artistCredits'

describe('cleanTitle', () => {
    it.each([
        [
            'Stay The Night - Featuring Hayley Williams Of Paramore',
            'Stay The Night',
        ],
        ['Closer - feat. Halsey', 'Closer'],
        // Only the last segment is a credit: here the song comes after it.
        [
            'Zedd - Featuring Foxes - Clarity',
            'Zedd - Featuring Foxes - Clarity',
        ],
    ])(
        'drops a featuring credit after the last dash: %s',
        (input, expected) => {
            expect(cleanTitle(input)).toBe(expected)
        },
    )

    it.each([
        [
            'strips (Official Video) noise',
            'Bohemian Rhapsody (Official Video)',
            'Bohemian Rhapsody',
        ],
        [
            'strips [Official Music Video] bracketed',
            'Sunshine [Official Music Video]',
            'Sunshine',
        ],
        [
            'strips [Download] tags',
            'GOLDEN - HUNTR/X [Download]',
            'GOLDEN - HUNTR/X',
        ],
        ['strips (Remastered YYYY)', 'Sunshine (Remastered 2022)', 'Sunshine'],
        ['strips (YYYY Remaster)', 'Them Bones (2022 Remaster)', 'Them Bones'],
        [
            'strips (YYYY Digital Remaster)',
            'Tribalistas (2004 Digital Remaster)',
            'Tribalistas',
        ],
        [
            'strips [YYYY Remastered Version]',
            'Sunshine [2015 Remastered Version]',
            'Sunshine',
        ],
        ['strips (HD)/(4K)/(Extended)', 'Song (HD)', 'Song'],
        ['strips "ft." prefix', 'Track ft. Jay-Z', 'Track Jay-Z'],
        ['removes empty bracket pairs', 'Track () [Official Video]', 'Track'],
        ['replaces pipe separators', 'Song | Movie OST', 'Song Movie OST'],
        ['normalizes repeated dashes', 'Artist - - Song', 'Artist - Song'],
        [
            'collapses repeated whitespace',
            'Song  (HD)  Extended',
            'Song Extended',
        ],
        ['leaves clean title alone', 'Bohemian Rhapsody', 'Bohemian Rhapsody'],
        [
            'handles non-ASCII titles',
            '夜に駆ける (Official Video)',
            '夜に駆ける',
        ],
        ['strips (Sped Up)', 'Flowers (Sped Up)', 'Flowers'],
        ['strips (Reverb)', 'Flowers (Reverb)', 'Flowers'],
        ['strips legendado', 'Song legendado', 'Song'],
    ])('%s', (_, input, expected) => {
        expect(cleanTitle(input)).toBe(expected)
    })
})

describe('cleanAuthor', () => {
    it.each([
        ['strips " - Topic" suffix', 'Queen - Topic', 'Queen'],
        ['strips QueenVEVO', 'QueenVEVO', 'Queen'],
        ['strips Queen VEVO', 'Queen VEVO', 'Queen'],
        ['leaves clean author alone', 'Queen', 'Queen'],
        ['strips VEVO Queen', 'VEVO Queen', 'Queen'],
        ['keeps a VEVO inside a name', 'The Vevo Band', 'The Vevo Band'],
    ])('%s', (_, input, expected) => {
        expect(cleanAuthor(input)).toBe(expected)
    })
})

describe('firstCreditedArtist', () => {
    it.each([
        ['Anitta, Pedro Sampaio', 'Anitta'],
        ['Milo J / Silvio Rodríguez', 'Milo J'],
        ['Tyler, The Creator', 'Tyler, The Creator'],
        ['Tyler, The Creator, Kali Uchis', 'Tyler, The Creator'],
        ['Earth, Wind & Fire', 'Earth, Wind & Fire'],
        ['Crosby, Stills, Nash & Young', 'Crosby, Stills, Nash & Young'],
        ['AC/DC', 'AC/DC'],
        ['Jorge & Mateus', 'Jorge & Mateus'],
        ['Henrique e Juliano', 'Henrique e Juliano'],
    ])('%s → %s', (input, expected) => {
        expect(firstCreditedArtist(input)).toBe(expected)
    })
})

describe('cleanSearchQuery', () => {
    it('combines cleaned title and cleaned author', () => {
        expect(
            cleanSearchQuery(
                'Bohemian Rhapsody (Official Video)',
                'Queen - Topic',
            ),
        ).toBe('Bohemian Rhapsody Queen')
    })

    it('returns title only when author is empty after cleaning', () => {
        expect(cleanSearchQuery('Track (Official)', '- Topic')).toBe('Track')
    })

    it('returns author only when title is empty after cleaning', () => {
        expect(cleanSearchQuery('(Official Video)', 'Queen')).toBe('Queen')
    })

    it('returns empty when both fields are pure noise', () => {
        expect(cleanSearchQuery('(Official Video)', '- Topic')).toBe('')
    })

    it('handles the GOLDEN/HUNTR/X production crash case', () => {
        const cleaned = cleanSearchQuery(
            'GOLDEN - KPOP DEMON HUNTERS - HUNTR/X - Golden Huntrix [Download]',
            'Best Songs',
        )
        expect(cleaned).not.toContain('[Download]')
        expect(cleaned).toContain('GOLDEN')
        expect(cleaned).toContain('HUNTR/X')
    })
})

describe('cleanTitle — letra and legenda noise', () => {
    it.each([
        ['Pegame y decime Shirley [Letra]', 'Pegame y decime Shirley'],
        ['Song Name (Legenda)', 'Song Name'],
        ['Song Name [Letra en español]', 'Song Name'],
    ])('strips the tag from %s', (input, expected) => {
        expect(cleanTitle(input)).toBe(expected)
    })

    it.each(['La Letra', 'Legenda Viva', 'Song Name letra'])(
        'keeps %s unchanged when the word is part of the title',
        (input) => {
            expect(cleanTitle(input)).toBe(input)
        },
    )
})

describe('cleanTitle — Brazilian noise', () => {
    it.each([
        ['strips (Tradução)', 'Beyoncé - Halo (Tradução)', 'Beyoncé - Halo'],
        [
            'strips standalone Legendado',
            'Beyoncé - Halo Legendado',
            'Beyoncé - Halo',
        ],
        [
            'strips (Clipe Oficial)',
            'Beyoncé - Halo (Clipe Oficial)',
            'Beyoncé - Halo',
        ],
        ['strips hashtags', 'Beyoncé - Halo #music #lyrics', 'Beyoncé - Halo'],
        [
            'strips combined Brazilian noise',
            'Beyonce - Halo (Tradução)( legendado)(Clipe Oficial)',
            'Beyonce - Halo',
        ],
    ])('%s', (_, input, expected) => {
        expect(cleanTitle(input)).toBe(expected)
    })
})

describe('cleanTitle: director and producer credits (#3337)', () => {
    it.each([
        [
            'Uxie Kid - Motel (Official Music Video) Dir. Thiago Veiga',
            'Uxie Kid - Motel',
        ],
        [
            'Big Rush x JotaPills - PATACO Directed by Thiago Veiga',
            'Big Rush x JotaPills - PATACO',
        ],
        [
            'Big Rush - SR. FANTÁSTICO (Dir. @cardocioso)',
            'Big Rush - SR. FANTÁSTICO',
        ],
        ['Song [Dir: Someone]', 'Song'],
        ['Song [Directed by Someone]', 'Song'],
        ['Artist - Song - Dir. Someone', 'Artist - Song'],
        ['Artist - Song | Prod. Someone', 'Artist - Song'],
        ['Brocasito - DOPE!!! [Prod.GomesTheKid]', 'Brocasito - DOPE!!!'],
        ['UGOVHB - CARRIE ( PROD.EF)', 'UGOVHB - CARRIE'],
        ['yung lixo - tomodachi [prod biffe]', 'yung lixo - tomodachi'],
        ['Artist - Song prod. by Someone', 'Artist - Song'],
        ['Artist - Song - Prod by Someone', 'Artist - Song'],
        ['Artist - Song prod by Someone', 'Artist - Song'],
    ])('strips the credit from %s', (input, expected) => {
        expect(cleanTitle(input)).toBe(expected)
    })

    it.each([
        'Dirty Diana',
        'Dir En Grey Tribute Song',
        'Productivity',
        'Cattle Prod Bypass',
        'The Director',
        'Produced Silence',
    ])('keeps %s', (title) => {
        expect(cleanTitle(title)).toBe(title)
    })
})

describe('extractSongCore', () => {
    it.each([
        ['extracts right side', 'Beyoncé - Halo', undefined, 'Halo'],
        [
            'extracts left when author matches right (inverted)',
            'Halo - Beyoncé (Lyrics)',
            'Beyoncé - Topic',
            'Halo',
        ],
        [
            'extracts right when author matches left',
            'Beyoncé - Halo (Tradução)',
            'Beyoncé - Topic',
            'Halo',
        ],
        [
            'trims secondary separators',
            'Beyoncé - Halo - VERSÃO FORROZINHO',
            'Beyoncé - Topic',
            'Halo',
        ],
        [
            'returns null when no separator',
            'Bohemian Rhapsody',
            undefined,
            null,
        ],
        [
            'strips noise before extracting',
            'Beyoncé - Halo (Tradução/Legendado)',
            'Beyoncé - Topic',
            'Halo',
        ],
        [
            'defaults right when author unmatched',
            'Beyoncé - Halo',
            'someuploader123',
            'Halo',
        ],
        [
            'preserves secondary sep in parenthetical',
            'Alice In Chains - Nutshell (MTV Unplugged - HD Video)',
            'Alice In Chains',
            'Nutshell',
        ],
        [
            'trims bare secondary sep before paren',
            'Pearl Jam - Black - Edit (2019)',
            'Pearl Jam',
            'Black',
        ],
        // #2866: Spotify puts the release suffix after a dash and never the
        // artist, so the song is the left side.
        [
            'keeps the song when the right side is a soundtrack suffix',
            'Almost There - From "The Princess and the Frog" / Soundtrack Version',
            'Anika Noni Rose',
            'Almost There',
        ],
        [
            'keeps the song before a live suffix',
            'Ai Se Eu Te Pego - En Vivo',
            'Michel Teló',
            'Ai Se Eu Te Pego',
        ],
        [
            'keeps the song before a 12 inch version suffix',
            'Blue Monday - 12" Version',
            'New Order',
            'Blue Monday',
        ],
        [
            'keeps the song before a live at suffix',
            'Hey Jude - Live at Wembley',
            'Paul McCartney',
            'Hey Jude',
        ],
        [
            'a song title starting with From stays on the right',
            'The Beatles - From Me to You',
            'someuploader123',
            'From Me to You',
        ],
        [
            'a title that only starts with a version word stays on the right',
            'Oasis - Live Forever',
            'someuploader123',
            'Live Forever',
        ],
        [
            'keeps the song before a Japanese "ver." suffix',
            '丸ノ内サディスティック - EXPO Ver.',
            'Sheena Ringo',
            '丸ノ内サディスティック',
        ],
        [
            'keeps the song before an "album ver." suffix',
            'Shogeki - album ver.',
            'Yuko Ando',
            'Shogeki',
        ],
        [
            'keeps the song before a "TV Size" suffix',
            'Yuugure no Tori - TV Size',
            'Shinsei Kamattechan',
            'Yuugure no Tori',
        ],
        [
            'keeps the song before a "self cover" suffix',
            'Blacked out 2020 - self cover',
            'Some Artist',
            'Blacked out 2020',
        ],
        [
            'a song ending in "Cover" stays on the right',
            'Some Band - The Cover',
            'someuploader123',
            'The Cover',
        ],
        [
            'a song called "Cover Me" stays on the right',
            'Bruce Springsteen - Cover Me',
            'someuploader123',
            'Cover Me',
        ],
    ])('%s', (_, input, author, expected) => {
        if (author === undefined) {
            expect(extractSongCore(input)).toBe(expected)
        } else {
            expect(extractSongCore(input, author)).toBe(expected)
        }
    })
})

describe('splitArtistAndSong', () => {
    it('takes the artist from the author when the right side is a release tag (#2866)', () => {
        expect(
            splitArtistAndSong(
                'Almost There - From "The Princess and the Frog" / Soundtrack Version',
                'Anika Noni Rose',
            ),
        ).toEqual({ artist: 'Anika Noni Rose', song: 'Almost There' })
        expect(splitArtistAndSong('Hey Jude - Live at Wembley')).toBeNull()
    })

    it.each([
        [
            'channel author, artist on the left',
            'Justin Bieber - Beauty And A Beat (Official Music Video) ft. Nicki Minaj',
            'JustinBieberVEVO',
            { artist: 'Justin Bieber', song: 'Beauty And A Beat' },
        ],
        [
            'en dash separator',
            'Taylor Swift \u2013 exile (feat. Bon Iver) (Official Lyric Video)',
            'TaylorSwiftVEVO',
            { artist: 'Taylor Swift', song: 'exile' },
        ],
        [
            'inverted, author matches the right side',
            'Halo - Beyonc\u00e9 (Lyrics)',
            'Beyonc\u00e9 - Topic',
            { artist: 'Beyonc\u00e9', song: 'Halo' },
        ],
        [
            'drops upload tags and a bare year from the song',
            'Michael Jackson - Ben 1972 (4K Remastered)',
            'MoonWalker777',
            { artist: 'Michael Jackson', song: 'Ben' },
        ],
        [
            'featured artist before the separator',
            'Drake ft. Jay-Z - Light Up',
            'SomeChannel',
            { artist: 'Drake', song: 'Light Up' },
        ],
        ['no separator', 'Flashing Lights', 'Kanye West', null],
    ])('%s', (_, title, author, expected) => {
        expect(splitArtistAndSong(title, author)).toEqual(expected)
    })
})

describe('cleanTitle — unplugged and hd video noise patterns', () => {
    it.each([
        ['strips (Unplugged)', 'Nutshell (Unplugged)', 'Nutshell'],
        ['strips [Unplugged]', 'Nutshell [Unplugged]', 'Nutshell'],
        ['strips (MTV Unplugged)', 'Nutshell (MTV Unplugged)', 'Nutshell'],
        ['strips (HD Video)', 'Nutshell (HD Video)', 'Nutshell'],
    ])('%s', (_, input, expected) => {
        expect(cleanTitle(input)).toBe(expected)
    })
})

describe('isSpamChannel', () => {
    it.each([
        ['flags "Best Songs"', 'Best Songs', true],
        ['flags "best songs" (case-insensitive)', 'best songs', true],
        ['flags "NCS"', 'NCS', true],
        ['flags "No Copyright Sounds"', 'No Copyright Sounds', true],
        ['does not flag legitimate artist', 'Queen', false],
        ['does not flag another artist', 'HUNTR/X', false],
        ['handles empty author', '', false],
        ['handles whitespace-only author', '   ', false],
    ])('%s', (_, input, expected) => {
        expect(isSpamChannel(input)).toBe(expected)
    })
})

describe('cleanTitle — version variant noise patterns', () => {
    it.each([
        ['strips (Live)', 'Bohemian Rhapsody (Live)', 'Bohemian Rhapsody'],
        ['strips (Acoustic)', 'Creep (Acoustic)', 'Creep'],
        ['strips (Cover)', 'Hallelujah (Cover)', 'Hallelujah'],
        ['strips (Remix)', 'Blinding Lights (Remix)', 'Blinding Lights'],
        [
            'strips (Instrumental)',
            'Shape of You (Instrumental)',
            'Shape of You',
        ],
        ['strips (Explicit Version)', 'Track (Explicit Version)', 'Track'],
        ['strips (Deluxe Edition)', 'Song (Deluxe Edition)', 'Song'],
        ['strips (Bonus Track)', 'Track (Bonus Track)', 'Track'],
    ])('%s', (_, input, expected) => {
        expect(cleanTitle(input)).toBe(expected)
    })
})

describe('cleanTitle — hyphenated version suffixes', () => {
    it.each([
        [
            'strips " – 2011 Remaster" en-dash',
            'Bohemian Rhapsody – 2011 Remaster',
            'Bohemian Rhapsody',
        ],
        ['strips " - Live" hyphen', 'Song Title - Live', 'Song Title'],
        [
            'leaves non-keyword suffix',
            'Song Title - Some Other Suffix',
            'Song Title - Some Other Suffix',
        ],
        [
            'does not strip missing separator',
            'Song Title Remaster',
            'Song Title Remaster',
        ],
        ['strips " - Acoustic"', 'Track - Acoustic', 'Track'],
        ['strips " - Radio Edit"', 'Track - Radio Edit', 'Track'],
        [
            'strips year-remaster suffix',
            'Bohemian Rhapsody - Remastered 2011',
            'Bohemian Rhapsody',
        ],
        ['strips year-only', 'Track - 2024', 'Track'],
        [
            'strips original mix',
            'Electronic Track - Original Mix',
            'Electronic Track',
        ],
        ['preserves normal title', 'Song Name', 'Song Name'],
        ['strips " - Versão Forró"', 'Halo - Versão Forró', 'Halo'],
        ['strips " - Ao Vivo"', 'Evidências - Ao Vivo', 'Evidências'],
        [
            'strips long Ao Vivo',
            'Garota de Ipanema - Ao Vivo em São Paulo',
            'Garota de Ipanema',
        ],
        ['strips " - Forró"', 'Shape of You - Forró', 'Shape of You'],
        [
            'strips final version suffix even with earlier hyphen',
            'Beyoncé - Halo - Versão Forró',
            'Beyoncé - Halo',
        ],
        [
            'does not strip real song title containing version keyword',
            'Motörhead - Live Wire',
            'Motörhead - Live Wire',
        ],
    ])('%s', (_, input, expected) => {
        expect(cleanTitle(input)).toBe(expected)
    })
})

describe('cleanTitle — Acústico variants', () => {
    it.each([
        [
            'strips "(Acústico ao vivo)"',
            'ANATOMIA - Eu sei que é você (Acústico ao vivo)',
            'ANATOMIA - Eu sei que é você',
        ],
        ['strips "- Acústico" suffix', 'Música - Acústico', 'Música'],
    ])('%s', (_, input, expected) => {
        expect(cleanTitle(input)).toBe(expected)
    })
})

describe('cleanTitle — Cover variants', () => {
    it.each([
        ['strips "(Cover)"', 'Hallelujah (Cover)', 'Hallelujah'],
        [
            'strips "(Cover by Someone)"',
            'Água viva (Cover by Carlos)',
            'Água viva',
        ],
        ['strips "- Cover" suffix', 'Água viva - Cover', 'Água viva'],
    ])('%s', (_, input, expected) => {
        expect(cleanTitle(input)).toBe(expected)
    })
})

describe('cleanTitle — tribute and duration annotation noise', () => {
    it.each([
        [
            'strips "(Tributo ao Batman)"',
            'Pearl Jam - Sirens (Tributo ao Batman)',
            'Pearl Jam - Sirens',
        ],
        [
            'strips HH:MM:SS duration',
            'Pearl Jam - Sirens (Legendado) (07:05:14)',
            'Pearl Jam - Sirens',
        ],
        ['leaves MM:SS intact', 'Song Title (03:42)', 'Song Title (03:42)'],
    ])('%s', (_, input, expected) => {
        expect(cleanTitle(input)).toBe(expected)
    })
})

describe('hasVersionMarker', () => {
    it.each([
        'Song Title (Remix)',
        'Song Title (Sped Up)',
        'Song Title (8D Audio)',
        'Song Title - Acoustic',
        'Song Title (Live)',
        'Song Title (Radio Edit)',
    ])('detects a version marker in %j', (title) => {
        expect(hasVersionMarker(title)).toBe(true)
    })

    it.each(['Song Title', 'Bohemian Rhapsody', 'Purple Rain'])(
        'returns false for a plain title with no marker: %j',
        (title) => {
            expect(hasVersionMarker(title)).toBe(false)
        },
    )

    it.each(['Motörhead - Live Wire', 'Artist - Live Wire'])(
        'does not flag a song title that merely contains a version keyword: %j',
        (title) => {
            expect(hasVersionMarker(title)).toBe(false)
        },
    )

    it('flags the last hyphenated segment even with an earlier hyphen in the title', () => {
        expect(hasVersionMarker('Artist - Song Title - Live')).toBe(true)
    })
})

// Prod 2026-11-12/13 (guild Job): autoplay queued another version of a song
// that had just played, because these noise parts kept the song keys apart.
describe('songIdentityKeys', () => {
    const key = (title: string, author?: string) =>
        songIdentityKeys(title, author)

    it.each([
        [
            'SZA - Kill Bill (Official Audio)',
            'SZA',
            'SZA - Kill Bill (SOS Tour Recap)',
            'SZA',
        ],
        [
            'Kanye West - Good Life ft. T-Pain',
            'Kanye West',
            'Good Life',
            'Kanye West',
        ],
        [
            'Michael Jackson - Thriller (Official Video - Shortened Version)',
            'Michael Jackson',
            'Thriller',
            'Michael Jackson',
        ],
        [
            'Michael Jackson - Beat It (Official 4K Video)',
            'Michael Jackson',
            'Beat It - Michael Jackson (Lyrics)',
            'Art of Yourself',
        ],
        [
            'Legends Never Die (ft. Against The Current) | Worlds 2017 - League of Legends',
            'League of Legends',
            'Legends Never Die (Cover)',
            'Someone',
        ],
        [
            'Sweet Home Alabama',
            'Lynyrd Skynyrd',
            'Sweet Home Alabama - Edit',
            'Lynyrd Skynyrd',
        ],
    ])(
        '"%s" and "%s" share a song key',
        (playedTitle, playedAuthor, title, author) => {
            const played = key(playedTitle, playedAuthor)
            expect(key(title, author).some((k) => played.includes(k))).toBe(
                true,
            )
        },
    )

    it.each([
        [
            'SZA - Kill Bill (Official Audio)',
            'SZA',
            'SZA - Snooze (Official Audio)',
            'SZA',
        ],
        [
            'Sweet Home Alabama - Edit',
            'Lynyrd Skynyrd',
            'Free Bird - Edit',
            'Lynyrd Skynyrd',
        ],
        [
            'Fortunate Son - Remastered',
            'Creedence Clearwater Revival',
            'Bad Moon Rising - Remastered',
            'Creedence Clearwater Revival',
        ],
    ])(
        '"%s" and "%s" are different songs',
        (playedTitle, playedAuthor, title, author) => {
            const played = key(playedTitle, playedAuthor)
            expect(key(title, author).some((k) => played.includes(k))).toBe(
                false,
            )
        },
    )

    it('drops the artist half of an "Artist - Song" title', () => {
        expect(key('SZA - Kill Bill (Official Audio)', 'SZA')).toEqual([
            'killbill',
            'killbill+sza',
        ])
    })

    it('keeps the song half when the artist half carries a feature credit', () => {
        const lightUp = key('Drake ft. Jay-Z - Light Up', 'Drake')
        const godsPlan = key("Drake ft. Future - God's Plan", 'Drake')
        expect(lightUp).toContain('lightup')
        expect(godsPlan.some((k) => lightUp.includes(k))).toBe(false)
    })

    it("keeps a fan channel's uploads of different songs by one artist apart", () => {
        const dreamOn = key('Aerosmith - Dream On (Lyrics)', 'Lost Panda')
        const walk = key('Aerosmith - Walk This Way (Lyrics)', 'Lost Panda')
        expect(walk.some((k) => dreamOn.includes(k))).toBe(false)
        expect(dreamOn).not.toContain('aerosmith')
    })

    it('keeps Devanagari combining marks apart', () => {
        expect(key('कु', 'X')).not.toEqual(key('क', 'X'))
    })

    it('returns no key for an empty title', () => {
        expect(key('', 'SZA')).toEqual([])
    })
})
