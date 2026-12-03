const prisma = {
    trackHistory: { groupBy: jest.fn() },
    userTrackFeedback: { findMany: jest.fn() },
}

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => prisma,
}))

import { getServerPlaylist, SERVER_PLAYLIST_WINDOW_MS } from './serverPlaylist'

const NOW = new Date('2026-12-03T20:00:00.000Z')

function group(
    title: string,
    author: string,
    count: number,
    isAutoplay = false,
) {
    return { title, author, isAutoplay, _count: { _all: count } }
}

function likes(...keys: string[]) {
    return keys.map((trackKey) => ({ trackKey }))
}

describe('getServerPlaylist', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        prisma.trackHistory.groupBy.mockResolvedValue([])
        prisma.userTrackFeedback.findMany.mockResolvedValue([])
    })

    it('reads the last 30 days of history and only live likes of the guild', async () => {
        await getServerPlaylist('g1', NOW)

        const historyWhere = prisma.trackHistory.groupBy.mock.calls[0][0].where
        expect(historyWhere).toEqual({
            guildId: 'g1',
            playedAt: {
                gte: new Date(NOW.getTime() - SERVER_PLAYLIST_WINDOW_MS),
            },
        })
        expect(prisma.userTrackFeedback.findMany).toHaveBeenCalledWith({
            where: { guildId: 'g1', feedback: 'like', expiresAt: { gt: NOW } },
            select: { trackKey: true },
        })
    })

    it('ranks by requests plus two per like, ignoring autoplay plays as requests', async () => {
        prisma.trackHistory.groupBy.mockResolvedValue([
            group('Requested', 'Artist A', 3),
            group('Liked Pick', 'Artist B', 9, true),
            group('Both', 'Artist C', 1),
        ])
        prisma.userTrackFeedback.findMany.mockResolvedValue(
            likes('likedpick::artistb', 'likedpick::artistb', 'both::artistc'),
        )

        const playlist = await getServerPlaylist('g1', NOW)

        expect(playlist.map((t) => [t.title, t.score])).toEqual([
            ['Liked Pick', 4],
            ['Both', 3],
            ['Requested', 3],
        ])
        expect(playlist[0]).toMatchObject({ requests: 0, likes: 2 })
    })

    it('adds the request count of a song played both as request and autoplay pick', async () => {
        prisma.trackHistory.groupBy.mockResolvedValue([
            group('Song', 'Artist', 2),
            group('Song', 'Artist', 5, true),
        ])

        const playlist = await getServerPlaylist('g1', NOW)

        expect(playlist).toEqual([
            {
                title: 'Song',
                author: 'Artist',
                requests: 2,
                likes: 0,
                score: 2,
            },
        ])
    })

    it('drops songs asked for once and never liked, and unliked autoplay picks', async () => {
        prisma.trackHistory.groupBy.mockResolvedValue([
            group('Once', 'Artist', 1),
            group('Autoplay Only', 'Artist', 12, true),
        ])

        await expect(getServerPlaylist('g1', NOW)).resolves.toEqual([])
    })

    it('skips rows whose title or artist normalizes to nothing', async () => {
        prisma.trackHistory.groupBy.mockResolvedValue([
            group('!!!', 'Artist', 5),
            group('Title', '???', 5),
        ])

        await expect(getServerPlaylist('g1', NOW)).resolves.toEqual([])
    })

    it('caps the playlist at the requested size', async () => {
        prisma.trackHistory.groupBy.mockResolvedValue(
            Array.from({ length: 15 }, (_, i) =>
                group(`Song ${String(i).padStart(2, '0')}`, 'Artist', 20 - i),
            ),
        )

        const playlist = await getServerPlaylist('g1', NOW, 4)

        expect(playlist.map((t) => t.title)).toEqual([
            'Song 00',
            'Song 01',
            'Song 02',
            'Song 03',
        ])
    })
})
