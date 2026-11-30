import type { GuildQueue, Track } from 'discord-player'
import type { TrackHistoryEntry } from '@lucky/shared/services'
import {
    dedupeReplayPool,
    leastRecentFirst,
    preferRequested,
    recentlyPlayedKeys,
    resolvePersistentHistoryReplay,
} from './persistentHistoryReplay'

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    warnLog: jest.fn(),
    infoLog: jest.fn(),
}))

function entry(overrides: Partial<TrackHistoryEntry> = {}): TrackHistoryEntry {
    return {
        trackId: 'id',
        title: 'Song',
        author: 'Artist',
        duration: '3:00',
        url: 'https://open.spotify.com/track/song',
        timestamp: 0,
        guildId: 'guildid',
        ...overrides,
    }
}

function trackFor(url: string, title = url): Track {
    return { url, title, author: 'Artist' } as Track
}

function queueWith(search: jest.Mock, queued: Track[] = []): GuildQueue {
    return {
        guild: { id: 'guildid' },
        player: { search },
        tracks: { toArray: () => queued },
        history: { tracks: { toArray: () => [] } },
    } as unknown as GuildQueue
}

const current = trackFor('https://x/playing', 'Playing')

describe('dedupeReplayPool', () => {
    it('drops excluded urls and keys and repeated songs', () => {
        const pool = dedupeReplayPool(
            [
                { url: 'https://x/a', title: 'A', author: 'One' },
                { url: 'https://x/a', title: 'A again', author: 'One' },
                { url: 'https://y/a', title: 'A', author: 'One' },
                { url: 'https://x/playing', title: 'P', author: 'One' },
                { url: 'https://x/b', title: 'Queued', author: 'Two' },
                { url: '', title: 'No url', author: 'Two' },
                { url: 'https://x/c', title: 'C', author: 'Three' },
            ],
            new Set(['https://x/playing']),
            new Set(['queued::two']),
        )
        expect(pool.map((t) => t.url)).toEqual(['https://x/a', 'https://x/c'])
    })
})

describe('preferRequested', () => {
    const isAuto = (item: { auto: boolean }) => item.auto

    it('keeps only the items a person asked for when there are some', () => {
        const items = [
            { id: 'a', auto: true },
            { id: 'b', auto: false },
            { id: 'c', auto: true },
        ]
        expect(preferRequested(items, isAuto).map((i) => i.id)).toEqual(['b'])
    })

    it('falls back to every item when autoplay picked them all', () => {
        const items = [
            { id: 'a', auto: true },
            { id: 'c', auto: true },
        ]
        expect(preferRequested(items, isAuto).map((i) => i.id)).toEqual([
            'a',
            'c',
        ])
    })
})

describe('resolvePersistentHistoryReplay', () => {
    it('replays songs someone asked for over autoplay picks', async () => {
        const search = jest.fn(async (query: string) => ({
            tracks: [trackFor(query)],
        }))

        const tracks = await resolvePersistentHistoryReplay(
            queueWith(search),
            current,
            [
                entry({
                    url: 'https://x/picked',
                    title: 'Picked',
                    isAutoplay: true,
                }),
                entry({ url: 'https://x/asked', title: 'Asked' }),
            ],
            2,
            null,
        )

        expect(tracks.map((t) => t.url)).toEqual(['https://x/asked'])
        expect(search).toHaveBeenCalledTimes(1)
    })

    it('still replays autoplay picks when nothing else is left', async () => {
        const search = jest.fn(async (query: string) => ({
            tracks: [trackFor(query)],
        }))

        const tracks = await resolvePersistentHistoryReplay(
            queueWith(search),
            current,
            [
                entry({
                    url: 'https://x/picked',
                    title: 'Picked',
                    isAutoplay: true,
                }),
            ],
            2,
            null,
        )

        expect(tracks.map((t) => t.url)).toEqual(['https://x/picked'])
    })

    it('resolves non-skipped persisted entries through player search', async () => {
        const search = jest.fn(async (query: string) => ({
            tracks: [trackFor(query)],
        }))

        const tracks = await resolvePersistentHistoryReplay(
            queueWith(search),
            current,
            [
                entry({ url: 'https://x/skipped', title: 'S', skipped: true }),
                entry({ url: 'https://x/kept', title: 'K' }),
            ],
            2,
            null,
        )

        expect(tracks.map((t) => t.url)).toEqual(['https://x/kept'])
        expect(search).toHaveBeenCalledTimes(1)
        expect(search.mock.calls[0][0]).toBe('https://x/kept')
    })

    it('leaves out songs heard too recently to come back', async () => {
        const search = jest.fn(async (query: string) => ({
            tracks: [trackFor(query)],
        }))
        const resting = recentlyPlayedKeys([
            { title: 'Rested', author: 'Artist' },
        ])

        const tracks = await resolvePersistentHistoryReplay(
            queueWith(search),
            current,
            [
                entry({ url: 'https://x/rested', title: 'Rested' }),
                entry({ url: 'https://x/older', title: 'Older' }),
            ],
            2,
            null,
            undefined,
            resting,
        )

        expect(tracks.map((t) => t.url)).toEqual(['https://x/older'])
    })

    it('skips entries that are playing or queued, before and after search', async () => {
        const search = jest.fn(async (_query: string) => ({
            tracks: [trackFor('https://x/playing', 'Playing')],
        }))
        // Same song as the queued track under another url: excluded by its
        // song identity, not by url.
        const queued = {
            url: 'https://y/queued',
            title: 'Queued Song',
            author: 'Other',
        } as Track

        const tracks = await resolvePersistentHistoryReplay(
            queueWith(search, [queued]),
            current,
            [
                entry({ url: 'https://x/playing', title: 'Playing' }),
                entry({
                    url: 'https://x/queued-old',
                    title: 'Queued Song',
                    author: 'Other',
                }),
                entry({ url: 'https://x/other', title: 'O' }),
            ],
            2,
            null,
        )

        expect(search).toHaveBeenCalledTimes(1)
        expect(search.mock.calls[0][0]).toBe('https://x/other')
        // The search resolved to what is already playing: not replayed.
        expect(tracks).toEqual([])
    })

    it('returns at most the limit and tolerates failed searches', async () => {
        const search = jest.fn(async (query: string) => {
            if (query.endsWith('/bad')) throw new Error('boom')
            return { tracks: [trackFor(query)] }
        })
        const history = ['bad', 'alpha', 'bravo', 'charlie'].map((s) =>
            entry({ url: `https://x/${s}`, title: s }),
        )

        const tracks = await resolvePersistentHistoryReplay(
            queueWith(search),
            current,
            history,
            2,
            null,
        )

        expect(tracks).toHaveLength(2)
        expect(tracks.map((t) => t.url)).not.toContain('https://x/bad')
    })

    it('returns nothing when the searches outlast the timeout', async () => {
        jest.useFakeTimers()
        try {
            const search = jest.fn(() => new Promise<never>(() => {}))
            const pending = resolvePersistentHistoryReplay(
                queueWith(search),
                current,
                [entry()],
                2,
                null,
                1_000,
            )
            await jest.advanceTimersByTimeAsync(1_000)
            expect(search).toHaveBeenCalledTimes(1)
            await expect(pending).resolves.toEqual([])
        } finally {
            jest.useRealTimers()
        }
    })

    it('does not search when there is no persisted history', async () => {
        const search = jest.fn()
        const tracks = await resolvePersistentHistoryReplay(
            queueWith(search),
            current,
            [],
            2,
            null,
        )
        expect(tracks).toEqual([])
        expect(search).not.toHaveBeenCalled()
    })
})

describe('recentlyPlayedKeys', () => {
    it('keys only the most recent plays, Japanese titles included', () => {
        const keys = recentlyPlayedKeys(
            [
                { title: '捕食者', author: 'カナリア' },
                { title: 'Kafuka', author: 'Artist' },
                { title: 'Old', author: 'Artist' },
            ],
            2,
        )
        expect(keys.size).toBe(2)
        expect(keys.has('old::artist')).toBe(false)
        expect(keys.has('kafuka::artist')).toBe(true)
    })
})

describe('leastRecentFirst', () => {
    it('puts the item heard longest ago first without changing the input', () => {
        const recentFirst = ['new', 'mid', 'old']
        expect(leastRecentFirst(recentFirst)).toEqual(['old', 'mid', 'new'])
        expect(recentFirst).toEqual(['new', 'mid', 'old'])
    })
})
