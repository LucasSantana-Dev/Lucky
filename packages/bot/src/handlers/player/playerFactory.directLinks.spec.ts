import http from 'node:http'
import type { AddressInfo } from 'node:net'
import {
    AppleMusicExtractor,
    SoundCloudExtractor,
    VimeoExtractor,
} from '@discord-player/extractor'
import { Player, QueryResolver, QueryType } from 'discord-player'
import type {
    BaseExtractor,
    SearchOptions,
    SearchQueryType,
} from 'discord-player'
import { SpotifyExtractor } from 'discord-player-spotify'
import { YoutubeExtractor } from 'discord-player-youtubei'
import { Client } from 'discord.js'
import { GuardedAttachmentExtractor } from './guardedAttachmentExtractor'
import { registerExtractorsInOrder } from './playerFactory'

// ESM only, and Jest cannot require them. The extractors under test are the
// installed ones: which of them claims a link is what these tests are about.
jest.mock('file-type', () => ({ fromFile: jest.fn() }))
jest.mock('youtubei.js', () => ({
    Platform: { shim: {} },
    Log: { setLevel: jest.fn(), Level: {} },
}))
jest.mock('simple-ytdl-core', () => ({}))
jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    errorLog: jest.fn(),
}))
// Not used by a search, and they load the database or ask the network.
jest.mock('./resilientStreamBridge', () => ({}))
jest.mock('./soundcloudMatcher', () => ({
    refreshSoundCloudClientId: () => Promise.resolve(),
}))
jest.mock('./spotifyIsrc', () => ({ useSpotifyApiForIsrc: () => undefined }))
jest.mock('./prewarmIdentity', () => ({}))
jest.mock('./queueLogContext', () => ({}))

const EXTRACTORS = {
    spotify: SpotifyExtractor,
    youtube: YoutubeExtractor,
    soundcloud: SoundCloudExtractor,
    appleMusic: AppleMusicExtractor,
    vimeo: VimeoExtractor,
    attachment: GuardedAttachmentExtractor,
}
const VIDEO_ID = 'jNQXAC9IVRw'

let hits = 0
const server = http.createServer((_req, res) => {
    hits += 1
    res.writeHead(200, { 'content-type': 'audio/mpeg' })
    res.end('not really audio')
})
const players: Player[] = []
const originalFlag = process.env.HOSTED_YOUTUBE_ENABLED

function serverUrl(path: string): string {
    const { port } = server.address() as AddressInfo
    return `http://127.0.0.1:${port}${path}`
}

/** A player with every extractor in production order, none of them online. */
async function createPlayer({
    youtube,
    loopback = false,
}: {
    youtube: boolean
    loopback?: boolean
}): Promise<Player> {
    process.env.HOSTED_YOUTUBE_ENABLED = String(youtube)
    for (const extractor of Object.values(EXTRACTORS)) {
        jest.spyOn(extractor.prototype, 'activate').mockResolvedValue(undefined)
    }
    const player = new Player(new Client({ intents: [] }), {
        probeTimeout: 200,
    })
    players.push(player)
    if (loopback) {
        const register = player.extractors.register.bind(player.extractors)
        jest.spyOn(player.extractors, 'register').mockImplementation(
            (extractor, options) =>
                register(
                    extractor,
                    (extractor as unknown) === GuardedAttachmentExtractor
                        ? {
                              isAddressAllowed: (address: string) =>
                                  address === '127.0.0.1',
                              allowedHosts: ['127.0.0.1'],
                          }
                        : options,
                ),
        )
    }
    await registerExtractorsInOrder(player)
    return player
}

/** Names the extractors a search asked, each one answering with no tracks. */
async function whoIsAsked(
    query: string,
    options: SearchOptions,
    youtube = true,
): Promise<string[]> {
    const asked: string[] = []
    for (const [name, extractor] of Object.entries(EXTRACTORS)) {
        jest.spyOn(
            extractor.prototype as BaseExtractor,
            'handle',
        ).mockImplementation(async () => {
            asked.push(name)
            return { playlist: null, tracks: [] }
        })
    }
    const player = await createPlayer({ youtube })
    await player.search(query, { ...options, ignoreCache: true })
    return asked
}

/**
 * Names the extractor that streams a track with YouTube on. To play a track,
 * discord-player asks `validate` again, inside a context of its own.
 */
async function whoStreams(url: string, type: string): Promise<string[]> {
    const player = await createPlayer({ youtube: true })
    const picked = await player.extractors.context.provide(
        {
            id: 'play',
            attemptedExtractors: new Set(),
            bridgeAttemptedExtractors: new Set(),
        },
        () =>
            player.extractors.run((extractor) =>
                extractor.validate(url, type as SearchQueryType),
            ),
    )
    return Object.entries(EXTRACTORS)
        .filter(([, extractor]) => picked?.extractor instanceof extractor)
        .map(([name]) => name)
}

beforeAll(async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
})

afterAll(async () => {
    server.closeAllConnections()
    server.close()
    for (const player of players) await player.destroy()
    if (originalFlag === undefined) {
        delete process.env.HOSTED_YOUTUBE_ENABLED
    } else {
        process.env.HOSTED_YOUTUBE_ENABLED = originalFlag
    }
})

describe('direct audio links', () => {
    beforeEach(() => {
        hits = 0
    })

    describe.each([
        ['on', true],
        ['off', false],
    ])('with YouTube %s', (_label, youtube) => {
        // YouTube reads `list` as a playlist of its own, whatever the site.
        it.each(['/song.mp3', '/song.mp3?list=PL123'])(
            'opens %s through the guarded extractor',
            async (path) => {
                const player = await createPlayer({ youtube, loopback: true })
                expect(
                    player.extractors.isRegistered(YoutubeExtractor.identifier),
                ).toBe(youtube)

                const { tracks } = await player.search(serverUrl(path), {
                    searchEngine: QueryType.AUTO,
                    ignoreCache: true,
                })

                expect(tracks.map((track) => track.url)).toEqual([
                    serverUrl(path),
                ])
                expect(tracks[0].extractor).toBeInstanceOf(
                    GuardedAttachmentExtractor,
                )
            },
        )

        it('asks nobody else after refusing a link', async () => {
            const handles = Object.entries(EXTRACTORS).map(
                ([name, extractor]) => ({
                    name,
                    handle: jest.spyOn(
                        extractor.prototype as BaseExtractor,
                        'handle',
                    ),
                }),
            )
            const player = await createPlayer({ youtube })

            const { tracks } = await player.search(serverUrl('/song.mp3'), {
                searchEngine: QueryType.AUTO,
                ignoreCache: true,
            })

            expect(tracks).toEqual([])
            expect(hits).toBe(0)
            expect(
                handles.flatMap(({ name, handle }) =>
                    handle.mock.calls.map(() => name),
                ),
            ).toEqual(['attachment'])
        })
    })
})

describe('links of sites with an extractor of their own', () => {
    describe.each([
        ['on', true],
        ['off', false],
    ])('with YouTube %s', (_label, youtube) => {
        it.each([
            ['soundcloud', 'https://soundcloud.com/some-artist/some-track'],
            ['soundcloud', 'https://soundcloud.com/some-artist/sets/some-set'],
            ['appleMusic', 'https://music.apple.com/us/album/name/1?i=2'],
            ['appleMusic', 'https://music.apple.com/us/album/name/1'],
            ['appleMusic', 'https://music.apple.com/us/playlist/name/pl.1'],
            ['vimeo', 'https://vimeo.com/76979871'],
            ['vimeo', 'https://player.vimeo.com/video/76979871'],
        ])('only %s is asked for %s', async (name, link) => {
            await expect(
                whoIsAsked(link, { searchEngine: QueryType.AUTO }, youtube),
            ).resolves.toEqual([name])
        })
    })

    // The YouTube extractor carries our own stream code (yt-dlp and its
    // fallbacks), and SoundCloud tracks have always played through it.
    it.each([QueryType.SOUNDCLOUD_TRACK, QueryType.SOUNDCLOUD_PLAYLIST])(
        'a track found as %s still plays through our stream code',
        async (type) => {
            await expect(
                whoStreams('https://soundcloud.com/some-artist/a-track', type),
            ).resolves.toEqual(['youtube'])
        },
    )

    it.each([
        ['appleMusic', 'https://music.apple.com/us/album/name/1?i=2'],
        ['vimeo', 'https://vimeo.com/76979871'],
    ])('%s plays its own track', async (name, url) => {
        const { type } = QueryResolver.resolve(url)
        await expect(whoStreams(url, type)).resolves.toEqual([name])
    })
})

describe('other queries with YouTube on', () => {
    it.each([
        `https://www.youtube.com/watch?v=${VIDEO_ID}`,
        `https://music.youtube.com/watch?v=${VIDEO_ID}`,
        `https://youtu.be/${VIDEO_ID}`,
        'https://www.youtube.com/playlist?list=PL123',
        // discord-player does not know these hosts as YouTube.
        'https://www.youtubekids.com/playlist?list=PL123',
        `https://www.youtu.be/${VIDEO_ID}`,
        `https://youtube.com./watch?v=${VIDEO_ID}`,
        'https://www.youtube-nocookie.com/embed/videoseries?list=PL123',
    ])('YouTube is asked for %s', async (link) => {
        await expect(
            whoIsAsked(link, { searchEngine: QueryType.AUTO }),
        ).resolves.toEqual(['youtube'])
    })

    it('Spotify opens its own links', async () => {
        await expect(
            whoIsAsked(
                'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
                { searchEngine: QueryType.AUTO },
            ),
        ).resolves.toEqual(['spotify'])
    })

    // SoundCloud searches these as text, so it would play some other song.
    it.each([
        'https://open.spotify.com/artist/4uLU6hMCjMI75M1A2tKUQC',
        'https://soundcloud.com/some-artist',
    ])('nobody searches %s as a song name', async (link) => {
        await expect(
            whoIsAsked(link, { searchEngine: QueryType.AUTO }),
        ).resolves.not.toContain('soundcloud')
    })

    // "Artist: Song" parses as a URL, so discord-player types it like a link.
    it.each(['Sade Young Lion', 'Sade: Young Lion'])(
        'YouTube searches the text "%s"',
        async (text) => {
            const blockExtractors = [SpotifyExtractor.identifier]
            for (const searchEngine of [
                QueryType.AUTO,
                QueryType.YOUTUBE_SEARCH,
            ]) {
                await expect(
                    whoIsAsked(text, { searchEngine, blockExtractors }),
                ).resolves.toEqual(['youtube'])
            }
        },
    )
})
