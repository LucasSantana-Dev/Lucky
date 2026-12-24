import { BaseExtractor, Player, QueryType } from 'discord-player'
import type { ExtractorInfo, SearchResult } from 'discord-player'
import { SoundCloudExtractor } from '@discord-player/extractor'
import { Client } from 'discord.js'
import { registerRemainingExtractors } from './playerFactory'

// ESM only, and Jest cannot require them.
jest.mock('file-type', () => ({ fromFile: jest.fn() }))
jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    errorLog: jest.fn(),
}))
// Not used by a search, and they load the database or ask the network.
jest.mock('./resilientStreamBridge', () => ({}))
jest.mock('./soundcloudMatcher', () => ({}))
jest.mock('./spotifyIsrc', () => ({}))
jest.mock('./prewarmIdentity', () => ({}))
jest.mock('./queueLogContext', () => ({}))

// The fields the bot reads, copied from music.apple.com on 2026-12-23.
const APPLE = 'https://music.apple.com'
const HELLO_COVER =
    'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/08/191404113974.png'
const LIST_COVER =
    'https://is1-ssl.mzstatic.com/image/thumb/Features/v4/a8/4ca32be7.png'

type Item = Record<string, unknown>
type Section = { itemKind: string; items?: Item[] }

const artwork = (url: string) => ({
    dictionary: { url: `${url}/{w}x{h}bb.{f}`, width: 4000, height: 4000 },
})

const page = (sections: Section[], head = '') => {
    const data = {
        data: [{ intent: {}, data: { seoData: { pageTitle: '' }, sections } }],
        userTokenHash: '',
    }
    return `<html><head><title>Apple Music</title>${head}</head><body><script type="application/json" id="serialized-server-data">${JSON.stringify(data)}</script><script>1</script></body></html>`
}

const songPage = (
    { id, albumId, slug, ...item }: Record<string, string>,
    duration: string,
    store = 'us',
) =>
    page(
        [
            {
                itemKind: 'songDetailHeader',
                items: [
                    {
                        artwork: artwork(HELLO_COVER),
                        contentDescriptor: {
                            kind: 'song',
                            identifiers: { storeAdamID: id },
                            url: `${APPLE}/${store}/album/${slug}/${albumId}?i=${id}`,
                        },
                        ...item,
                    },
                ],
            },
            // The lyrics block, and a row of other songs by the artist.
            { itemKind: 'songDetailItemLockup', items: [{ id: 'lyrics' }] },
            { itemKind: 'spacer' },
        ],
        `<meta property="music:song" content="${APPLE}/${store}/song/${slug}/${id}"><meta property="music:song:duration" content="${duration}">`,
    )

const HELLO = {
    id: '1544494392',
    albumId: '1544494115',
    slug: 'hello',
    title: 'Hello',
    artists: 'Adele',
}
const HELLO_URL = `${APPLE}/us/album/hello/1544494115?i=1544494392`

const listHeader = (kind: string, id: string, title: string, by: string) => ({
    itemKind: 'containerDetailHeaderLockup',
    items: [
        {
            title,
            subtitleLinks: [{ title: by }],
            artwork: artwork(LIST_COVER),
            contentDescriptor: {
                kind,
                identifiers: { storeAdamID: id },
                url: `${APPLE}/us/${kind}/name/${id}`,
            },
        },
    ],
})

const listItem = (
    id: string,
    title: string,
    artistName: string,
    duration?: number,
    cover: unknown = null,
) => ({
    title,
    artistName,
    duration,
    artwork: cover,
    contentDescriptor: {
        kind: 'song',
        identifiers: { storeAdamID: id },
        url: `${APPLE}/us/album/name/1452873181?i=${id}`,
    },
})

const UNEARTHED = '/us/album/unearthed/1452873181'
const HITS = '/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb'

/** What music.apple.com answers, by path. Any other path is a 404 page. */
let site: Record<string, string>
let asked: string[]

const answerLikeApple = async (input: unknown) => {
    const url = new URL(String(input))
    asked.push(url.origin)
    const body = url.origin === APPLE ? site[url.pathname] : undefined
    return body === undefined
        ? new Response('<html><body>Not found</body></html>', { status: 404 })
        : new Response(body)
}

/** Takes any query, as the YouTube extractor does with a query of no type. */
class TakesAnything extends BaseExtractor {
    static override identifier = 'test.takes-anything'
    static queries: string[] = []
    override validate = async () => true
    override async handle(query: string): Promise<ExtractorInfo> {
        TakesAnything.queries.push(query)
        return this.createResponse()
    }
}

let player: Player

const search = (link: string): Promise<SearchResult> =>
    player.search(link, { searchEngine: QueryType.AUTO, ignoreCache: true })

const summary = ({ tracks }: SearchResult) =>
    tracks.map((track) => [track.title, track.author, track.duration])

beforeEach(async () => {
    asked = []
    site = {
        '/us/song/1544494392': songPage(HELLO, 'PT4M55S'),
        [UNEARTHED]: page([
            listHeader('album', '1452873181', 'Unearthed', 'Johnny Cash'),
            // A box set has one list per disc.
            {
                itemKind: 'trackLockup',
                items: [
                    listItem('1', 'Pocahontas', 'Johnny Cash', 229_000),
                    listItem('2', 'Trouble In Mind', 'Johnny Cash', 185_000),
                ],
            },
            {
                itemKind: 'trackLockup',
                items: [listItem('1452875626', 'Hurt', 'Johnny Cash', 216_533)],
            },
            { itemKind: 'spacer' },
        ]),
        [HITS]: page([
            listHeader('playlist', 'pl.f4d1', 'Today’s Hits', 'Apple Music'),
            {
                itemKind: 'trackLockup',
                items: [
                    listItem(
                        '3',
                        'Housewife',
                        'Tate McRae',
                        208_810,
                        artwork(HELLO_COVER),
                    ),
                    listItem('4', 'Hello', 'Adele', 295_502),
                ],
            },
        ]),
    }
    jest.spyOn(global, 'fetch').mockImplementation(answerLikeApple as never)
    jest.spyOn(SoundCloudExtractor.prototype, 'activate').mockResolvedValue()

    TakesAnything.queries = []
    player = new Player(new Client({ intents: [] }))
    await registerRemainingExtractors(player)
    await player.extractors.register(TakesAnything, {})
})

afterEach(() => player.destroy())

describe('Apple Music song links', () => {
    it.each([
        ['inside an album', HELLO_URL],
        ['of its own page', `${APPLE}/us/song/hello/1544494392`],
    ])('a link %s gives the Track Apple shows', async (_label, link) => {
        const result = await search(link)

        expect(summary(result)).toEqual([['Hello', 'Adele', '04:55']])
        expect(result.tracks[0].url).toBe(HELLO_URL)
        expect(result.tracks[0].thumbnail).toBe(`${HELLO_COVER}/600x600bb.jpg`)
        expect(result.playlist).toBeNull()
    })

    it('opens the store of the link, since a song may exist only there', async () => {
        const song = {
            id: '1442845504',
            albumId: '1442845496',
            slug: 'constru%C3%A7%C3%A3o',
            title: 'Construção',
            artists: 'Chico Buarque',
        }
        site = { '/br/song/1442845504': songPage(song, 'PT6M24S', 'br') }

        const result = await search(
            `${APPLE}/br/album/constru%C3%A7%C3%A3o/1442845496?i=1442845504`,
        )

        expect(summary(result)).toEqual([
            ['Construção', 'Chico Buarque', '06:24'],
        ])
    })

    it.each([
        ['PT1H2M3S', '01:02:03'],
        ['PT45S', '0:45'],
        ['PT3M', '03:00'],
    ])('reads a duration of %s as %s', async (duration, expected) => {
        site['/us/song/1544494392'] = songPage(HELLO, duration)

        const result = await search(HELLO_URL)

        expect(result.tracks[0].duration).toBe(expected)
    })
})

describe('Apple Music album and playlist links', () => {
    it('an album gives the Tracks of every disc', async () => {
        const result = await search(`${APPLE}${UNEARTHED}`)

        expect(summary(result)).toEqual([
            ['Pocahontas', 'Johnny Cash', '03:49'],
            ['Trouble In Mind', 'Johnny Cash', '03:05'],
            ['Hurt', 'Johnny Cash', '03:36'],
        ])
        expect(result.tracks[2].url).toBe(
            `${APPLE}/us/album/name/1452873181?i=1452875626`,
        )
        expect(result.playlist).toMatchObject({
            title: 'Unearthed',
            type: 'album',
            author: { name: 'Johnny Cash' },
            url: `${APPLE}/us/album/name/1452873181`,
        })
    })

    it('a playlist gives each Track its own artist and cover', async () => {
        const result = await search(`${APPLE}${HITS}`)

        expect(summary(result)).toEqual([
            ['Housewife', 'Tate McRae', '03:28'],
            ['Hello', 'Adele', '04:55'],
        ])
        expect(result.tracks.map((track) => track.thumbnail)).toEqual([
            `${HELLO_COVER}/600x600bb.jpg`,
            // Without one of its own it takes the cover of the list.
            `${LIST_COVER}/600x600bb.jpg`,
        ])
        expect(result.playlist).toMatchObject({
            title: 'Today’s Hits',
            type: 'playlist',
            author: { name: 'Apple Music' },
        })
    })

    it('leaves out only the items it could not search for', async () => {
        site[UNEARTHED] = page([
            listHeader('album', '1452873181', 'Unearthed', 'Johnny Cash'),
            {
                itemKind: 'trackLockup',
                items: [
                    listItem('1', 'Pocahontas', ''),
                    listItem('2', '', 'Johnny Cash'),
                    // Apple gives no duration for a song sold but not streamed.
                    listItem('3', 'Hurt', 'Johnny Cash'),
                ],
            },
        ])

        const result = await search(`${APPLE}${UNEARTHED}`)

        expect(summary(result)).toEqual([['Hurt', 'Johnny Cash', '0:00']])
    })
})

describe('Apple Music pages that cannot be read', () => {
    const links = {
        song: [HELLO_URL, '/us/song/1544494392'],
        album: [`${APPLE}${UNEARTHED}`, UNEARTHED],
        playlist: [`${APPLE}${HITS}`, HITS],
    }

    /** Nothing found, and no other extractor was given the link to search. */
    const expectCleanFailure = async (link: string) => {
        const result = await search(link)
        expect(asked).toEqual([APPLE])
        expect(result.tracks).toEqual([])
        expect(result.playlist).toBeNull()
        expect(TakesAnything.queries).toEqual([])
    }

    describe.each(Object.entries(links))('%s', (_kind, [link, path]) => {
        it.each([
            ['no data', '<html><head><title>Hello</title></head></html>'],
            [
                'broken data',
                '<script id="serialized-server-data">{"data":[</script>',
            ],
            ['data of another shape', page([]).replace('sections', 'blocks')],
            ['no sections of music', page([{ itemKind: 'spacer' }])],
            [
                'a heading and no songs',
                page([listHeader('album', '1', 'Unearthed', 'Johnny Cash')]),
            ],
        ])('a page with %s finds nothing', async (_label, body) => {
            site[path] = body
            await expectCleanFailure(link)
        })

        it('a page that does not exist finds nothing', async () => {
            // Apple sends data in a page and still answers 404 for it.
            const body = site[path]
            jest.mocked(global.fetch).mockImplementation(async (input) => {
                asked.push(new URL(String(input)).origin)
                return new Response(body, { status: 404 })
            })
            await expectCleanFailure(link)
        })

        it('no connection finds nothing', async () => {
            jest.mocked(global.fetch).mockImplementation(async (input) => {
                asked.push(new URL(String(input)).origin)
                throw new TypeError('fetch failed')
            })
            await expectCleanFailure(link)
        })

        it('a page that never answers finds nothing', async () => {
            const timeout = AbortSignal.timeout.bind(AbortSignal)
            jest.spyOn(AbortSignal, 'timeout').mockImplementation(() =>
                timeout(10),
            )
            jest.mocked(global.fetch).mockImplementation(
                (input, init) =>
                    new Promise((_resolve, reject) => {
                        asked.push(new URL(String(input)).origin)
                        init?.signal?.addEventListener('abort', () =>
                            reject(init.signal?.reason),
                        )
                    }),
            )
            await expectCleanFailure(link)
        })
    })

    it.each([
        ['title', { ...HELLO, title: '' }],
        ['artist', { ...HELLO, artists: '' }],
    ])('a song without its %s is not guessed', async (_label, song) => {
        site['/us/song/1544494392'] = songPage(song, 'PT4M55S')
        await expectCleanFailure(HELLO_URL)
    })
})
