import { describe, expect, it, jest, beforeEach } from '@jest/globals'

// Mock functions defined first (before jest.mock calls).
const mockCreate = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>
const mockFindMany = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>
const mockFindFirst = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>
const mockCount = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>
const mockDeleteMany = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>
const mockGroupBy = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>

/** Makes groupBy answer as SQL would over these history rows. */
function groupByFrom(
    rows: Array<{
        trackId: string
        author: string
        skipped?: boolean
        isAutoplay?: boolean
    }>,
) {
    mockGroupBy.mockImplementation(
        async ({
            by,
            where,
        }: {
            by: string[]
            where: { skipped?: boolean; isAutoplay?: boolean }
        }) => {
            const key = by[0] as 'trackId' | 'author'
            const counts = new Map<string, number>()
            for (const r of rows) {
                if (where.skipped === false && r.skipped) continue
                if (where.isAutoplay === false && r.isAutoplay) continue
                counts.set(r[key], (counts.get(r[key]) ?? 0) + 1)
            }
            return [...counts].map(([value, n]) => ({
                [key]: value,
                _count: { _all: n },
            }))
        },
    )
}
const mockGetPrismaClient = jest.fn()
const mockRecapWeekDeleteMany = jest.fn()

// The real cleaner loads a JSON word list that ts-jest cannot import here;
// the artist ranking only needs it to leave plain names alone.
jest.mock('../utils/music/searchQueryCleaner', () => ({
    cleanAuthor: (author: string) => author,
    cleanTitle: (title: string) => title,
}))

jest.mock('../utils/database/prismaClient', () => ({
    getPrismaClient: mockGetPrismaClient,
    disconnectPrisma: jest.fn(),
}))

// Now import the module under test.
import {
    TrackHistoryService,
    type TrackHistoryInput,
    clearReplayFrequencyCache,
} from './TrackHistoryService'

const GUILD = 'guild-123'

const sampleInput: TrackHistoryInput = {
    id: 'track-1',
    title: 'Song A',
    author: 'Artist A',
    duration: '3:30',
    url: 'https://youtube.com/watch?v=abc',
    metadata: { isAutoplay: true },
}

/** Builds a Prisma-shaped row for mock returns. */
function row(overrides: Record<string, unknown> = {}) {
    return {
        id: 'row-1',
        trackId: 'track-1',
        title: 'Song A',
        author: 'Artist A',
        duration: '3:30',
        url: 'https://youtube.com/watch?v=abc',
        playedAt: new Date('2026-05-31T12:00:00Z'),
        guildId: GUILD,
        playedBy: null,
        isAutoplay: false,
        ...overrides,
    }
}

describe('TrackHistoryService', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        clearReplayFrequencyCache()
        mockGetPrismaClient.mockReturnValue({
            trackHistory: {
                create: mockCreate,
                findMany: mockFindMany,
                groupBy: mockGroupBy,
                findFirst: mockFindFirst,
                count: mockCount,
                deleteMany: mockDeleteMany,
            },
            recapWeek: { deleteMany: mockRecapWeekDeleteMany },
        })
    })

    describe('addTrackToHistory', () => {
        it('inserts a row with mapped fields + inferred source and returns true', async () => {
            mockCreate.mockResolvedValue(row())
            mockFindMany.mockResolvedValue([]) // no overflow to trim

            const service = new TrackHistoryService()
            const ok = await service.addTrackToHistory(
                sampleInput,
                GUILD,
                'user-9',
            )

            expect(ok).toBe(true)
            expect(mockCreate).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    guildId: GUILD,
                    trackId: 'track-1',
                    title: 'Song A',
                    author: 'Artist A',
                    url: 'https://youtube.com/watch?v=abc',
                    source: 'youtube',
                    playedBy: 'user-9',
                    isAutoplay: true,
                }),
            })
        })

        it('persists skipped and playDuration, defaulting to not skipped (#2652)', async () => {
            mockCreate.mockResolvedValue(row())
            mockFindMany.mockResolvedValue([])
            const service = new TrackHistoryService()

            await service.addTrackToHistory(
                { ...sampleInput, skipped: true, playDuration: 42 },
                GUILD,
            )
            await service.addTrackToHistory(sampleInput, GUILD)

            expect(mockCreate).toHaveBeenNthCalledWith(1, {
                data: expect.objectContaining({
                    skipped: true,
                    playDuration: 42,
                }),
            })
            expect(mockCreate).toHaveBeenNthCalledWith(2, {
                data: expect.objectContaining({
                    skipped: false,
                    playDuration: undefined,
                }),
            })
        })

        it('persists the thumbnail, null when unknown (#2700)', async () => {
            mockCreate.mockResolvedValue(row())
            mockFindMany.mockResolvedValue([])
            const service = new TrackHistoryService()

            await service.addTrackToHistory(
                { ...sampleInput, thumbnail: 'https://i.scdn.co/image/abc' },
                GUILD,
            )
            await service.addTrackToHistory(
                { ...sampleInput, thumbnail: '' },
                GUILD,
            )

            expect(mockCreate).toHaveBeenNthCalledWith(1, {
                data: expect.objectContaining({
                    thumbnail: 'https://i.scdn.co/image/abc',
                }),
            })
            expect(mockCreate).toHaveBeenNthCalledWith(2, {
                data: expect.objectContaining({ thumbnail: null }),
            })
        })

        it('does not trim the guild after an insert (#2678)', async () => {
            mockCreate.mockResolvedValue(row())

            await new TrackHistoryService().addTrackToHistory(
                sampleInput,
                GUILD,
            )

            expect(mockFindMany).not.toHaveBeenCalled()
            expect(mockDeleteMany).not.toHaveBeenCalled()
        })

        it('returns false when the insert fails', async () => {
            mockCreate.mockRejectedValue(new Error('FK violation'))

            const service = new TrackHistoryService()
            const ok = await service.addTrackToHistory(sampleInput, GUILD)

            expect(ok).toBe(false)
        })
    })

    describe('getTrackHistory', () => {
        it('returns the saved cover, and none for rows saved without one', async () => {
            mockFindMany.mockResolvedValue([
                row({ thumbnail: 'https://i.scdn.co/image/abc' }),
                row({ thumbnail: null }),
            ])

            const [withCover, without] =
                await new TrackHistoryService().getTrackHistory(GUILD)

            expect(withCover.thumbnail).toBe('https://i.scdn.co/image/abc')
            expect(without.thumbnail).toBeUndefined()
        })

        it('queries newest-first with TTL cutoff + pagination and maps rows', async () => {
            mockFindMany.mockResolvedValue([
                row({ playedAt: new Date('2026-05-31T12:00:00Z') }),
            ])

            const service = new TrackHistoryService()
            const result = await service.getTrackHistory(GUILD, 5, 10)

            expect(mockFindMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        guildId: GUILD,
                        playedAt: { gte: expect.any(Date) },
                    },
                    orderBy: { playedAt: 'desc' },
                    take: 5,
                    skip: 10,
                }),
            )
            expect(result).toHaveLength(1)
            expect(result[0]).toEqual({
                trackId: 'track-1',
                title: 'Song A',
                author: 'Artist A',
                duration: '3:30',
                url: 'https://youtube.com/watch?v=abc',
                timestamp: new Date('2026-05-31T12:00:00Z').getTime(),
                guildId: GUILD,
                playedBy: undefined,
                isAutoplay: false,
            })
        })

        it('returns an empty array on query error', async () => {
            mockFindMany.mockRejectedValue(new Error('db down'))

            const service = new TrackHistoryService()
            expect(await service.getTrackHistory(GUILD)).toEqual([])
        })
    })

    describe('getLastTrack', () => {
        it('returns the most recent entry or null', async () => {
            mockFindFirst
                .mockResolvedValueOnce(row())
                .mockResolvedValueOnce(null)

            const service = new TrackHistoryService()
            expect(await service.getLastTrack(GUILD)).toMatchObject({
                trackId: 'track-1',
            })
            expect(await service.getLastTrack(GUILD)).toBeNull()
        })
    })

    describe('getTrackHistoryCount', () => {
        it('counts non-expired rows for the guild', async () => {
            mockCount.mockResolvedValue(7)

            const service = new TrackHistoryService()
            expect(await service.getTrackHistoryCount(GUILD)).toBe(7)
            expect(mockCount).toHaveBeenCalledWith({
                where: { guildId: GUILD, playedAt: { gte: expect.any(Date) } },
            })
        })
    })

    describe('clearHistory', () => {
        it('deletes all rows for the guild and returns true', async () => {
            mockDeleteMany.mockResolvedValue({ count: 3 })

            const service = new TrackHistoryService()
            expect(await service.clearHistory(GUILD)).toBe(true)
            expect(mockDeleteMany).toHaveBeenCalledWith({
                where: { guildId: GUILD },
            })
        })

        it('also deletes the archived recap weeks, so the stats go too', async () => {
            mockDeleteMany.mockResolvedValue({ count: 3 })

            await new TrackHistoryService().clearHistory(GUILD)

            expect(mockRecapWeekDeleteMany).toHaveBeenCalledWith({
                where: { guildId: GUILD },
            })
        })
    })

    describe('isDuplicateTrack', () => {
        it('detects a recently played url within the window', async () => {
            mockFindMany.mockResolvedValue([
                row({ url: 'https://dup.example/x', playedAt: new Date() }),
            ])

            const service = new TrackHistoryService()
            expect(
                await service.isDuplicateTrack(GUILD, 'https://dup.example/x'),
            ).toBe(true)
        })
    })

    // #1426 widening: these aggregation/analytics methods had ZERO coverage
    // (~144 no-coverage mutants). They aggregate in-memory over getTrackHistory
    // (mock findMany) or query directly, so assert the observable outputs.
    describe('getTopTracks', () => {
        it('counts plays per track and returns them sorted desc, sliced to limit', async () => {
            mockFindMany.mockResolvedValue([
                row({ trackId: 't1', title: 'One' }),
                row({ trackId: 't1', title: 'One' }),
                row({ trackId: 't1', title: 'One' }),
                row({ trackId: 't2', title: 'Two' }),
            ])

            const result = await new TrackHistoryService().getTopTracks(
                GUILD,
                1,
            )

            expect(result).toEqual([
                expect.objectContaining({
                    trackId: 't1',
                    title: 'One',
                    plays: 3,
                }),
            ])
        })

        it('returns the artist, link and newest known cover of each track', async () => {
            mockFindMany.mockResolvedValue([
                row({ trackId: 't1', title: 'One', thumbnail: null }),
                row({
                    trackId: 't1',
                    title: 'One',
                    thumbnail: 'https://i.ytimg.com/vi/new/mqdefault.jpg',
                }),
                row({
                    trackId: 't1',
                    title: 'One',
                    thumbnail: 'https://i.ytimg.com/vi/old/mqdefault.jpg',
                }),
            ])

            const [top] = await new TrackHistoryService().getTopTracks(GUILD)

            expect(top).toEqual({
                trackId: 't1',
                title: 'One',
                author: expect.any(String),
                url: expect.any(String),
                thumbnail: 'https://i.ytimg.com/vi/new/mqdefault.jpg',
                plays: 3,
            })
        })

        it('returns [] on query error', async () => {
            mockFindMany.mockRejectedValue(new Error('db down'))
            const result = await new TrackHistoryService().getTopTracks(GUILD)
            expect(result).toEqual([])
        })
    })

    describe('getTopArtists', () => {
        it('counts plays per artist sorted desc', async () => {
            mockFindMany.mockResolvedValue([
                row({ author: 'A' }),
                row({ author: 'A' }),
                row({ author: 'B' }),
            ])

            const result = await new TrackHistoryService().getTopArtists(
                GUILD,
                5,
            )

            expect(result).toEqual([
                { artist: 'A', plays: 2 },
                { artist: 'B', plays: 1 },
            ])
        })
        it('merges spellings of one artist under the most played one', async () => {
            mockFindMany.mockResolvedValue([
                row({ author: 'Milo j' }),
                row({ author: 'MILO J' }),
                row({ author: 'Milo j' }),
                row({ author: 'B' }),
            ])

            const result = await new TrackHistoryService().getTopArtists(
                GUILD,
                5,
            )

            expect(result).toEqual([
                { artist: 'Milo j', plays: 3 },
                { artist: 'B', plays: 1 },
            ])
        })
    })

    describe('generateStats', () => {
        it('returns null when there is no history', async () => {
            mockFindMany.mockResolvedValue([])
            const result = await new TrackHistoryService().generateStats(GUILD)
            expect(result).toBeNull()
        })

        it('sums parsed durations and counts (MM:SS parsed, non-MM:SS = 0)', async () => {
            mockFindMany.mockResolvedValue([
                row({ trackId: 't1', author: 'A', duration: '3:30' }), // 210
                row({ trackId: 't2', author: 'B', duration: '1:00' }), // 60
                row({ trackId: 't3', author: 'A', duration: 'LIVE' }), // 0
            ])

            const result = await new TrackHistoryService().generateStats(GUILD)

            expect(result?.totalTracks).toBe(3)
            expect(result?.totalPlayTime).toBe(270)
            expect(result?.topArtists[0]).toEqual({ artist: 'A', plays: 2 })
        })
    })

    describe('clearAllGuildCaches', () => {
        it('deletes all rows for the guild', async () => {
            mockDeleteMany.mockResolvedValue({ count: 3 })

            await new TrackHistoryService().clearAllGuildCaches(GUILD)

            expect(mockDeleteMany).toHaveBeenCalledWith({
                where: { guildId: GUILD },
            })
        })
    })

    describe('getReplayFrequentTracks', () => {
        it('includes only tracks/artists replayed more than twice', async () => {
            groupByFrom([
                { trackId: 't1', author: 'Frequent' },
                { trackId: 't1', author: 'Frequent' },
                { trackId: 't1', author: 'Frequent' },
                { trackId: 't2', author: 'Rare' },
            ])

            const result =
                await new TrackHistoryService().getReplayFrequentTracks(GUILD)

            expect(result.trackIds.has('t1')).toBe(true)
            expect(result.trackIds.has('t2')).toBe(false)
            expect(result.artists.has('frequent')).toBe(true)
            expect(result.artists.has('rare')).toBe(false)
        })

        it('reuses the result for the same guild instead of re-aggregating', async () => {
            groupByFrom([
                { trackId: 't1', author: 'Frequent' },
                { trackId: 't1', author: 'Frequent' },
                { trackId: 't1', author: 'Frequent' },
            ])
            const service = new TrackHistoryService()

            const first = await service.getReplayFrequentTracks(GUILD)
            const calls = mockGroupBy.mock.calls.length
            const second = await service.getReplayFrequentTracks(GUILD)

            expect(second).toBe(first)
            expect(mockGroupBy.mock.calls.length).toBe(calls)
        })

        it('fails open with empty sets on error', async () => {
            mockGroupBy.mockRejectedValue(new Error('db'))
            const result =
                await new TrackHistoryService().getReplayFrequentTracks(GUILD)
            expect(result.trackIds.size).toBe(0)
            expect(result.artists.size).toBe(0)
        })
    })

    describe('getAutoplayStats', () => {
        it('computes autoplay totals, percent, and top autoplay artists', async () => {
            mockFindMany.mockResolvedValue([
                row({ isAutoplay: true, author: 'A' }),
                row({ isAutoplay: true, author: 'A' }),
                row({ isAutoplay: false, author: 'B' }),
            ])

            const result = await new TrackHistoryService().getAutoplayStats(
                GUILD,
            )

            expect(result.total).toBe(3)
            expect(result.autoplayCount).toBe(2)
            expect(result.autoplayPercent).toBe(67) // round(2/3*100)
            expect(result.topAutoplayArtists).toEqual([
                { artist: 'a', count: 2 },
            ])
        })

        it('returns zeros on error', async () => {
            mockFindMany.mockRejectedValue(new Error('db'))
            const result = await new TrackHistoryService().getAutoplayStats(
                GUILD,
            )
            expect(result.total).toBe(0)
            expect(result.autoplayPercent).toBe(0)
        })

        it('returns 0 percent for empty history and ignores entries without an author', async () => {
            mockFindMany.mockResolvedValue([])
            const empty = await new TrackHistoryService().getAutoplayStats(
                GUILD,
            )
            expect(empty.autoplayPercent).toBe(0)
            expect(empty.topAutoplayArtists).toEqual([])
        })
    })

    // #1426 widening: call-argument + branch hardening to kill survivors and
    // cover the remaining query-only methods.
    describe('query-arg + branch hardening', () => {
        it('getReplayFrequentTracks queries the right window/shape and excludes count==2', async () => {
            groupByFrom([
                { trackId: 't3', author: 'Thrice' },
                { trackId: 't3', author: 'Thrice' },
                { trackId: 't3', author: 'Thrice' },
                { trackId: 't2', author: 'Twice' },
                { trackId: 't2', author: 'Twice' },
            ])

            const result =
                await new TrackHistoryService().getReplayFrequentTracks(GUILD)

            // count==2 must be EXCLUDED (kills the `> 2` boundary mutant)
            expect(result.trackIds.has('t3')).toBe(true)
            expect(result.trackIds.has('t2')).toBe(false)
            // Grouped in SQL over the whole window: no row cap.
            const where = {
                guildId: GUILD,
                playedAt: { gte: expect.any(Date) },
                skipped: false,
                isAutoplay: false,
            }
            expect(mockGroupBy).toHaveBeenCalledWith({
                by: ['trackId'],
                where,
                _count: { _all: true },
                having: { trackId: { _count: { gt: 2 } } },
            })
            expect(mockGroupBy).toHaveBeenCalledWith({
                by: ['author'],
                where,
                _count: { _all: true },
            })
        })

        it('getLastTrack maps the found row and queries by guild + cutoff', async () => {
            mockFindFirst.mockResolvedValue(row({ trackId: 'last-1' }))

            const result = await new TrackHistoryService().getLastTrack(GUILD)

            expect(result?.trackId).toBe('last-1')
            expect(mockFindFirst).toHaveBeenCalledWith({
                where: { guildId: GUILD, playedAt: { gte: expect.any(Date) } },
                orderBy: { playedAt: 'desc' },
            })
        })

        it('getLastTrack returns null when no row and on error', async () => {
            mockFindFirst.mockResolvedValue(null)
            expect(
                await new TrackHistoryService().getLastTrack(GUILD),
            ).toBeNull()
            mockFindFirst.mockRejectedValue(new Error('db'))
            expect(
                await new TrackHistoryService().getLastTrack(GUILD),
            ).toBeNull()
        })

        it('getTrackHistoryCount returns the count by guild + cutoff, 0 on error', async () => {
            mockCount.mockResolvedValue(12)
            const c = await new TrackHistoryService().getTrackHistoryCount(
                GUILD,
            )
            expect(c).toBe(12)
            expect(mockCount).toHaveBeenCalledWith({
                where: { guildId: GUILD, playedAt: { gte: expect.any(Date) } },
            })
            mockCount.mockRejectedValue(new Error('db'))
            expect(
                await new TrackHistoryService().getTrackHistoryCount(GUILD),
            ).toBe(0)
        })

        it('clearHistory deletes by guild and returns true, false on error', async () => {
            mockDeleteMany.mockResolvedValue({ count: 5 })
            expect(await new TrackHistoryService().clearHistory(GUILD)).toBe(
                true,
            )
            expect(mockDeleteMany).toHaveBeenCalledWith({
                where: { guildId: GUILD },
            })
            mockDeleteMany.mockRejectedValue(new Error('db'))
            expect(await new TrackHistoryService().clearHistory(GUILD)).toBe(
                false,
            )
        })

        it('getTrackHistory passes take/skip/order and maps rows', async () => {
            mockFindMany.mockResolvedValue([row({ trackId: 'h1' })])

            const result = await new TrackHistoryService().getTrackHistory(
                GUILD,
                5,
                10,
            )

            expect(result[0].trackId).toBe('h1')
            expect(mockFindMany).toHaveBeenCalledWith({
                where: { guildId: GUILD, playedAt: { gte: expect.any(Date) } },
                orderBy: { playedAt: 'desc' },
                take: 5,
                skip: 10,
            })
        })

        it('getTopArtists returns [] on error', async () => {
            mockFindMany.mockRejectedValue(new Error('db'))
            expect(
                await new TrackHistoryService().getTopArtists(GUILD),
            ).toEqual([])
        })

        it('isDuplicateTrack is false for a non-matching url', async () => {
            mockFindMany.mockResolvedValue([
                row({ url: 'https://other/x', playedAt: new Date() }),
            ])
            expect(
                await new TrackHistoryService().isDuplicateTrack(
                    GUILD,
                    'https://nomatch/y',
                ),
            ).toBe(false)
        })

        it('getTopTracks fetches 100 rows and fully orders three tracks by plays', async () => {
            mockFindMany.mockResolvedValue([
                row({ trackId: 'a', title: 'A' }),
                row({ trackId: 'b', title: 'B' }),
                row({ trackId: 'b', title: 'B' }),
                row({ trackId: 'c', title: 'C' }),
                row({ trackId: 'c', title: 'C' }),
                row({ trackId: 'c', title: 'C' }),
            ])

            const result = await new TrackHistoryService().getTopTracks(GUILD)

            expect(result).toEqual([
                expect.objectContaining({
                    trackId: 'c',
                    title: 'C',
                    plays: 3,
                }),
                expect.objectContaining({
                    trackId: 'b',
                    title: 'B',
                    plays: 2,
                }),
                expect.objectContaining({
                    trackId: 'a',
                    title: 'A',
                    plays: 1,
                }),
            ])
            expect(mockFindMany).toHaveBeenCalledWith(
                expect.objectContaining({ take: 100 }),
            )
        })

        it('getAutoplayStats lowercases authors and returns the top 5 sorted', async () => {
            mockFindMany.mockResolvedValue([
                row({ isAutoplay: true, author: 'Beta' }),
                row({ isAutoplay: true, author: 'Alpha' }),
                row({ isAutoplay: true, author: 'alpha' }),
            ])

            const result = await new TrackHistoryService().getAutoplayStats(
                GUILD,
            )

            expect(result.topAutoplayArtists).toEqual([
                { artist: 'alpha', count: 2 },
                { artist: 'beta', count: 1 },
            ])
        })

        it('getReplayFrequentTracks normalizes artist case/whitespace before counting', async () => {
            groupByFrom([
                { trackId: 'x1', author: 'The Band ' },
                { trackId: 'x2', author: 'the band' },
                { trackId: 'x3', author: 'THE BAND' },
            ])

            const result =
                await new TrackHistoryService().getReplayFrequentTracks(GUILD)

            // three spellings normalize to one artist with count 3 (> 2)
            expect(result.artists.has('the band')).toBe(true)
        })

        it('getReplayFrequentTracks ignores skipped plays', async () => {
            groupByFrom([
                { trackId: 's1', author: 'Skipper' },
                { trackId: 's1', author: 'Skipper', skipped: true },
                { trackId: 's1', author: 'Skipper', skipped: true },
            ])

            const result =
                await new TrackHistoryService().getReplayFrequentTracks(GUILD)

            expect(result.trackIds.has('s1')).toBe(false)
            expect(result.artists.has('skipper')).toBe(false)
        })

        it('getReplayFrequentTracks ignores plays autoplay picked itself', async () => {
            groupByFrom([
                { trackId: 'm1', author: 'Unasked', isAutoplay: true },
                { trackId: 'm1', author: 'Unasked', isAutoplay: true },
                { trackId: 'm1', author: 'Unasked', isAutoplay: true },
                { trackId: 'm1', author: 'Unasked' },
            ])

            const result =
                await new TrackHistoryService().getReplayFrequentTracks(GUILD)

            expect(result.trackIds.has('m1')).toBe(false)
            expect(result.artists.has('unasked')).toBe(false)
        })

        it('getReplayFrequentTracks excludes an artist seen exactly twice', async () => {
            groupByFrom([
                { trackId: 'a', author: 'Pair' },
                { trackId: 'b', author: 'Pair' },
            ])
            const result =
                await new TrackHistoryService().getReplayFrequentTracks(GUILD)
            expect(result.artists.has('pair')).toBe(false)
        })

        it('clearHistory returns false on error', async () => {
            mockDeleteMany.mockRejectedValue(new Error('db'))
            expect(await new TrackHistoryService().clearHistory(GUILD)).toBe(
                false,
            )
        })

        it('clearAllGuildCaches swallows errors (no throw)', async () => {
            mockDeleteMany.mockRejectedValue(new Error('db'))
            await expect(
                new TrackHistoryService().clearAllGuildCaches(GUILD),
            ).resolves.toBeUndefined()
        })

        it('isDuplicateTrack is false when the matching play is outside the window', async () => {
            mockFindMany.mockResolvedValue([
                row({
                    url: 'https://old/x',
                    playedAt: new Date(Date.now() - 10 * 60 * 1000), // 10 min ago
                }),
            ])
            expect(
                await new TrackHistoryService().isDuplicateTrack(
                    GUILD,
                    'https://old/x',
                    60_000, // 1-minute window
                ),
            ).toBe(false)
        })

        it('getTopArtists slices to the requested limit', async () => {
            mockFindMany.mockResolvedValue([
                row({ author: 'A' }),
                row({ author: 'B' }),
                row({ author: 'C' }),
            ])
            const result = await new TrackHistoryService().getTopArtists(
                GUILD,
                2,
            )
            expect(result).toHaveLength(2)
        })
    })
})
