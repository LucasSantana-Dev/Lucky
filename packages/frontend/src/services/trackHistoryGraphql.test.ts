import { describe, test, expect, vi, beforeEach } from 'vitest'
import { api } from './api'
import {
    fetchTrackHistoryPage,
    TRACK_HISTORY_PAGE_QUERY,
} from './trackHistoryGraphql'

vi.mock('./api')

const params = { guildId: '123', limit: 50, offset: 0, withStats: true }

function answer(body: unknown) {
    vi.mocked(api.graphql).mockResolvedValue({ data: body } as any)
}

describe('fetchTrackHistoryPage', () => {
    beforeEach(() => vi.clearAllMocks())

    test('sends one query with the page variables', async () => {
        answer({ data: { guild: { trackHistory: { total: 0, entries: [] } } } })

        await fetchTrackHistoryPage(params)

        expect(api.graphql).toHaveBeenCalledTimes(1)
        expect(api.graphql).toHaveBeenCalledWith(
            TRACK_HISTORY_PAGE_QUERY,
            params,
        )
        expect(TRACK_HISTORY_PAGE_QUERY).toContain(
            'stats @include(if: $withStats)',
        )
    })

    test('maps history and stats to the page shapes', async () => {
        answer({
            data: {
                guild: {
                    stats: {
                        totalTracks: 3,
                        totalPlayTime: 600,
                        topArtists: [{ artist: 'Queen', plays: 2 }],
                        topTracks: [
                            {
                                trackId: 't1',
                                title: 'Song',
                                author: 'Queen',
                                url: 'https://x/1',
                                thumbnail: null,
                                plays: 2,
                            },
                        ],
                    },
                    trackHistory: {
                        total: 3,
                        entries: [
                            {
                                trackId: 't1',
                                title: 'Song',
                                author: 'Queen',
                                duration: '3:00',
                                url: 'https://x/1',
                                thumbnail: 'https://i.ytimg.com/a.jpg',
                                playedAt: '2026-12-01T00:00:00.000Z',
                                playedBy: null,
                                playedByName: null,
                            },
                        ],
                    },
                },
            },
        })

        const page = await fetchTrackHistoryPage(params)

        expect(page.total).toBe(3)
        expect(page.history[0]).toEqual({
            trackId: 't1',
            title: 'Song',
            author: 'Queen',
            duration: '3:00',
            url: 'https://x/1',
            timestamp: Date.UTC(2026, 11, 1),
            playedBy: undefined,
            playedByName: null,
            thumbnail: 'https://i.ytimg.com/a.jpg',
        })
        expect(page.stats?.topTracks[0].thumbnail).toBeUndefined()
        expect(page.stats?.totalPlayTime).toBe(600)
    })

    test('returns null stats when they were not asked for', async () => {
        answer({ data: { guild: { trackHistory: { total: 0, entries: [] } } } })

        const page = await fetchTrackHistoryPage({
            ...params,
            withStats: false,
        })

        expect(page.stats).toBeNull()
    })

    test('fails when the server denies the history', async () => {
        answer({
            data: { guild: { trackHistory: null } },
            errors: [{ message: 'Forbidden', path: ['guild', 'trackHistory'] }],
        })

        await expect(fetchTrackHistoryPage(params)).rejects.toThrow('Forbidden')
    })

    test('fails when the server is not visible to the user', async () => {
        answer({ data: { guild: null } })

        await expect(fetchTrackHistoryPage(params)).rejects.toThrow(
            'Track history unavailable',
        )
    })
})
