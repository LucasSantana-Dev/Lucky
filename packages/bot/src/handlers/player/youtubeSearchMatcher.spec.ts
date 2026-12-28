import {
    pickYouTubeCandidate,
    missingVersionMarkers,
    requestedVersionMarkers,
    youtubeWatchUrl,
} from './youtubeSearchMatcher'

const target = (
    overrides: Partial<Parameters<typeof pickYouTubeCandidate>[0]> = {},
) => ({
    title: 'Alguém Me Avisou',
    author: 'Fabiana Cozza, Maria Bethânia',
    sourceTitle: 'Alguém Me Avisou',
    duration: '3:46',
    ...overrides,
})

const candidate = (
    id: string,
    title: string,
    channel: string,
    durationSec: number | null,
) => ({ id, title, channel, durationSec })

describe('explicit artist credits', () => {
    it.each([
        ['AC/DC', 'ACDC'],
        ['ACDC', 'AC/DC'],
        ['M.I.A.', 'MIA'],
        ['R.E.M.', 'REM'],
        ['U2', 'U 2'],
    ])('matches the full compact credit for %s and %s', (author, credit) => {
        const song = target({
            title: 'Thunderstruck',
            sourceTitle: 'Thunderstruck',
            author,
            duration: '4:52',
        })
        const hit = candidate(
            'studio',
            credit + ' - Thunderstruck',
            author + ' - Topic',
            292,
        )
        expect(pickYouTubeCandidate(song, [hit]).pick?.id).toBe(hit.id)
    })

    it('keeps a family-name-first upload on the credited Topic channel', () => {
        const lemon = target({
            title: 'Lemon',
            sourceTitle: 'Lemon',
            author: 'Kenshi Yonezu',
            duration: '4:16',
        })
        const hit = candidate(
            'lemon',
            'Yonezu Kenshi - Lemon',
            'Kenshi Yonezu - Topic',
            256,
        )
        expect(pickYouTubeCandidate(lemon, [hit]).pick?.id).toBe(hit.id)
    })

    it('treats a music video label as packaging, not an artist', () => {
        const makka = target({
            title: 'Makka',
            sourceTitle: 'Makka',
            author: 'Yuyoyuppe',
            duration: '2:49',
        })
        const hit = candidate(
            'mv',
            'Official Music Video - Makka',
            'Label',
            169,
        )
        expect(pickYouTubeCandidate(makka, [hit]).pick?.id).toBe(hit.id)
    })

    it.each([
        ['Sia', 'Alessia Cara'],
        ['IU', 'Triumph'],
        ['AC/DC', 'XACDC'],
    ])('does not find %s inside %s', (author, credit) => {
        const rain = target({
            title: 'Rain',
            sourceTitle: 'Rain',
            author,
            duration: '3:00',
        })
        const hit = candidate('other', credit + ' - Rain', 'Label', 180)
        const { ranked, rejected } = pickYouTubeCandidate(rain, [hit])
        expect(ranked).toEqual([])
        expect(rejected[0].reason).toBe('artist')
    })
})

describe('pickYouTubeCandidate', () => {
    // Top 5 of the "official audio" query reported on 2026-10-14.
    const reported = [
        candidate(
            'gQeQ',
            'Maria Bethania - Alguem Me Avisou',
            'Musicolor Radio',
            263,
        ),
        candidate(
            'SMzl',
            'Maria Bethânia - Alguém Me Avisou',
            'Selva Tropical Bar',
            256,
        ),
        candidate(
            'crMQ',
            'Maria Bethânia-Alguém Me Avisou  Remix Prévia #sambarock',
            'Anthony Alves',
            61,
        ),
        candidate('1uMU', 'Alguém Me Avisou', 'Release - Topic', 159),
    ]

    it('rejects every hit of the reported query instead of playing the radio rip', () => {
        const { pick, rejected } = pickYouTubeCandidate(target(), reported)
        expect(pick).toBeNull()
        expect(rejected.map((r) => [r.id, r.reason])).toEqual([
            ['gQeQ', 'channel'],
            ['SMzl', 'duration'],
            // "Remix" is not tagged in this title, so duration rejects it.
            ['crMQ', 'duration'],
            ['1uMU', 'duration'],
        ])
    })

    it('rejects live sessions the Spotify track does not ask for', () => {
        const { pick, rejected } = pickYouTubeCandidate(
            target({
                title: 'The Hardest Thing',
                author: 'Julia Jacklin',
                sourceTitle: 'The Hardest Thing',
                duration: '3:40',
            }),
            [
                candidate(
                    'wc',
                    'The Hardest Thing',
                    'World Cafe and julia jacklin',
                    221,
                ),
                candidate(
                    'kx',
                    'Julia Jacklin - The Hardest Thing (Live Session)',
                    'Some Channel',
                    220,
                ),
                candidate(
                    'ok',
                    'The Hardest Thing',
                    'Julia Jacklin - Topic',
                    220,
                ),
            ],
        )
        expect(rejected.map((r) => [r.id, r.reason])).toEqual([
            ['wc', 'channel'],
            ['kx', 'marker'],
        ])
        expect(pick?.id).toBe('ok')
    })

    it('rejects a " - Live Session" suffix and accepts a session channel when live is asked for', () => {
        const live = target({
            title: 'The Hardest Thing',
            author: 'Julia Jacklin',
            sourceTitle: 'The Hardest Thing - Live',
            duration: '3:40',
        })
        const { pick } = pickYouTubeCandidate(live, [
            candidate(
                'wc',
                'The Hardest Thing',
                'World Cafe and julia jacklin',
                221,
            ),
        ])
        expect(pick?.id).toBe('wc')

        const studio = pickYouTubeCandidate(
            target({
                title: 'The Hardest Thing',
                author: 'Julia Jacklin',
                sourceTitle: 'The Hardest Thing',
                duration: '3:40',
            }),
            [
                candidate(
                    'ls',
                    'Julia Jacklin - The Hardest Thing - Live Session',
                    'Some Channel',
                    220,
                ),
            ],
        )
        expect(studio.rejected.map((r) => r.reason)).toEqual(['marker'])
    })

    it('picks the label upload of the broad query', () => {
        const { pick } = pickYouTubeCandidate(target(), [
            candidate(
                'fino',
                'Alguém Me Avisou | Fabiana Cozza',
                'Biscoito Fino',
                226,
            ),
            candidate(
                'tv',
                'Fabiana Cozza canta "Alguém me avisou", de Dona Ivone Lara',
                'Notícias RedeTV',
                298,
            ),
        ])
        expect(pick?.id).toBe('fino')
    })

    it('rejects "(Ao vivo)" hits for a studio pot-pourri', () => {
        const { pick, rejected } = pickYouTubeCandidate(
            target({
                title: 'Pot-Pourri: Maria de um só João / Luz do teu olhar',
                sourceTitle:
                    'Pot-Pourri: Maria de um só João / Luz do teu olhar',
                author: 'Leci Brandão',
                duration: '3:27',
            }),
            [
                candidate(
                    'HMW9',
                    'Pot-Pourri: Maria de um só João / Luz do teu olhar (Ao vivo)',
                    'Leci Brandão - Topic',
                    207,
                ),
            ],
        )
        expect(pick).toBeNull()
        expect(rejected[0].reason).toBe('marker')
    })

    it('ranks the Topic channel above the artist channel and a fan upload', () => {
        const { pick } = pickYouTubeCandidate(
            target({ author: 'Leci Brandão', duration: '3:46' }),
            [
                candidate(
                    'fan',
                    'Leci Brandão - Alguém Me Avisou',
                    'Samba Fan',
                    226,
                ),
                candidate('vevo', 'Alguém Me Avisou', 'LeciBrandaoVEVO', 228),
                candidate(
                    'topic',
                    'Alguém Me Avisou',
                    'Leci Brandão - Topic',
                    226,
                ),
            ],
        )
        expect(pick?.id).toBe('topic')
    })

    it('allows a marker that is part of the credited artist name', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Taki Taki',
                sourceTitle: 'Taki Taki (with Selena Gomez, Ozuna & Cardi B)',
                author: 'DJ Snake, Selena Gomez',
                duration: '3:32',
            }),
            [
                candidate(
                    'taki',
                    'DJ Snake - Taki Taki ft. Selena Gomez',
                    'DJSnakeVEVO',
                    213,
                ),
            ],
        )
        expect(pick?.id).toBe('taki')
    })

    it('gates on the title without its parentheticals', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Song (feat. Someone)',
                sourceTitle: 'Song (feat. Someone)',
                author: 'Artist',
                duration: '3:00',
            }),
            [candidate('s', 'Song', 'Artist - Topic', 181)],
        )
        expect(pick?.id).toBe('s')
    })

    it('does not read a bare title word as a version marker', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Forever',
                sourceTitle: 'Forever',
                author: 'Artist',
                duration: '4:00',
            }),
            [candidate('lf', 'Live Forever', 'Artist - Topic', 240)],
        )
        expect(pick?.id).toBe('lf')
    })

    it.each([
        'Forever (Live at Wembley)',
        'Forever [Karaoke Version]',
        'Artist - Forever - Remix',
    ])('rejects a tagged version marker: %p', (title) => {
        const { pick, rejected } = pickYouTubeCandidate(
            target({
                title: 'Forever',
                sourceTitle: 'Forever',
                author: 'Artist',
                duration: '4:00',
            }),
            [candidate('v', title, 'Artist - Topic', 240)],
        )
        expect(pick).toBeNull()
        expect(rejected[0].reason).toBe('marker')
    })

    it('reads the trailing " - " segment of a YouTube title as a whole', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Forever',
                sourceTitle: 'Forever',
                author: 'Artist',
                duration: '4:00',
            }),
            [candidate('alf', 'Artist - Live Forever', 'Artist - Topic', 240)],
        )
        expect(pick?.id).toBe('alf')
    })

    // First play on 2.59.4 (2026-10-15): the remix upload was rejected.
    it('accepts the remix a Spotify " - X Remix" title asks for', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Cadê Zé ( Rosângela Macedo) - Nirso Remix',
                sourceTitle: 'Cadê Zé (feat. Rosângela Macedo) - Nirso Remix',
                author: 'Maga Bo, Rosângela Macedo, Nirso',
                duration: '3:50',
            }),
            [
                candidate(
                    'nirso',
                    'Cadê Zé (Nirso Remix) (feat. Rosângela Macedo)',
                    'Maga Bo - Topic',
                    230,
                ),
            ],
        )
        expect(pick?.id).toBe('nirso')
    })

    it('accepts the mix a Spotify " - DJ Mix" title asks for', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Forever - DJ Mix',
                sourceTitle: 'Forever - DJ Mix',
                author: 'Artist',
                duration: '4:00',
            }),
            [candidate('mix', 'Forever (DJ Mix)', 'Artist - Topic', 240)],
        )
        expect(pick?.id).toBe('mix')
    })

    it('accepts the live version a Spotify " - Live at X" title asks for', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Forever - Live at Wembley',
                sourceTitle: 'Forever - Live at Wembley',
                author: 'Artist',
                duration: '4:00',
            }),
            [
                candidate(
                    'live',
                    'Forever (Live at Wembley)',
                    'Artist - Topic',
                    240,
                ),
            ],
        )
        expect(pick?.id).toBe('live')
    })

    it('keeps a duo credited with "&" as one artist', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'The Boxer',
                sourceTitle: 'The Boxer',
                author: 'Simon & Garfunkel',
                duration: '5:08',
            }),
            [
                candidate('fan', 'The Boxer', 'Art Garfunkel Archive', 308),
                candidate('duo', 'The Boxer', 'Simon & Garfunkel', 308),
            ],
        )
        expect(pick?.id).toBe('duo')
    })

    it('matches non-Latin titles', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'アイドル',
                sourceTitle: 'アイドル',
                author: 'YOASOBI',
                duration: '3:33',
            }),
            [
                candidate(
                    'idol',
                    'YOASOBI「アイドル」 Official Music Video',
                    'Ayase / YOASOBI',
                    213,
                ),
            ],
        )
        expect(pick?.id).toBe('idol')
    })

    it('matches a Japanese title glued to the artist or brackets', () => {
        const { pick, rejected } = pickYouTubeCandidate(
            target({
                title: '酸欠少女',
                sourceTitle: '酸欠少女',
                author: 'Sayuri',
                duration: '3:38',
            }),
            [
                candidate('cover', '酸欠少女 歌ってみた', 'someone', 300),
                candidate('glued', 'さユり酸欠少女MV', 'SAYURI', 220),
            ],
        )
        expect(pick?.id).toBe('glued')
        expect(rejected.map((r) => r.reason)).toEqual(['duration'])
    })

    it('does not match a single Japanese character inside another title', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: '雨',
                sourceTitle: '雨',
                author: 'Someone',
                duration: '4:00',
            }),
            [candidate('x', '雨上がりの夜空に', 'someone', 240)],
        )
        expect(pick).toBeNull()
    })

    it('still needs a Latin token as a whole word', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Halo',
                sourceTitle: 'Halo',
                author: 'Beyoncé',
                duration: '4:21',
            }),
            [candidate('x', 'Halogen Lights', 'someone', 261)],
        )
        expect(pick).toBeNull()
    })

    it('skips the duration gate when the Spotify duration is unknown', () => {
        const { pick } = pickYouTubeCandidate(target({ duration: '0:00' }), [
            candidate(
                'nodur',
                'Alguém Me Avisou',
                'Fabiana Cozza - Topic',
                null,
            ),
        ])
        expect(pick?.id).toBe('nodur')
    })

    it('rejects a hit without a duration when the Spotify duration is known', () => {
        const { pick, rejected } = pickYouTubeCandidate(target(), [
            candidate(
                'stream',
                'Alguém Me Avisou',
                'Fabiana Cozza - Topic',
                null,
            ),
        ])
        expect(pick).toBeNull()
        expect(rejected[0].reason).toBe('duration')
    })
})

describe('youtubeWatchUrl', () => {
    it('builds a youtube.com watch URL', () => {
        expect(youtubeWatchUrl('abc_-1')).toBe(
            'https://www.youtube.com/watch?v=abc_-1',
        )
    })
})

describe('pickYouTubeCandidate: title in another script (Wiggler, 5/12)', () => {
    const aoNoSumika = target({
        title: '青のすみか',
        author: 'Tatsuya Kitani',
        sourceTitle: '青のすみか',
        duration: '03:16',
    })
    // Top hits of "青のすみか Tatsuya Kitani" reported on 2026-12-05.
    const reported = [
        candidate(
            'a1',
            'Where Our Blue Is / Tatsuya Kitani',
            'キタニタツヤ / Tatsuya Kitani',
            201,
        ),
        candidate(
            'a2',
            'Tatsuya Kitani - Where Our Blue Is / THE FIRST TAKE',
            'THE FIRST TAKE',
            238,
        ),
        candidate(
            'a3',
            'Jujutsu Kaisen Season 2 - Opening FULL "Ao No Sumika" by Tatsuya Kitani (Lyrics)',
            'Jamong',
            197,
        ),
        candidate(
            'a4',
            'Where Our Blue Is (Acoustic Version)',
            'キタニタツヤ / Tatsuya Kitani',
            204,
        ),
    ]

    it("plays the translated title from the artist's own channel", () => {
        const { pick, rejected } = pickYouTubeCandidate(aoNoSumika, reported)
        expect(pick?.id).toBe('a1')
        expect(rejected.map((r) => [r.id, r.reason])).toEqual([
            ['a2', 'title'],
            ['a3', 'title'],
            ['a4', 'marker'],
        ])
    })

    it('keeps rejecting a translated title from a fan channel', () => {
        const { pick } = pickYouTubeCandidate(aoNoSumika, [
            candidate('f1', 'Where Our Blue Is', 'Some Fan', 196),
        ])
        expect(pick).toBeNull()
    })

    it('keeps rejecting a fan channel that names the artist', () => {
        const { pick } = pickYouTubeCandidate(aoNoSumika, [
            candidate(
                'f2',
                'Where Our Blue Is',
                'Tatsuya Kitani Fan Channel',
                196,
            ),
            candidate('f3', 'Where Our Blue Is', 'Tatsuya Kitani Lyrics', 196),
        ])
        expect(pick).toBeNull()
    })

    it('keeps rejecting an artist-channel upload of a different length', () => {
        const { pick } = pickYouTubeCandidate(aoNoSumika, [
            candidate(
                'd1',
                'Where Our Blue Is (TV Size)',
                'Tatsuya Kitani',
                90,
            ),
            candidate('d2', 'Some Other Song', 'Tatsuya Kitani', 240),
        ])
        expect(pick).toBeNull()
    })

    it('needs a script change: a Latin title still has to match words', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Sweater Weather',
                author: 'The Neighbourhood',
                sourceTitle: 'Sweater Weather',
                duration: '4:00',
            }),
            [candidate('n1', 'Daddy Issues', 'The Neighbourhood', 241)],
        )
        expect(pick).toBeNull()
    })

    it('also reads a romanized Spotify title against a kana upload', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Sonogunjyogaitoshikattayoudatta',
                author: 'n-buna, Yaginuma Kana',
                sourceTitle:
                    'Sonogunjyogaitoshikattayoudatta (feat. Yaginuma Kana)',
                duration: '02:40',
            }),
            [candidate('k1', 'その群青が愛しかったようだった', 'n-buna', 163)],
        )
        expect(pick?.id).toBe('k1')
    })
})

describe('pickYouTubeCandidate: ranked list', () => {
    it('lists every validated hit best first, the pick on top', () => {
        const { pick, ranked } = pickYouTubeCandidate(target(), [
            candidate('r1', 'Alguém Me Avisou', 'Some Uploader', 226),
            candidate('r2', 'Alguém Me Avisou', 'Fabiana Cozza - Topic', 226),
            candidate('r3', 'Unrelated', 'Someone', 226),
        ])
        expect(ranked.map((c) => c.id)).toEqual(['r2', 'r1'])
        expect(pick?.id).toBe('r2')
    })
})

describe('requestedVersionMarkers (#3276)', () => {
    it.each([
        ['Duvet - Acoustic', ['acoustic']],
        ['Song - Nirso Remix', ['remix']],
        ['Song (Ao Vivo)', ['ao vivo']],
        ['Live Forever', []],
        ['Song', []],
    ])('reads %j', (title, markers) => {
        expect(requestedVersionMarkers(title)).toEqual(markers)
    })
})

describe('missingVersionMarkers (#3276)', () => {
    it('matches whole words, not substrings', () => {
        expect(
            missingVersionMarkers('Deliver Me - Live', 'Deliver Me Artist'),
        ).toEqual(['live'])
    })

    it('folds accents when the query already carries the word', () => {
        expect(
            missingVersionMarkers('Song (Acústico)', 'Song Acústico Artist'),
        ).toEqual([])
    })
})

describe('pickYouTubeCandidate: romanized titles (Palácio do Loló and Wiggler, 5/12)', () => {
    const kon = (title: string, duration: string) =>
        target({
            title,
            sourceTitle: title,
            author: 'Ho - Kago Tea Time',
            duration,
        })

    it('reads "Houkago Teatime - Topic" as the Ho-kago Tea Time channel', () => {
        const { pick } = pickYouTubeCandidate(kon('Kirakira Days', '03:40'), [
            candidate(
                'k1',
                'Kira Kira Days (Cut Ver.) - Ho-Kago Tea Time',
                'Cry',
                101,
            ),
            candidate('k2', 'キラキラDays', 'Houkago Teatime - Topic', 221),
        ])
        expect(pick?.id).toBe('k2')
    })

    it('matches a romanized title split into other words', () => {
        const { pick } = pickYouTubeCandidate(
            kon('Tenshi Ni Furetayo!', '04:41'),
            [
                candidate(
                    't1',
                    'Ho-kago Tea Time - Tenshi ni Fureta yo!',
                    'Yunus Andika Putra',
                    274,
                ),
            ],
        )
        expect(pick?.id).toBe('t1')
    })

    it('folds long vowels in romanized titles', () => {
        const { pick } = pickYouTubeCandidate(
            kon('Ohayo, Mata Ashita', '04:55'),
            [
                candidate(
                    'o1',
                    'Ohayou,mata ashita [Ho-kago Tea Time]',
                    'Ho-kago Tea Time [Music]',
                    297,
                ),
            ],
        )
        expect(pick?.id).toBe('o1')
    })

    it('plays the kana upload of a romanized title on the artist channel', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Tarinaifutari',
                sourceTitle: 'Tarinaifutari',
                author: 'Creepy Nuts',
                duration: '03:47',
            }),
            [
                candidate(
                    'c1',
                    '【MV】Creepy Nuts - 2way nice guy',
                    'Creepy Nuts',
                    226,
                ),
                candidate('c2', 'たりないふたり', 'Creepy Nuts', 230),
            ],
        )
        expect(pick?.id).toBe('c2')
    })

    it('folds a doubled vowel in romanized titles', () => {
        const { pick } = pickYouTubeCandidate(
            kon('Ohayo, Mata Ashita', '04:55'),
            [candidate('o2', 'Ohayoo Mata Ashita', 'Someone', 296)],
        )
        expect(pick?.id).toBe('o2')
    })

    it('does not fold vowels across a word boundary', () => {
        const { pick } = pickYouTubeCandidate(
            kon('Ohayo, Mata Ashita', '04:55'),
            [candidate('o3', 'Ohayo Matashita', 'Someone', 296)],
        )
        expect(pick).toBeNull()
    })

    it('compares a short artist unfolded with the channel', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Blue Hour',
                sourceTitle: 'Blue Hour',
                author: 'Lou',
                duration: '3:30',
            }),
            [candidate('l1', 'ブルーアワー', 'Lofi Room', 210)],
        )
        expect(pick).toBeNull()
    })

    it('does not join words into a longer word', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Heaven',
                sourceTitle: 'Heaven',
                author: 'Someone',
                duration: '4:00',
            }),
            [candidate('h1', 'Heavenly Days', 'someone', 240)],
        )
        expect(pick).toBeNull()
    })

    it('still rejects a different song that shares a word', () => {
        const { pick } = pickYouTubeCandidate(kon('Kirakira Days', '03:40'), [
            candidate('x1', 'Days of Summer', 'Ho-kago Tea Time', 220),
        ])
        expect(pick).toBeNull()
    })
})

describe('pickYouTubeCandidate: artist upload of another length (Lucky and Wiggler, 6/12)', () => {
    it('takes the artist upload when every hit failed only on length', () => {
        // Hits of the "Alive And Kicking" broad query; Spotify lists 4:49.
        const { pick, ranked } = pickYouTubeCandidate(
            target({
                title: 'Alive And Kicking',
                author: 'Simple Minds',
                sourceTitle: 'Alive And Kicking',
                duration: '04:49',
            }),
            [
                candidate(
                    'a',
                    'Simple Minds - Alive And Kicking',
                    'Simple Minds',
                    327,
                ),
                candidate(
                    'b',
                    'Alive And Kicking (Remastered 2002)',
                    'Simple Minds',
                    327,
                ),
                candidate(
                    'c',
                    'Simple Minds - Alive And Kicking (HD/lyrics)',
                    'Michaels Hit Music',
                    327,
                ),
                candidate('d', 'Alive And Kicking', 'Simple Minds', 330),
            ],
        )
        expect(pick?.id).toBe('a')
        expect(pick?.lengthRelaxed).toBe(true)
        // Only the artist's own channel, closest length first.
        expect(ranked.map((r) => r.id)).toEqual(['a', 'b', 'd'])
    })

    it('scales the bound with the track: a 3:26 song accepts 40 s more', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Rest Employed',
                author: 'The Stupendium',
                sourceTitle: 'Rest Employed',
                duration: '03:26',
            }),
            [
                candidate(
                    'rest',
                    'REST EMPLOYED | Death and Taxes Song!',
                    'The Stupendium',
                    246,
                ),
            ],
        )
        expect(pick?.id).toBe('rest')
    })

    it('still fails a video far longer than the song', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: "Can't Teach This",
                author: 'The Stupendium',
                sourceTitle: "Can't Teach This",
                duration: '03:57',
            }),
            [
                candidate(
                    'long',
                    "CAN'T TEACH THIS | Two Point Campus Song!",
                    'The Stupendium',
                    330,
                ),
            ],
        )
        expect(pick).toBeNull()
    })

    it('never relaxes for a channel that is not the artist', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Alive And Kicking',
                author: 'Simple Minds',
                sourceTitle: 'Alive And Kicking',
                duration: '04:49',
            }),
            [
                candidate(
                    'fan',
                    'Simple Minds - Alive And Kicking',
                    'Simple Minds Fan Channel',
                    327,
                ),
                candidate(
                    'rip',
                    'Simple Minds - Alive And Kicking',
                    'Radio Rips',
                    327,
                ),
            ],
        )
        expect(pick).toBeNull()
    })

    it('prefers a hit that passes the normal gate', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Alive And Kicking',
                author: 'Simple Minds',
                sourceTitle: 'Alive And Kicking',
                duration: '04:49',
            }),
            [
                candidate('album', 'Alive And Kicking', 'Simple Minds', 327),
                candidate(
                    'edit',
                    'Alive And Kicking',
                    'Simple Minds - Topic',
                    290,
                ),
            ],
        )
        expect(pick?.id).toBe('edit')
        expect(pick?.lengthRelaxed).toBeUndefined()
    })
})

describe('pickYouTubeCandidate: title shapes the word overlap misses (Wiggler, 6/12)', () => {
    it('takes "Two" for "Atlas: Two" from the artist channel', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Atlas: Two',
                author: 'Sleeping At Last',
                sourceTitle: 'Atlas: Two',
                duration: '04:20',
            }),
            [
                candidate(
                    'slowed',
                    'two by sleeping at last (slowed + reverb)',
                    'slowed n reverb',
                    293,
                ),
                candidate('topic', 'Two', 'Sleeping At Last', 259),
            ],
        )
        expect(pick?.id).toBe('topic')
    })

    it('takes the artist video titled "Artist - "Two" (Official Lyric Video)"', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Atlas: Two',
                author: 'Sleeping At Last',
                sourceTitle: 'Atlas: Two',
                duration: '04:20',
            }),
            [
                candidate(
                    'lyric',
                    'Sleeping At Last - "Two" (Official Lyric Video)',
                    'Sleeping At Last',
                    261,
                ),
            ],
        )
        expect(pick?.id).toBe('lyric')
    })

    it('keeps rejecting the subtitle alone on an unrelated channel', () => {
        const { pick, rejected } = pickYouTubeCandidate(
            target({
                title: 'Atlas: Two',
                author: 'Sleeping At Last',
                sourceTitle: 'Atlas: Two',
                duration: '04:20',
            }),
            [candidate('other', 'Two', 'Some Band', 260)],
        )
        expect(pick).toBeNull()
        expect(rejected[0]?.reason).toBe('title')
    })

    it('takes the artist upload for a title with no letters ("&")', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: '&',
                author: 'Tally Hall',
                sourceTitle: '&',
                duration: '03:14',
            }),
            [
                candidate('out', 'Out in the Twilight', 'tallyhall', 172),
                candidate('amp', '&', 'tallyhall', 195),
            ],
        )
        expect(pick?.id).toBe('amp')
    })

    it('rejects a no-letter title off the artist channel or far in length', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: '&',
                author: 'Tally Hall',
                sourceTitle: '&',
                duration: '03:14',
            }),
            [
                candidate(
                    'fan',
                    '& - Tally Hall Lyric Video',
                    'Clovis Pictures',
                    194,
                ),
                candidate('album', 'Good & Evil', 'tallyhall', 2919),
            ],
        )
        expect(pick).toBeNull()
    })

    it('matches a censored title to the spelled-out upload', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Bull\\*\\*\\*t',
                author: 'Mindless Self Indulgence',
                sourceTitle: 'Bull***t',
                duration: '02:42',
            }),
            [
                candidate(
                    'shut',
                    'Shut Me Up',
                    'Mindless Self Indulgence',
                    169,
                ),
                candidate('bs', 'Bullshit [Audio only]', 'Ashley Borden', 161),
            ],
        )
        expect(pick?.id).toBe('bs')
    })

    it('does not let the mask match a different word length pattern', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Bull***t',
                author: 'Mindless Self Indulgence',
                sourceTitle: 'Bull***t',
                duration: '02:42',
            }),
            [candidate('bull', 'Bull', 'Mindless Self Indulgence', 161)],
        )
        expect(pick).toBeNull()
    })

    it('keeps one letter per mask character ("bullet" is not "Bull***t")', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Bull***t',
                author: 'Mindless Self Indulgence',
                sourceTitle: 'Bull***t',
                duration: '02:42',
            }),
            [candidate('bullet', 'Bullet', 'Other Band', 161)],
        )
        expect(pick).toBeNull()
    })

    it('ignores a mask that keeps too few letters ("S***")', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'S***',
                author: 'Some Artist',
                sourceTitle: 'S***',
                duration: '03:00',
            }),
            [candidate('sun', 'Sunshine', 'Other Band', 180)],
        )
        expect(pick).toBeNull()
    })

    it('rejects another song of the artist that contains the subtitle word', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Atlas: Two',
                author: 'Sleeping At Last',
                sourceTitle: 'Atlas: Two',
                duration: '04:20',
            }),
            [
                candidate('hearts', 'Two Hearts', 'Sleeping At Last', 258),
                candidate(
                    'cover',
                    'Two (Sleeping At Last cover)',
                    'Some Singer',
                    260,
                ),
            ],
        )
        expect(pick).toBeNull()
    })
})

describe('pickYouTubeCandidate: title in Arabic script or spelled another way (LUCKY-7H)', () => {
    const lawQalbi = target({
        title: 'Law Qalbi',
        author: 'Qaed Helmy',
        sourceTitle: 'Law Qalbi',
        duration: '5:04',
    })
    const arabicUpload = (
        id: string,
        durationSec: number,
        channel = 'Nojom AlBader',
    ) =>
        candidate(
            id,
            'قائد حلمي - لو قلبي ( النسخة الاصلية )',
            channel,
            durationSec,
        )

    it('plays the Arabic "artist - title" upload from a label channel this close in length', () => {
        const { pick } = pickYouTubeCandidate(lawQalbi, [
            arabicUpload('wR0ly44G0JM', 305),
        ])
        expect(pick?.id).toBe('wR0ly44G0JM')
    })

    it('picks none when cross-script hits carry different titles', () => {
        const { pick } = pickYouTubeCandidate(lawQalbi, [
            arabicUpload('wR0ly44G0JM', 305),
            candidate('w1', 'قائد حلمي - يا حبيبي', 'Nojom AlBader', 304),
        ])
        expect(pick).toBeNull()
    })

    it('takes the closest of several uploads of one cross-script title', () => {
        const { pick, ranked } = pickYouTubeCandidate(lawQalbi, [
            arabicUpload('a', 306),
            candidate('b', 'قائد حلمي - لو قلبي', 'Other Label', 304),
        ])
        expect(pick?.id).toBe('b')
        expect(ranked).toHaveLength(2)
    })

    it('prefers a hit that passes the title gate over a cross-script one', () => {
        const { pick, ranked } = pickYouTubeCandidate(lawQalbi, [
            arabicUpload('ar', 304),
            candidate('lat', 'Qaed Helmy - Law Qalbi', 'Some Uploads', 320),
        ])
        expect(pick?.id).toBe('lat')
        expect(ranked.map((c) => c.id)).toEqual(['lat'])
    })

    it('keeps rejecting an Arabic upload more than 2 s off', () => {
        const { pick, rejected } = pickYouTubeCandidate(lawQalbi, [
            arabicUpload('late', 307),
            arabicUpload('early', 301),
        ])
        expect(pick).toBeNull()
        expect(rejected.map((r) => r.reason)).toEqual(['title', 'title'])
    })

    it('still applies channel and marker rejections to an Arabic upload', () => {
        const { pick, ranked } = pickYouTubeCandidate(lawQalbi, [
            candidate(
                'k',
                'قائد حلمي - لو قلبي (Karaoke)',
                'Nojom AlBader',
                304,
            ),
            arabicUpload('r', 304, 'Rotana Radio'),
            arabicUpload('f', 304, 'Arabic Lyrics'),
        ])
        expect(pick).toBeNull()
        expect(ranked).toEqual([])
    })

    it('needs the "artist - title" shape: a bare or mixed-script title is not enough', () => {
        const { pick } = pickYouTubeCandidate(lawQalbi, [
            candidate('bare', 'لو قلبي', 'Nojom AlBader', 304),
            candidate('mixed', 'قائد حلمي - Ya Habibi', 'Nojom AlBader', 304),
        ])
        expect(pick).toBeNull()
    })

    it('does not read a Latin upload against a kana title (artist not comparable)', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'アイドル',
                sourceTitle: 'アイドル',
                author: 'YOASOBI',
                duration: '3:33',
            }),
            [
                candidate('racing', 'YOASOBI - Racing', 'Some Uploads', 213),
                candidate('mixed', 'YOASOBI - 群青', 'Some Uploads', 213),
            ],
        )
        expect(pick).toBeNull()
    })

    it('keeps playing the artist MV of a kana title over Latin uploads that fit the length', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: '青のすみか',
                sourceTitle: '青のすみか',
                author: 'キタニタツヤ',
                duration: '3:18',
            }),
            [
                candidate(
                    'mv',
                    'キタニタツヤ「青のすみか」MV',
                    'キタニタツヤ',
                    220,
                ),
                candidate('other', 'Kitani - Hakuchuumu', 'Some Uploads', 199),
                candidate('adele', 'Adele - Hello', 'Some Uploads', 198),
            ],
        )
        expect(pick?.id).toBe('mv')
    })

    it('needs a wholly Latin title against a title with letters and no Latin one', () => {
        const byQaed = (title: string) =>
            target({
                title,
                author: 'Qaed Helmy',
                sourceTitle: title,
                duration: '5:04',
            })
        const arabic = candidate(
            'a',
            'قائد حلمي - يا حبيبي',
            'Nojom AlBader',
            304,
        )
        const oneWord = candidate('o', 'قائد حلمي - حب', 'Nojom AlBader', 304)
        expect(pickYouTubeCandidate(byQaed('1999'), [oneWord]).pick).toBeNull()
        expect(
            pickYouTubeCandidate(byQaed('Law قلبي'), [arabic]).pick,
        ).toBeNull()
        expect(
            pickYouTubeCandidate(lawQalbi, [
                candidate('d', '12 34 - 56 78', 'Nojom AlBader', 304),
            ]).pick,
        ).toBeNull()
    })

    it('does not open the gate for a Latin title of the same length', () => {
        const { pick, rejected } = pickYouTubeCandidate(lawQalbi, [
            candidate('l', 'Qaed Helmy - Ya Habibi', 'Nojom AlBader', 304),
        ])
        expect(pick).toBeNull()
        expect(rejected[0].reason).toBe('title')
    })

    const entiMshiti = target({
        title: 'Enti Mshiti',
        author: 'Melhem Zein',
        sourceTitle: 'Enti Mshiti',
        duration: '5:53',
    })

    it('takes the artist video spelled one letter apart ("Mshiti" / "Mchiti")', () => {
        // 26 s off: past the normal 20 s, inside the relaxed bound the
        // artist's own channel already gets.
        const { pick } = pickYouTubeCandidate(entiMshiti, [
            candidate(
                '0_8sdkwUlxc',
                'Melhem Zein - Enti Mchiti [Official Music Video]',
                'Melhem Zein',
                327,
            ),
        ])
        expect(pick?.id).toBe('0_8sdkwUlxc')
        expect(pick?.lengthRelaxed).toBe(true)
    })

    it('keeps the artist video of another length over a cross-script hit', () => {
        const { pick } = pickYouTubeCandidate(entiMshiti, [
            candidate('ar', 'ملحم زين - بيت العز', 'Some Label', 354),
            candidate(
                '0_8sdkwUlxc',
                'Melhem Zein - Enti Mchiti [Official Music Video]',
                'Melhem Zein',
                327,
            ),
        ])
        expect(pick?.id).toBe('0_8sdkwUlxc')
    })

    it('accepts the respelling on the artist channel or with the artist in the title', () => {
        const { ranked } = pickYouTubeCandidate(entiMshiti, [
            candidate('own', 'Enti Mchiti', 'Melhem Zein', 352),
            candidate('named', 'Melhem Zein - Enti Mchiti', 'Rotana', 352),
        ])
        expect(ranked.map((c) => c.id)).toEqual(['own', 'named'])
    })

    it('keeps the normal 20 s bound off the artist channel', () => {
        const { pick, rejected } = pickYouTubeCandidate(entiMshiti, [
            candidate('t', 'Melhem Zein - Enti Mchiti', 'Rotana', 327),
        ])
        expect(pick).toBeNull()
        expect(rejected[0].reason).toBe('duration')
    })

    it('keeps rejecting a near-miss word when the artist is not confirmed', () => {
        const { pick, rejected } = pickYouTubeCandidate(
            target({
                title: 'Faded Angel',
                author: 'Alan Walker',
                sourceTitle: 'Faded Angel',
                duration: '3:32',
            }),
            [
                candidate('plural', 'Faded Angels', 'Random Uploads', 212),
                candidate('letter', 'Fader Angel', 'Random Uploads', 212),
            ],
        )
        expect(pick).toBeNull()
        expect(rejected.map((r) => r.reason)).toEqual(['title', 'title'])
    })

    it('only respells one long word by one letter, even on the artist channel', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Halo Faded Angels',
                author: 'Alan Walker',
                sourceTitle: 'Halo Faded Angels',
                duration: '3:32',
            }),
            [
                candidate('short', 'Hale Faded Angels', 'Alan Walker', 212),
                candidate('singular', 'Halo Faded Angel', 'Alan Walker', 212),
                candidate('swapped', 'Halo Faded Angles', 'Alan Walker', 212),
                candidate('two', 'Halo Fader Angers', 'Alan Walker', 212),
                candidate('digit', 'Halo Faded Angel5', 'Alan Walker', 212),
            ],
        )
        expect(pick).toBeNull()
    })

    it('does not add a respelled word to the one-word miss allowance', () => {
        const { pick } = pickYouTubeCandidate(
            target({
                title: 'Angel Of The Night',
                author: 'Some Band',
                sourceTitle: 'Angel Of The Night',
                duration: '3:30',
            }),
            [
                candidate(
                    'x',
                    'Some Band - Anger Of The Morning',
                    'Some Band',
                    210,
                ),
            ],
        )
        expect(pick).toBeNull()
    })

    it('does not respell against the artist name or tag words', () => {
        const byArtist = (title: string) =>
            target({ title, author: 'Qaed Helmy', sourceTitle: title })
        expect(
            pickYouTubeCandidate(byArtist('Helmi'), [
                candidate('a', 'Qaed Helmy - Ya Habibi', 'Qaed Helmy', 226),
            ]).pick,
        ).toBeNull()
        expect(
            pickYouTubeCandidate(byArtist('Musik'), [
                candidate(
                    't',
                    'Qaed Helmy - Song (Music Video)',
                    'Qaed Helmy',
                    226,
                ),
            ]).pick,
        ).toBeNull()
    })
})

// Songs skipped as "all stages exhausted" in the week of 2026-12-16 while the
// artist's own upload was in the search results.
describe('pickYouTubeCandidate: symbols, joined and cut-off titles (LUCKY-7H)', () => {
    const pickId = (
        request: Parameters<typeof target>[0],
        ...hits: ReturnType<typeof candidate>[]
    ) => pickYouTubeCandidate(target(request), hits).pick?.id ?? null

    it('reads the multiplication sign as an x ("4×4×U" / "4x4xU")', () => {
        const request = {
            title: '4×4×U',
            author: 'Lainey Wilson',
            sourceTitle: '4×4×U',
            duration: '03:59',
        }
        expect(
            pickId(
                request,
                candidate(
                    'lyric',
                    'Lainey Wilson - 4x4xU (Official Lyric Video)',
                    'Lainey Wilson',
                    240,
                ),
            ),
        ).toBe('lyric')
    })

    const medley = {
        title: 'Oitavo Anjo / Porque É Proibido Pisar Na Grama',
        author: '509-E',
        sourceTitle:
            'Oitavo Anjo / Porque É Proibido Pisar Na Grama (Música Incidental)',
        duration: '05:28',
    }

    it('takes the first of two joined songs from the artist channel this close in length', () => {
        expect(
            pickId(medley, candidate('a', '509-E - Oitavo Anjo', '509-E', 329)),
        ).toBe('a')
    })

    it('keeps rejecting the first song alone off the artist channel or far in length', () => {
        expect(
            pickId(
                medley,
                candidate('x', '509-E - Oitavo Anjo', 'Area Descoberta', 329),
                candidate('y', '509-E - Oitavo Anjo', '509-E', 332),
            ),
        ).toBeNull()
    })

    const longTitle =
        "She's the Prettiest Girl at the Party, and She Can Prove It with a Solid Right Hook"
    const cut = {
        title: longTitle,
        author: 'Frank Iero',
        sourceTitle: longTitle,
        duration: '03:36',
    }

    it('takes a very long title cut off on the artist channel', () => {
        expect(
            pickId(
                cut,
                candidate(
                    'a',
                    "frnkiero andthe cellabration - she's the prettiest girl at the party and she... [audio stream]",
                    'Frank Iero',
                    217,
                ),
            ),
        ).toBe('a')
    })

    it('keeps rejecting a cut title from a fan upload', () => {
        expect(
            pickId(
                cut,
                candidate(
                    'x',
                    "she's the prettiest girl at the party",
                    'Frank Iero Lyrics',
                    217,
                ),
            ),
        ).toBeNull()
    })

    it('does not take a shorter song that opens with the same words', () => {
        expect(
            pickId(
                {
                    title: 'Love Me Do Tonight',
                    author: 'Some Band',
                    sourceTitle: 'Love Me Do Tonight',
                    duration: '3:30',
                },
                candidate('x', 'Some Band - Love Me', 'Some Band', 210),
            ),
        ).toBeNull()
    })
})
