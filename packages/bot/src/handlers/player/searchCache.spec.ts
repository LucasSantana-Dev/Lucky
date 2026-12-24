import {
    BaseExtractor,
    Player,
    QueryType,
    SearchResult,
    Track,
} from 'discord-player'
import { Client } from 'discord.js'
import type { User } from 'discord.js'
import { SearchCache } from './searchCache'

const ana = { id: '1', username: 'ana' } as User
const bia = { id: '2', username: 'bia' } as User
const URL = 'https://www.youtube.com/watch?v=abc'
const HOUR_MS = 60 * 60 * 1000

describe('SearchCache', () => {
    let player: Player
    let cache: SearchCache

    beforeAll(() => {
        player = new Player(new Client({ intents: [] }), {
            queryCache: null,
            skipFFmpeg: true,
        })
    })
    beforeEach(() => {
        jest.useFakeTimers()
        cache = new SearchCache(() => player)
    })
    afterEach(() => jest.useRealTimers())

    function song(source = 'youtube', url = URL): Track {
        const track = new Track(player, {
            title: 'A_song*',
            author: 'Artist',
            duration: '3:20',
            url,
            requestedBy: ana,
            queryType: QueryType.YOUTUBE_VIDEO,
            raw: { source: source as 'youtube' },
            requestMetadata: async () => 'extractor data' as never,
        })
        track.extractor = { identifier: 'yt' } as never
        track.description = 'as sent'
        return track
    }

    const remember = (
        tracks: Track[],
        query = 'a song',
        queryType: SearchResult['queryType'] = QueryType.YOUTUBE_SEARCH,
    ) =>
        cache.addData(
            new SearchResult(player, {
                query,
                queryType,
                tracks,
                requestedBy: ana,
            }),
        )

    const ask = (
        query: string,
        queryType: Parameters<
            SearchCache['resolve']
        >[0]['queryType'] = QueryType.YOUTUBE_SEARCH,
    ) => cache.resolve({ query, queryType, requestedBy: bia })

    it('works as the cache of a real player', async () => {
        const handle = jest.fn(async () => ({
            playlist: null,
            tracks: [song()],
        }))
        class Fake extends BaseExtractor {
            static identifier = 'fake'
            validate = async () => true
            handle = handle as never
        }
        const live: Player = new Player(new Client({ intents: [] }), {
            queryCache: new SearchCache(() => live),
            skipFFmpeg: true,
        })
        await live.extractors.register(Fake, {})
        const options = { searchEngine: QueryType.YOUTUBE_SEARCH }

        const first = await live.search('a song', options)
        const second = await live.search('a song', options)
        const link = await live.search(URL)
        expect(handle).toHaveBeenCalledTimes(1)
        const ids = [first, second, link].map((r) => r.tracks[0].id)
        expect(new Set(ids).size).toBe(3)

        await live.search('a song', { ...options, ignoreCache: true })
        expect(handle).toHaveBeenCalledTimes(2)
    })

    it('gives a pasted link its own track, without what happened to the first one', async () => {
        const first = song()
        await remember([first])
        first.setMetadata({ isAutoplay: true } as never)
        first.title = 'renamed'

        const [track] = (await ask(URL, QueryType.YOUTUBE_VIDEO)).tracks
        expect(track.id).not.toBe(first.id)
        expect(track.requestedBy).toBe(bia)
        expect(track.metadata).toBeNull()
        expect(track.title).toBe(song().title)

        const [again] = (await ask(URL, QueryType.YOUTUBE_VIDEO)).tracks
        expect(again.id).not.toBe(track.id)
    })

    it('keeps what is needed to play the song', async () => {
        const first = song()
        await remember([first])
        const [track] = (await ask(URL)).tracks
        for (const field of [
            'author',
            'url',
            'duration',
            'durationMS',
            'source',
            'queryType',
            'cleanTitle',
            'description',
            'extractor',
        ] as const) {
            expect([field, track[field]]).toEqual([field, first[field]])
        }
        await expect(track.requestMetadata()).resolves.toBe('extractor data')
    })

    it('answers the same YouTube search again for six hours, and a link for one', async () => {
        await remember([song(), song('youtube', `${URL}2`)])
        const urls = async (query: string) =>
            (await ask(query)).tracks.map((t) => t.url)
        await expect(urls('A Song ')).resolves.toEqual([URL, `${URL}2`])
        await expect(urls('another song')).resolves.toEqual([])

        jest.advanceTimersByTime(HOUR_MS)
        await expect(urls(URL)).resolves.toEqual([])
        jest.advanceTimersByTime(5 * HOUR_MS - 1)
        await expect(urls('a song')).resolves.toHaveLength(2)
        jest.advanceTimersByTime(1)
        await expect(urls('a song')).resolves.toEqual([])
    })

    it('keeps a SoundCloud search for an hour', async () => {
        await remember([song('soundcloud')], 'a', QueryType.SOUNDCLOUD_SEARCH)
        const hits = async () =>
            (await ask('a', QueryType.SOUNDCLOUD_SEARCH)).tracks.length
        await expect(hits()).resolves.toBe(1)
        jest.advanceTimersByTime(HOUR_MS)
        await expect(hits()).resolves.toBe(0)
    })

    it('does not mix engines, nor keep what another extractor answered', async () => {
        await remember([song()])
        expect(
            (await ask('a song', QueryType.SOUNDCLOUD_SEARCH)).tracks,
        ).toEqual([])
        await remember([song('soundcloud')], 'stand-in')
        expect((await ask('stand-in')).tracks).toEqual([])
        await remember([song()], 'auto', QueryType.AUTO_SEARCH)
        expect((await ask('auto', QueryType.AUTO_SEARCH)).tracks).toEqual([])
    })

    it('drops the oldest entry when full', async () => {
        await remember([song()])
        const many = Array.from({ length: 2_000 }, (_, i) =>
            song('youtube', `https://example.com/${i}`),
        )
        await remember(many, 'x', QueryType.YOUTUBE_PLAYLIST)
        expect((await ask(URL)).tracks).toEqual([])
        expect((await ask('https://example.com/1999')).tracks).toHaveLength(1)
        // The links a search brings do not push searches out.
        expect((await ask('a song')).tracks).toHaveLength(1)

        for (let i = 0; i < 500; i++) await remember([song()], `other ${i}`)
        expect((await ask('a song')).tracks).toEqual([])
        expect((await ask('other 0')).tracks).toHaveLength(1)
    })
})
