import { QueryType } from 'discord-player'
import type { GuildQueue, Track } from 'discord-player'

const findDeezerMatchMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
    infoLog: jest.fn(),
    debugLog: jest.fn(),
}))

jest.mock('@lucky/shared/services', () => ({
    lastFmLinkService: { getByDiscordId: jest.fn() },
}))

jest.mock(
    '../../../functions/music/commands/play/handlers/deezerCatalogMatch',
    () => ({
        ...jest.requireActual(
            '../../../functions/music/commands/play/handlers/deezerCatalogMatch',
        ),
        findDeezerMatchInBackground: (...args: unknown[]) =>
            findDeezerMatchMock(...args),
    }),
)

import { searchLastFmQuery, resetSpotifySearchTracking } from './lastFmSeeder'
import { isByArtist } from './lastFmHits'

const vampira = {
    title: 'Vampira',
    artist: 'Matuê',
    album: 'Máquina do Tempo',
    durationMs: 200_000,
    imageUrl: 'https://cdn/250.jpg',
    coverUrl: 'https://cdn/500.jpg',
}

function upload(title: string, author: string, durationMS = 201_000): Track {
    const t: any = {
        title,
        author,
        durationMS,
        url: `https://www.youtube.com/watch?v=${encodeURIComponent(title)}`,
        metadata: null,
    }
    t.setMetadata = jest.fn((m: unknown) => {
        t.metadata = m
    })
    return t as Track
}

function queueWith(...pages: Track[][]): GuildQueue {
    const search = jest.fn()
    for (const tracks of pages) search.mockResolvedValueOnce({ tracks })
    search.mockResolvedValue({ tracks: [] })
    return {
        player: { search },
        metadata: { vcMemberIds: [] },
        guild: { id: 'guild-1' },
    } as unknown as GuildQueue
}

const searchOf = (queue: GuildQueue) => queue.player.search as jest.Mock

describe('searchLastFmQuery through the Deezer catalog', () => {
    const originalEnv = process.env.HOSTED_YOUTUBE_ENABLED

    beforeEach(() => {
        jest.clearAllMocks()
        resetSpotifySearchTracking()
        delete process.env.HOSTED_YOUTUBE_ENABLED
    })

    afterAll(() => {
        if (originalEnv === undefined) delete process.env.HOSTED_YOUTUBE_ENABLED
        else process.env.HOSTED_YOUTUBE_ENABLED = originalEnv
    })

    it('takes the artist upload of the Deezer song without asking Spotify', async () => {
        findDeezerMatchMock.mockResolvedValue(vampira)
        const reupload = upload('Vampira', 'Lyrics Channel')
        const official = upload('Matuê - Vampira', 'Matuê')
        const queue = queueWith([reupload, official])

        const found = await searchLastFmQuery(
            queue,
            'Matuê Vampira',
            null,
            undefined,
            (t) => isByArtist(t, 'Matuê'),
        )

        expect(found).toEqual([official])
        expect(official.title).toBe('Vampira')
        expect(official.thumbnail).toBe('https://cdn/500.jpg')
        expect(searchOf(queue)).toHaveBeenCalledTimes(1)
        expect(searchOf(queue).mock.calls[0][0]).toBe('Matuê Vampira')
        expect(searchOf(queue).mock.calls[0][1].searchEngine).toBe(
            QueryType.YOUTUBE_SEARCH,
        )
    })

    it('skips an upload of another length than Deezer names', async () => {
        findDeezerMatchMock.mockResolvedValue(vampira)
        const extended = upload('Vampira (Extended)', 'Matuê', 320_000)
        const longCut = upload('Vampira', 'Matuê', 260_000)
        const queue = queueWith([extended, longCut])

        await searchLastFmQuery(queue, 'Matuê Vampira', null)

        // Nothing taken from the Deezer arm: the old engines ran next.
        expect(searchOf(queue).mock.calls.length).toBeGreaterThan(1)
        expect(searchOf(queue).mock.calls[1][1].searchEngine).toBe(
            QueryType.SPOTIFY_SEARCH,
        )
        expect(longCut.title).toBe('Vampira')
        expect(longCut.setMetadata as jest.Mock).not.toHaveBeenCalled()
    })

    it('runs the old engines when Deezer has no match', async () => {
        findDeezerMatchMock.mockResolvedValue(null)
        const hit = upload('Vampira', 'Matuê')
        const queue = queueWith([hit])

        const found = await searchLastFmQuery(queue, 'Matuê Vampira', null)

        expect(found).toEqual([hit])
        expect(searchOf(queue).mock.calls[0][1].searchEngine).toBe(
            QueryType.SPOTIFY_SEARCH,
        )
    })

    it('runs the old engines when the YouTube search throws', async () => {
        findDeezerMatchMock.mockResolvedValue(vampira)
        const hit = upload('Vampira', 'Matuê')
        const search = jest
            .fn()
            .mockRejectedValueOnce(new Error('youtube down'))
            .mockResolvedValue({ tracks: [hit] })
        const queue = {
            player: { search },
            metadata: { vcMemberIds: [] },
            guild: { id: 'guild-1' },
        } as unknown as GuildQueue

        const found = await searchLastFmQuery(queue, 'Matuê Vampira', null)

        expect(found).toEqual([hit])
    })

    it('does not ask Deezer with YouTube turned off', async () => {
        process.env.HOSTED_YOUTUBE_ENABLED = 'false'
        const queue = queueWith([upload('Vampira', 'Matuê')])

        await searchLastFmQuery(queue, 'Matuê Vampira', null)

        expect(findDeezerMatchMock).not.toHaveBeenCalled()
    })
})
