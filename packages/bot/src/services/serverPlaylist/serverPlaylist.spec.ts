const prisma = {
    trackHistory: { groupBy: jest.fn(), findFirst: jest.fn() },
    userTrackFeedback: { groupBy: jest.fn() },
}

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => prisma,
}))

import { getServerPlaylist, SERVER_PLAYLIST_WINDOW_MS } from './serverPlaylist'

const NOW = new Date('2026-12-03T20:00:00.000Z')

type Row = {
    title: string
    author: string
    isAutoplay: boolean
    _count: { _all: number }
}

function group(
    title: string,
    author: string,
    count: number,
    isAutoplay = false,
): Row {
    return { title, author, isAutoplay, _count: { _all: count } }
}

function likes(...keys: string[]) {
    const counts = new Map<string, number>()
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1)
    return [...counts].map(([trackKey, n]) => ({
        trackKey,
        _count: { _all: n },
    }))
}

/** Feeds the two history reads: requests only, then every play. */
function history(rows: Row[]) {
    prisma.trackHistory.groupBy.mockImplementation(
        async (args: { where: { isAutoplay?: boolean } }) => {
            const pick =
                args.where.isAutoplay === false
                    ? rows.filter((r) => !r.isAutoplay)
                    : rows
            const merged = new Map<string, Row>()
            for (const r of pick) {
                const k = `${r.title}\u0000${r.author}`
                const m = merged.get(k)
                if (m) m._count._all += r._count._all
                else merged.set(k, { ...r, _count: { _all: r._count._all } })
            }
            return [...merged.values()]
        },
    )
}

describe('getServerPlaylist', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        history([])
        prisma.userTrackFeedback.groupBy.mockResolvedValue([])
        prisma.trackHistory.findFirst.mockResolvedValue(null)
    })

    it('reads the last 30 days of history and only live likes of the guild', async () => {
        await getServerPlaylist('g1', NOW)

        const since = new Date(NOW.getTime() - SERVER_PLAYLIST_WINDOW_MS)
        const wheres = prisma.trackHistory.groupBy.mock.calls.map(
            (call: [{ where: unknown }]) => call[0].where,
        )
        expect(wheres).toEqual([
            { guildId: 'g1', playedAt: { gte: since }, isAutoplay: false },
            { guildId: 'g1', playedAt: { gte: since } },
        ])
        expect(prisma.userTrackFeedback.groupBy).toHaveBeenCalledWith({
            by: ['trackKey'],
            where: { guildId: 'g1', feedback: 'like', expiresAt: { gt: NOW } },
            _count: { _all: true },
        })
    })

    it('ranks by requests plus two per like, ignoring autoplay plays as requests', async () => {
        history([
            group('Requested', 'Artist A', 3),
            group('Liked Pick', 'Artist B', 9, true),
            group('Both', 'Artist C', 1),
        ])
        prisma.userTrackFeedback.groupBy.mockResolvedValue(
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
        history([group('Song', 'Artist', 2), group('Song', 'Artist', 5, true)])

        const playlist = await getServerPlaylist('g1', NOW)

        expect(playlist).toEqual([
            {
                title: 'Song',
                author: 'Artist',
                requests: 2,
                likes: 0,
                score: 2,
                thumbnail: null,
            },
        ])
    })

    it('drops songs asked for once and never liked, and unliked autoplay picks', async () => {
        history([
            group('Once', 'Artist', 1),
            group('Autoplay Only', 'Artist', 12, true),
        ])

        await expect(getServerPlaylist('g1', NOW)).resolves.toEqual([])
    })

    it('skips rows whose title or artist normalizes to nothing', async () => {
        history([group('!!!', 'Artist', 5), group('Title', '???', 5)])

        await expect(getServerPlaylist('g1', NOW)).resolves.toEqual([])
    })

    it('caps the playlist at the requested size', async () => {
        history(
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

    it('attaches the latest artwork of each song from the same window', async () => {
        history([group('Song', 'Artist', 3), group('Other', 'Band', 2)])
        prisma.trackHistory.findFirst.mockImplementation(
            async (args: { where: { title: string } }) =>
                args.where.title === 'Song'
                    ? { thumbnail: 'https://new.jpg' }
                    : null,
        )

        const playlist = await getServerPlaylist('g1', NOW)

        const since = new Date(NOW.getTime() - SERVER_PLAYLIST_WINDOW_MS)
        expect(prisma.trackHistory.findFirst).toHaveBeenCalledWith({
            where: {
                guildId: 'g1',
                playedAt: { gte: since },
                thumbnail: { not: null },
                title: 'Song',
                author: 'Artist',
            },
            select: { thumbnail: true },
            orderBy: { playedAt: 'desc' },
        })
        expect(playlist.map((t) => [t.title, t.thumbnail])).toEqual([
            ['Song', 'https://new.jpg'],
            ['Other', null],
        ])
    })

    it('keeps the playlist when the artwork read fails', async () => {
        history([group('Song', 'Artist', 3)])
        prisma.trackHistory.findFirst.mockRejectedValue(new Error('db down'))

        const playlist = await getServerPlaylist('g1', NOW)

        expect(playlist.map((t) => t.title)).toEqual(['Song'])
        expect(playlist[0].thumbnail).toBeUndefined()
    })
})
