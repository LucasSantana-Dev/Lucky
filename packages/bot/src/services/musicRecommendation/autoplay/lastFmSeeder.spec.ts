import { partial } from '../../../../tests/utils/partial.js'
import { QueryType } from 'discord-player'
import type { Track, GuildQueue } from 'discord-player'
import type { AutoplayContext } from './autoplayContext'

const lastFmLinkServiceMock = { getByDiscordId: jest.fn() }
const consumeLastFmSeedSliceMock = jest.fn()
const consumeBlendedSeedSliceMock = jest.fn()
const isLovedSeedMock = jest.fn()
const getSimilarTracksMock = jest.fn()
const getTagTopTracksMock = jest.fn()
const createArtistTagFetcherMock = jest.fn()
const cleanSearchQueryMock = jest.fn()
const cleanTitleMock = jest.fn()
const calculateRecommendationScoreMock = jest.fn()
const shouldIncludeCandidateMock = jest.fn()
const upsertScoredCandidateMock = jest.fn()
const normalizeTrackKeyMock = jest.fn()
const warnLogMock = jest.fn()
const isSpotifyBlockedMock = jest.fn<boolean, []>()

jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...args: unknown[]) => warnLogMock(...args),
}))

jest.mock('../../../handlers/player/spotifyApiFailureLog', () => ({
    isSpotifyBlocked: () => isSpotifyBlockedMock(),
}))

jest.mock('discord-player', () => ({
    QueryType: {
        SPOTIFY_SEARCH: 'spotify_search',
        YOUTUBE_SEARCH: 'youtube_search',
        SOUNDCLOUD_SEARCH: 'soundcloud_search',
        AUTO: 'auto',
    },
}))

jest.mock('@lucky/shared/services', () => ({
    lastFmLinkService: {
        getByDiscordId: (...args: unknown[]) =>
            lastFmLinkServiceMock.getByDiscordId(...args),
    },
}))

jest.mock('./lastFmSeeds', () => ({
    LASTFM_SEED_COUNT: 15,
    consumeLastFmSeedSlice: (...args: unknown[]) =>
        consumeLastFmSeedSliceMock(...args),
    consumeBlendedSeedSlice: (...args: unknown[]) =>
        consumeBlendedSeedSliceMock(...args),
    isLovedSeed: (...args: unknown[]) => isLovedSeedMock(...args),
}))

jest.mock('../../../lastfm', () => ({
    getSimilarTracks: (...args: unknown[]) => getSimilarTracksMock(...args),
    getTagTopTracks: (...args: unknown[]) => getTagTopTracksMock(...args),
}))

jest.mock('./artistTagCache', () => ({
    createArtistTagFetcher: (...args: unknown[]) =>
        createArtistTagFetcherMock(...args),
}))

jest.mock('../../../utils/music/searchQueryCleaner', () => ({
    cleanSearchQuery: (...args: unknown[]) => cleanSearchQueryMock(...args),
    cleanTitle: (...args: unknown[]) => cleanTitleMock(...args),
    cleanAuthor: jest.requireActual('../../../utils/music/searchQueryCleaner')
        .cleanAuthor,
}))

jest.mock('./candidateScorer', () => ({
    calculateRecommendationScore: (...args: unknown[]) =>
        calculateRecommendationScoreMock(...args),
    getGenreFamilies: jest.requireActual('./candidateScorer').getGenreFamilies,
}))

jest.mock('./candidateCollector', () => ({
    shouldIncludeCandidate: (...args: unknown[]) =>
        shouldIncludeCandidateMock(...args),
    upsertScoredCandidate: (...args: unknown[]) =>
        upsertScoredCandidateMock(...args),
}))

// Most tests here are about scoring and use one fixture track for every
// search, so they let any hit count; the artist match is switched on in the
// tests that cover it, one per loop.
let matchHitsByArtist = false
jest.mock('./lastFmHits', () => {
    const actual = jest.requireActual('./lastFmHits')
    return {
        ...actual,
        isByArtist: (track: unknown, artist: string) =>
            matchHitsByArtist ? actual.isByArtist(track, artist) : true,
    }
})

jest.mock('./scoringUtils', () => ({
    normalizeTrackKey: (...args: unknown[]) => normalizeTrackKeyMock(...args),
}))

import {
    MAX_SPOTIFY_SEARCHES_PER_REPLENISH,
    searchLastFmQuery,
    collectLastFmCandidates,
    recordSpotifySearchResult,
    resetSpotifySearchTracking,
} from './lastFmSeeder'

// Every test starts with a clean rolling window and warn cooldown so a streak
// or a warn from one test cannot bleed into another's assertions.
beforeEach(() => {
    matchHitsByArtist = false
    resetSpotifySearchTracking()
    isSpotifyBlockedMock.mockReturnValue(false)
})

function createTrack(
    title = 'Track',
    author = 'Artist',
    url = 'https://spotify.com/t',
): Track {
    return {
        title,
        author,
        url,
        durationMS: 200_000,
        requestedBy: null,
    } as unknown as Track
}

function createQueue(
    searchResult: { tracks: Track[] } = { tracks: [] },
): GuildQueue {
    return {
        player: {
            search: jest.fn().mockResolvedValue(searchResult),
        },
        metadata: { vcMemberIds: [] },
        guild: { id: 'guild-1' },
    } as unknown as GuildQueue
}

function createUser(id = 'user-1') {
    return partial({ id })
}

function createAutoplayContext(
    overrides: Partial<AutoplayContext> = {},
): AutoplayContext {
    return {
        queue: createQueue(),
        excludedUrls: new Set(),
        excludedKeys: new Set(),
        dislikedWeights: new Map(),
        likedWeights: new Map(),
        preferredArtistKeys: new Set(),
        blockedArtistKeys: new Set(),
        currentTrack: createTrack(),
        recentArtists: new Set(),
        autoplayMode: 'similar',
        artistFrequency: new Map(),
        implicitDislikeKeys: new Set(),
        implicitLikeKeys: new Set(),
        sessionMood: null,
        genreContext: {},
        ...overrides,
    }
}

function trapSessionContext(): AutoplayContext['genreContext'] {
    return {
        currentTrackTags: ['trap'],
        sessionGenreFamilies: new Set(['rap_hiphop']),
        getArtistTags: jest.fn().mockResolvedValue(['trap']),
    } as AutoplayContext['genreContext']
}

describe('searchLastFmQuery', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('returns tracks from first successful search engine', async () => {
        const track = createTrack()
        const queue = createQueue({ tracks: [track] })
        const user = createUser()
        const result = await searchLastFmQuery(queue, 'test query', user)
        expect(result).toHaveLength(1)
        expect(result[0]).toBe(track)
    })

    describe('per-search timeout (LUCKY-8G)', () => {
        beforeEach(() => jest.useFakeTimers())
        afterEach(() => jest.useRealTimers())

        const hangingQueue = (): GuildQueue => {
            const queue = createQueue()
            ;(queue.player.search as jest.Mock).mockImplementation(
                () => new Promise(() => {}),
            )
            return queue
        }

        it('gives up on a search that never answers after 5 s, as no result', async () => {
            let result: Track[] | undefined
            void searchLastFmQuery(hangingQueue(), 'q', createUser()).then(
                (r) => {
                    result = r
                },
            )

            await jest.advanceTimersByTimeAsync(4_999)
            expect(result).toBeUndefined()
            await jest.advanceTimersByTimeAsync(1)

            expect(result).toEqual([])
            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('timed out'),
                }),
            )
        })
    })

    it('searches without a requester on a restored session (#3072)', async () => {
        const track = createTrack()
        const queue = createQueue({ tracks: [track] })
        const result = await searchLastFmQuery(queue, 'test query', null)
        expect(result).toEqual([track])
        const options = (queue.player.search as jest.Mock).mock.calls[0][1]
        expect(options).not.toHaveProperty('requestedBy')
    })

    it('falls through to next engine when first throws', async () => {
        const track = createTrack()
        const queue = createQueue({ tracks: [] })
        const searchMock = queue.player.search as jest.Mock
        searchMock
            .mockRejectedValueOnce(new Error('spotify error'))
            .mockResolvedValueOnce({ tracks: [track] })
        const user = createUser()
        const result = await searchLastFmQuery(queue, 'test query', user)
        expect(result).toHaveLength(1)
        expect(searchMock).toHaveBeenCalledTimes(2)
    })

    it('keeps the Spotify extractor off the non-Spotify arms', async () => {
        // SpotifyExtractor.validate() accepts any text whatever the engine,
        // so an unblocked YouTube arm is just another Spotify search.
        const track = createTrack()
        const queue = createQueue({ tracks: [] })
        const searchMock = queue.player.search as jest.Mock
        searchMock
            .mockResolvedValueOnce({ tracks: [] })
            .mockResolvedValueOnce({ tracks: [track] })

        const result = await searchLastFmQuery(queue, 'q', createUser())

        expect(result).toEqual([track])
        expect(searchMock.mock.calls[0][1]).not.toHaveProperty(
            'blockExtractors',
        )
        expect(searchMock.mock.calls[1][1]).toMatchObject({
            searchEngine: QueryType.YOUTUBE_SEARCH,
            blockExtractors: expect.arrayContaining([
                'com.discord-player.itsmaat.spotifyextractor',
            ]),
        })
    })

    describe('HOSTED_YOUTUBE_ENABLED = false (#2475)', () => {
        const originalEnv = process.env.HOSTED_YOUTUBE_ENABLED

        beforeEach(() => {
            process.env.HOSTED_YOUTUBE_ENABLED = 'false'
        })

        afterEach(() => {
            if (originalEnv === undefined) {
                delete process.env.HOSTED_YOUTUBE_ENABLED
            } else {
                process.env.HOSTED_YOUTUBE_ENABLED = originalEnv
            }
        })

        it('skips the YouTube engine arm and falls through to SoundCloud', async () => {
            const track = createTrack()
            const queue = createQueue({ tracks: [] })
            const searchMock = queue.player.search as jest.Mock
            searchMock
                .mockRejectedValueOnce(new Error('spotify error'))
                .mockResolvedValueOnce({ tracks: [track] })
            const user = createUser()

            const result = await searchLastFmQuery(queue, 'test query', user)

            expect(result).toHaveLength(1)
            // Only 2 arms attempted (Spotify, SoundCloud): YouTube is
            // skipped.
            expect(searchMock).toHaveBeenCalledTimes(2)
            expect(searchMock.mock.calls[1][1]).toMatchObject({
                searchEngine: QueryType.SOUNDCLOUD_SEARCH,
                blockExtractors: expect.arrayContaining([
                    'com.retrouser955.discord-player.discord-player-youtubei',
                ]),
            })
        })
    })

    it('returns empty array when all engines fail', async () => {
        const queue = createQueue({ tracks: [] })
        const searchMock = queue.player.search as jest.Mock
        searchMock.mockRejectedValue(new Error('network error'))
        const user = createUser()
        const result = await searchLastFmQuery(queue, 'test query', user)
        expect(result).toEqual([])
    })

    it('filters out tracks exceeding max duration', async () => {
        const longTrack = createTrack()
        ;(longTrack as unknown as { durationMS: number }).durationMS =
            15 * 60 * 1000
        const goodTrack = createTrack('Short Song')
        const queue = createQueue({ tracks: [longTrack, goodTrack] })
        const user = createUser()
        const result = await searchLastFmQuery(queue, 'query', user)
        expect(result).not.toContain(longTrack)
        expect(result).toContain(goodTrack)
    })

    it('samples the raw spotify count, so over-cap hits are not outage signals', async () => {
        const longTrack = createTrack()
        ;(longTrack as unknown as { durationMS: number }).durationMS =
            15 * 60 * 1000
        const queue = createQueue({ tracks: [longTrack] })
        const user = createUser()
        const t = 1_700_300_000_000

        // 7 empties, then 3 searches whose only hit is filtered out by the
        // duration cap: 7 of 10 empties if sampled raw (no warn), 10 of 10
        // if sampled after the filter (warn).
        for (let i = 0; i < 7; i++) {
            recordSpotifySearchResult(false, t)
        }
        for (let i = 0; i < 3; i++) {
            await searchLastFmQuery(queue, 'query', user)
        }
        expect(warnLogMock).not.toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining(
                    'Spotify search returned nothing',
                ),
            }),
        )
    })

    it('returns empty array when search returns no tracks', async () => {
        const queue = createQueue({ tracks: [] })
        const user = createUser()
        const result = await searchLastFmQuery(queue, 'empty query', user)
        expect(result).toEqual([])
    })

    it('limits results to SEARCH_RESULTS_LIMIT (8)', async () => {
        const tracks = Array.from({ length: 12 }, (_, i) =>
            createTrack(`T${i}`, 'A'),
        )
        const queue = createQueue({ tracks })
        const user = createUser()
        const result = await searchLastFmQuery(queue, 'query', user)
        expect(result.length).toBeLessThanOrEqual(8)
    })
})

describe('Spotify 429 block and per-replenish cap (#2972)', () => {
    const engines = (queue: GuildQueue) =>
        (queue.player.search as jest.Mock).mock.calls.map(
            (c) => (c[1] as { searchEngine: string }).searchEngine,
        )

    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('drops the Spotify engine while Spotify is blocked', async () => {
        isSpotifyBlockedMock.mockReturnValue(true)
        const queue = createQueue({ tracks: [] })

        await searchLastFmQuery(queue, 'q', createUser())

        expect(engines(queue)).not.toContain(QueryType.SPOTIFY_SEARCH)
        expect(engines(queue)).toContain(QueryType.YOUTUBE_SEARCH)
    })

    it('asks YouTube once, then SoundCloud, when no hit is accepted', async () => {
        isSpotifyBlockedMock.mockReturnValue(true)
        const queue = createQueue({ tracks: [createTrack()] })

        await searchLastFmQuery(
            queue,
            'q',
            createUser(),
            undefined,
            () => false,
        )

        expect(engines(queue)).toEqual([
            QueryType.YOUTUBE_SEARCH,
            QueryType.SOUNDCLOUD_SEARCH,
        ])
    })

    it('skips Spotify once the budget is spent, other engines still run', async () => {
        const queue = createQueue({ tracks: [] })
        const budget = { remaining: 1 }

        await searchLastFmQuery(queue, 'a', createUser(), budget)
        await searchLastFmQuery(queue, 'b', createUser(), budget)

        const spotifyCalls = engines(queue).filter(
            (e) => e === QueryType.SPOTIFY_SEARCH,
        )
        expect(spotifyCalls).toHaveLength(1)
        expect(budget.remaining).toBe(0)
        const secondQueryEngines = (queue.player.search as jest.Mock).mock.calls
            .filter((c) => c[0] === 'b')
            .map((c) => (c[1] as { searchEngine: string }).searchEngine)
        expect(secondQueryEngines.length).toBeGreaterThan(0)
        expect(secondQueryEngines).not.toContain(QueryType.SPOTIFY_SEARCH)
    })

    it('does not spend budget while blocked', async () => {
        isSpotifyBlockedMock.mockReturnValue(true)
        const budget = { remaining: 2 }

        await searchLastFmQuery(createQueue(), 'a', createUser(), budget)

        expect(budget.remaining).toBe(2)
    })

    describe('collectLastFmCandidates', () => {
        beforeEach(() => {
            cleanSearchQueryMock.mockImplementation(
                (t: unknown, a: unknown) => `${t} ${a}`,
            )
            cleanTitleMock.mockImplementation((s: unknown) => s)
            getSimilarTracksMock.mockResolvedValue([])
            getTagTopTracksMock.mockResolvedValue([])
            createArtistTagFetcherMock.mockReturnValue(
                jest.fn().mockResolvedValue([]),
            )
            consumeLastFmSeedSliceMock.mockResolvedValue(
                Array.from({ length: 8 }, (_, i) => ({
                    title: `T${i}`,
                    artist: `A${i}`,
                })),
            )
        })

        it('does not let a hung search hold the Last.fm library collector', async () => {
            jest.useFakeTimers()
            consumeLastFmSeedSliceMock.mockResolvedValue(
                Array.from({ length: 4 }, (_, i) => ({
                    title: `T${i}`,
                    artist: `A${i}`,
                })),
            )
            getTagTopTracksMock.mockResolvedValue([])
            const queue = createQueue({ tracks: [createTrack()] })
            ;(queue.player.search as jest.Mock).mockImplementationOnce(
                () => new Promise(() => {}),
            )
            let done = false
            void collectLastFmCandidates(
                createAutoplayContext({ queue }),
                createUser(),
                new Map(),
            ).then(() => {
                done = true
            })

            await jest.advanceTimersByTimeAsync(5_000)

            expect(done).toBe(true)
            expect(
                (queue.player.search as jest.Mock).mock.calls.length,
            ).toBeGreaterThan(1)
            jest.useRealTimers()
        })

        it('caps Spotify text searches for the whole replenish', async () => {
            const queue = createQueue({ tracks: [] })
            const ctx = createAutoplayContext({ queue })

            await collectLastFmCandidates(ctx, createUser(), new Map())

            const spotifyCalls = engines(queue).filter(
                (e) => e === QueryType.SPOTIFY_SEARCH,
            )
            expect(spotifyCalls).toHaveLength(
                MAX_SPOTIFY_SEARCHES_PER_REPLENISH,
            )
            expect(MAX_SPOTIFY_SEARCHES_PER_REPLENISH).toBe(3)
        })

        it('shares the budget already spent on the context', async () => {
            const queue = createQueue({ tracks: [] })
            const ctx = createAutoplayContext({
                queue,
                spotifySearchBudget: { remaining: 0 },
            })

            await collectLastFmCandidates(ctx, createUser(), new Map())

            expect(engines(queue)).not.toContain(QueryType.SPOTIFY_SEARCH)
        })

        it('keeps only the hit by the Last.fm artist, not re-uploads and edits', async () => {
            matchHitsByArtist = true
            consumeLastFmSeedSliceMock.mockResolvedValue([
                { title: 'eu posso ser deus', artist: 'Link do Zap' },
            ])
            calculateRecommendationScoreMock.mockReturnValue({
                score: 0.5,
                signals: [],
            })
            shouldIncludeCandidateMock.mockReturnValue(true)
            const chipmunk = createTrack(
                'Alvin e os Esquilos cantam Link do Zap - eu posso ser deus',
                'MrAlvineosesquilos',
                'https://youtube.com/a',
            )
            const spedUp = createTrack(
                'eu posso ser deus (speed up)',
                'hospedeiro',
                'https://youtube.com/b',
            )
            const real = createTrack(
                'eu posso ser deus',
                'Link do Zap - Topic',
                'https://youtube.com/c',
            )
            const other = createTrack(
                'o samba morreu',
                'Link do Zap',
                'https://youtube.com/d',
            )
            const queue = createQueue({
                tracks: [chipmunk, spedUp, real, other],
            })
            const ctx = createAutoplayContext({ queue })

            await collectLastFmCandidates(ctx, createUser(), new Map())

            const upserted = upsertScoredCandidateMock.mock.calls.map(
                (call) => (call[1] as Track).url,
            )
            expect(upserted).toEqual(['https://youtube.com/c'])
        })

        function queueAnswering(
            answer: (query: string, engine: string) => Track[],
        ): GuildQueue {
            return {
                player: {
                    search: jest.fn(
                        async (
                            query: string,
                            opts: { searchEngine: string },
                        ) => ({
                            tracks: answer(query, opts.searchEngine),
                        }),
                    ),
                },
                metadata: { vcMemberIds: [] },
                guild: { id: 'guild-1' },
            } as unknown as GuildQueue
        }

        function upsertedUrls(): string[] {
            return upsertScoredCandidateMock.mock.calls.map(
                (call) => (call[1] as Track).url,
            )
        }

        describe('artist match on every loop', () => {
            beforeEach(() => {
                matchHitsByArtist = true
                calculateRecommendationScoreMock.mockReturnValue({
                    score: 0.5,
                    signals: [],
                })
                shouldIncludeCandidateMock.mockReturnValue(true)
                consumeLastFmSeedSliceMock.mockResolvedValue([
                    { title: 'T1', artist: 'A1' },
                ])
            })

            it('similar loop keeps the hit by the similar artist', async () => {
                getSimilarTracksMock.mockResolvedValue([
                    { title: 'S1', artist: 'B1', match: 1 },
                ])
                const queue = queueAnswering((q) =>
                    q === 'S1 B1'
                        ? [
                              createTrack('S1 (slowed)', 'edits', 'u:fake'),
                              createTrack('S1', 'B1', 'u:real'),
                          ]
                        : [],
                )

                await collectLastFmCandidates(
                    createAutoplayContext({ queue }),
                    createUser(),
                    new Map(),
                )

                expect(upsertedUrls()).toEqual(['u:real'])
            })

            it('genre fallback keeps the hit by the tag track artist', async () => {
                getTagTopTracksMock.mockResolvedValue([
                    { title: 'G1', artist: 'C1' },
                ])
                const queue = queueAnswering((q) =>
                    q === 'G1 C1'
                        ? [
                              createTrack('G1 cover', 'fan', 'u:fake'),
                              createTrack('G1', 'C1', 'u:real'),
                          ]
                        : [],
                )

                await collectLastFmCandidates(
                    createAutoplayContext({
                        queue,
                        genreContext: {
                            getArtistTags: jest
                                .fn()
                                .mockResolvedValue(['rock']),
                        } as AutoplayContext['genreContext'],
                    }),
                    createUser(),
                    new Map(),
                )

                expect(upsertedUrls()).toEqual(['u:real'])
            })

            it('tries the next engine when the first one has no hit by the artist', async () => {
                const queue = queueAnswering((q, engine) => {
                    if (q !== 'T1 A1') return []
                    return engine === QueryType.SPOTIFY_SEARCH
                        ? [createTrack('T1', 'someone else', 'u:fake')]
                        : [createTrack('T1', 'A1', 'u:real')]
                })

                await collectLastFmCandidates(
                    createAutoplayContext({ queue }),
                    createUser(),
                    new Map(),
                )

                expect(upsertedUrls()).toEqual(['u:real'])
            })

            it('moves past a vetoed hit and stops at the first that survives', async () => {
                calculateRecommendationScoreMock
                    .mockReturnValueOnce({
                        score: 0,
                        signals: [],
                        veto: 'blocked',
                    })
                    .mockReturnValue({ score: 0.5, signals: [] })
                const queue = queueAnswering((q) =>
                    q === 'T1 A1'
                        ? [
                              createTrack('T1', 'A1', 'u:1'),
                              createTrack('T1 (Official)', 'A1', 'u:2'),
                              createTrack('T1 (Audio)', 'A1', 'u:3'),
                          ]
                        : [],
                )

                await collectLastFmCandidates(
                    createAutoplayContext({ queue }),
                    createUser(),
                    new Map(),
                )

                expect(upsertedUrls()).toEqual(['u:1', 'u:2'])
            })
        })

        it('makes no Spotify search while blocked', async () => {
            isSpotifyBlockedMock.mockReturnValue(true)
            const queue = createQueue({ tracks: [] })
            const ctx = createAutoplayContext({ queue })

            await collectLastFmCandidates(ctx, createUser(), new Map())

            expect(engines(queue)).not.toContain(QueryType.SPOTIFY_SEARCH)
        })
    })
})

describe('recordSpotifySearchResult', () => {
    // Each test anchors to its own far-apart timestamp so a warn recorded by
    // one test can never fall inside another test's 5-minute cooldown window.
    beforeEach(() => {
        warnLogMock.mockClear()
    })

    it('warns once after 10 empty results', () => {
        const t = 1_700_000_000_000
        for (let i = 0; i < 9; i++) {
            recordSpotifySearchResult(false, t)
        }
        expect(warnLogMock).not.toHaveBeenCalled()

        recordSpotifySearchResult(false, t)

        expect(warnLogMock).toHaveBeenCalledTimes(1)
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining(
                    'Spotify search returned nothing for 10 of the last 10 queries',
                ),
            }),
        )
    })

    it('keeps successes in the window so the empty rate is a real rate', () => {
        const t = 1_700_100_000_000
        // 7 empties and 3 hits: 70%, under the 80% threshold.
        for (let i = 0; i < 7; i++) {
            recordSpotifySearchResult(false, t)
        }
        for (let i = 0; i < 3; i++) {
            recordSpotifySearchResult(true, t)
        }
        expect(warnLogMock).not.toHaveBeenCalled()

        // Four more empties: 11 of 14 is still under 80%.
        for (let i = 0; i < 4; i++) {
            recordSpotifySearchResult(false, t)
        }
        expect(warnLogMock).not.toHaveBeenCalled()

        // 12 of 15 reaches 80%.
        recordSpotifySearchResult(false, t)
        expect(warnLogMock).toHaveBeenCalledTimes(1)
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining(
                    'Spotify search returned nothing for 12 of the last 15 queries',
                ),
            }),
        )
    })

    it('drops old samples once the window is full', () => {
        const t = 1_700_150_000_000
        for (let i = 0; i < 10; i++) {
            recordSpotifySearchResult(false, t)
        }
        expect(warnLogMock).toHaveBeenCalledTimes(1)
        warnLogMock.mockClear()

        // 20 hits push every empty out of the 20-sample window; the next
        // empty (well past the cooldown) is 1 of 20 and must not warn.
        for (let i = 0; i < 20; i++) {
            recordSpotifySearchResult(true, t)
        }
        recordSpotifySearchResult(false, t + 60 * 60 * 1000)
        expect(warnLogMock).not.toHaveBeenCalled()
    })

    it('suppresses a second warn within the cooldown window', () => {
        const t = 1_700_200_000_000
        for (let i = 0; i < 10; i++) {
            recordSpotifySearchResult(false, t)
        }
        expect(warnLogMock).toHaveBeenCalledTimes(1)

        // Still empty, still within the 5-minute cooldown.
        recordSpotifySearchResult(false, t + 60_000)
        expect(warnLogMock).toHaveBeenCalledTimes(1)

        // Past the cooldown: allowed to warn again.
        recordSpotifySearchResult(false, t + 6 * 60 * 1000)
        expect(warnLogMock).toHaveBeenCalledTimes(2)
    })
})

describe('collectLastFmCandidates', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        cleanSearchQueryMock.mockImplementation(
            (t: unknown, a: unknown) => `${t} ${a}`,
        )
        cleanTitleMock.mockImplementation((s: unknown) => s)
        normalizeTrackKeyMock.mockReturnValue('normalized-key')
        shouldIncludeCandidateMock.mockReturnValue(true)
        calculateRecommendationScoreMock.mockReturnValue({
            score: 0.5,
            signals: [],
        })
        isLovedSeedMock.mockReturnValue(false)
        getSimilarTracksMock.mockResolvedValue([])
        getTagTopTracksMock.mockResolvedValue([])
        createArtistTagFetcherMock.mockReturnValue(
            jest.fn().mockResolvedValue([]),
        )
    })

    it('returns without processing when seedSlice is empty', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([])
        const queue = createQueue()
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({ queue })
        await collectLastFmCandidates(ctx, user, candidates)

        expect(candidates.size).toBe(0)
        expect(calculateRecommendationScoreMock).not.toHaveBeenCalled()
    })

    it('processes candidates when seedSlice has items', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        const track = createTrack('T1', 'A1')
        const queue = createQueue({ tracks: [track] })
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({ queue })
        await collectLastFmCandidates(ctx, user, candidates)

        expect(calculateRecommendationScoreMock).toHaveBeenCalled()
    })

    it('scores profile-seeded loved and similar tracks with the strict genre guard', async () => {
        // Seeds come from the user's Last.fm profile, not the session seed, so
        // they must not get the relaxed seed-neighborhood guard (a Mozart
        // scrobble leaking into a pagode session).
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        getSimilarTracksMock.mockResolvedValue([
            { title: 'S1', artist: 'B1', match: 0.9 },
        ])
        const track = createTrack('T1', 'A1')
        const queue = createQueue({ tracks: [track] })
        const ctx = createAutoplayContext({ queue })

        await collectLastFmCandidates(ctx, createUser(), new Map())

        expect(calculateRecommendationScoreMock).toHaveBeenCalledTimes(2)
        for (const [scoringCtx] of calculateRecommendationScoreMock.mock
            .calls) {
            expect(scoringCtx).toEqual(
                expect.objectContaining({ seedDerived: false }),
            )
        }
    })

    it('skips disliked tracks (weight > 0.5)', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        const track = createTrack()
        const queue = createQueue({ tracks: [track] })
        const user = createUser()
        const dislikedWeights = new Map([['normalized-key', 0.9]])
        const candidates = new Map()

        const ctx = createAutoplayContext({
            queue,
            dislikedWeights,
        })
        await collectLastFmCandidates(ctx, user, candidates)

        expect(upsertScoredCandidateMock).not.toHaveBeenCalled()
    })

    it('applies loved seed extra boost when seed is loved', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        isLovedSeedMock.mockReturnValue(true)
        const track = createTrack()
        const queue = createQueue({ tracks: [track] })
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({
            queue,
            genreContext: trapSessionContext(),
        })
        await collectLastFmCandidates(ctx, user, candidates)

        const call = upsertScoredCandidateMock.mock.calls[0]
        const scoreArg = (call?.[2] as { score: number })?.score
        // Base: rec.score (0.5) + LASTFM_SCORE_BOOST (0.20) + LOVED_SEED_EXTRA_BOOST (0.10) = 0.80
        expect(scoreArg).toBeCloseTo(0.8, 5)
        expect((call?.[2] as { source: string }).source).toBe('lastfm-loved')
    })

    describe('profile boost is tied to the session genre (#2956)', () => {
        async function firstSeedScore(
            seedTags: string[],
            genreContext: AutoplayContext['genreContext'],
            loved = false,
        ) {
            consumeLastFmSeedSliceMock.mockResolvedValue([
                { title: 'T1', artist: 'A1' },
            ])
            isLovedSeedMock.mockReturnValue(loved)
            const ctx = createAutoplayContext({
                queue: createQueue({ tracks: [createTrack()] }),
                genreContext: {
                    ...genreContext,
                    getArtistTags: jest.fn().mockResolvedValue(seedTags),
                } as AutoplayContext['genreContext'],
            })
            await collectLastFmCandidates(ctx, createUser(), new Map())
            return upsertScoredCandidateMock.mock.calls[0]?.[2] as {
                score: number
                source: string
            }
        }

        it('boosts a profile hit that shares a family with the session', async () => {
            const entry = await firstSeedScore(['trap'], trapSessionContext())
            expect(entry.score).toBeCloseTo(0.7, 5)
        })

        it('recognises the scorer families, gospel_christian included', async () => {
            const entry = await firstSeedScore(['gospel'], {
                currentTrackTags: ['worship'],
            })
            expect(entry.score).toBeCloseTo(0.7, 5)
        })

        it('boosts when only the current track families overlap', async () => {
            const entry = await firstSeedScore(['trap'], {
                currentTrackTags: ['hip hop'],
            })
            expect(entry.score).toBeCloseTo(0.7, 5)
        })

        it('skips the boost when the families do not overlap, keeping the track', async () => {
            const entry = await firstSeedScore(
                ['mpb', 'brazilian'],
                trapSessionContext(),
                true,
            )
            expect(entry.score).toBeCloseTo(0.5, 5)
        })

        it('skips the boost when the hit has no known family (fail closed)', async () => {
            const entry = await firstSeedScore([], trapSessionContext())
            expect(entry.score).toBeCloseTo(0.5, 5)
        })

        it('skips the boost when the session families are unknown (fail closed)', async () => {
            const entry = await firstSeedScore(['trap'], {})
            expect(entry.score).toBeCloseTo(0.5, 5)
        })

        it('labels top and recent seeds lastfm-profile, true loved ones lastfm-loved', async () => {
            const profile = await firstSeedScore(['trap'], trapSessionContext())
            expect(profile.source).toBe('lastfm-profile')
            jest.clearAllMocks()
            shouldIncludeCandidateMock.mockReturnValue(true)
            calculateRecommendationScoreMock.mockReturnValue({
                score: 0.5,
                signals: [],
            })
            getSimilarTracksMock.mockResolvedValue([])
            const loved = await firstSeedScore(
                ['trap'],
                trapSessionContext(),
                true,
            )
            expect(loved.source).toBe('lastfm-loved')
        })
    })

    it('skips excluded tracks (shouldIncludeCandidate returns false)', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        shouldIncludeCandidateMock.mockReturnValue(false)
        const queue = createQueue({ tracks: [createTrack()] })
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({ queue })
        await collectLastFmCandidates(ctx, user, candidates)

        expect(upsertScoredCandidateMock).not.toHaveBeenCalled()
    })

    it('processes similar tracks from getSimilarTracks', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Similar', artist: 'SimilarArtist', match: 0.8 },
        ])
        const track = createTrack()
        const queue = createQueue({ tracks: [track] })
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({
            queue,
            genreContext: trapSessionContext(),
        })
        await collectLastFmCandidates(ctx, user, candidates)

        // seed track + similar track both call upsertScoredCandidate
        expect(upsertScoredCandidateMock).toHaveBeenCalledTimes(2)
        const similarCall = upsertScoredCandidateMock.mock.calls[1]
        const source = (similarCall?.[2] as { source: string })?.source
        expect(source).toBe('lastfm-similar')
        // Verify corrected match weighting: (rec.score + LASTFM_SCORE_BOOST) * (0.5 + 0.5*match)
        // = (0.5 + 0.2) * (0.5 + 0.5*0.8) = 0.7 * 0.9 = 0.63
        const scoreArg = (similarCall?.[2] as { score: number })?.score
        expect(scoreArg).toBeCloseTo(0.63, 5)
    })

    it('skips the lastfm-similar boost when the hit has no family overlap (#2956)', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Similar', artist: 'SimilarArtist', match: 0.8 },
        ])
        const ctx = createAutoplayContext({
            queue: createQueue({ tracks: [createTrack()] }),
            genreContext: {
                ...trapSessionContext(),
                getArtistTags: jest.fn().mockResolvedValue(['mpb']),
            },
        })
        await collectLastFmCandidates(ctx, createUser(), new Map())

        const similarCall = upsertScoredCandidateMock.mock.calls[1]
        const scoreArg = (similarCall?.[2] as { score: number })?.score
        // No boost: 0.5 * (0.5 + 0.5 * 0.8) = 0.45
        expect(scoreArg).toBeCloseTo(0.45, 5)
    })

    it('skips excluded tracks in similar-tracks loop (line 155 continue)', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Similar', artist: 'SimilarArtist', match: 0.8 },
        ])
        // seed: include, similar: exclude
        shouldIncludeCandidateMock
            .mockReturnValueOnce(true)
            .mockReturnValueOnce(false)
        const track = createTrack()
        const queue = createQueue({ tracks: [track] })
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({ queue })
        await collectLastFmCandidates(ctx, user, candidates)

        expect(upsertScoredCandidateMock).toHaveBeenCalledTimes(1)
    })

    it('skips disliked tracks in similar-tracks loop (line 162 continue)', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Similar', artist: 'SimilarArtist', match: 0.8 },
        ])
        normalizeTrackKeyMock
            .mockReturnValueOnce('seed-key')
            .mockReturnValueOnce('similar-key')
        const dislikedWeights = new Map([['similar-key', 0.9]])
        const track = createTrack()
        const queue = createQueue({ tracks: [track] })
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({
            queue,
            dislikedWeights,
        })
        await collectLastFmCandidates(ctx, user, candidates)

        expect(upsertScoredCandidateMock).toHaveBeenCalledTimes(1)
    })

    it('uses sparse-artist fallback when candidates < 3 and dominant tag exists', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        getSimilarTracksMock.mockResolvedValue([])
        createArtistTagFetcherMock.mockReturnValue(
            jest.fn().mockResolvedValue(['rock']),
        )
        getTagTopTracksMock.mockResolvedValue([
            { title: 'TagTrack', artist: 'TagArtist' },
        ])
        const track = createTrack()
        const queue = createQueue({ tracks: [track] })
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({ queue })
        await collectLastFmCandidates(ctx, user, candidates)

        expect(getTagTopTracksMock).toHaveBeenCalledWith('rock', 20)
        const calls = upsertScoredCandidateMock.mock.calls
        const genreCall = calls.find(
            (c) =>
                (c[2] as { source: string })?.source ===
                'lastfm-genre-fallback',
        )
        expect(genreCall).toBeDefined()
    })

    it('skips disliked tracks in sparse-artist fallback', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        getSimilarTracksMock.mockResolvedValue([])
        createArtistTagFetcherMock.mockReturnValue(
            jest.fn().mockResolvedValue(['jazz']),
        )
        getTagTopTracksMock.mockResolvedValue([
            { title: 'TagTrack', artist: 'TagArtist' },
        ])
        // seed key: 'seed-key', genre-fallback key: 'genre-key' (disliked)
        normalizeTrackKeyMock
            .mockReturnValueOnce('seed-key')
            .mockReturnValueOnce('genre-key')
        const dislikedWeights = new Map([['genre-key', 0.9]])
        const queue = createQueue({ tracks: [createTrack()] })
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({
            queue,
            dislikedWeights,
        })
        await collectLastFmCandidates(ctx, user, candidates)

        const calls = upsertScoredCandidateMock.mock.calls
        const genreCall = calls.find(
            (c) =>
                (c[2] as { source: string })?.source ===
                'lastfm-genre-fallback',
        )
        expect(genreCall).toBeUndefined()
    })

    it('processes candidates when only one VC member is linked', async () => {
        lastFmLinkServiceMock.getByDiscordId
            .mockResolvedValueOnce({ lastFmUsername: 'user1' })
            .mockResolvedValueOnce(null)
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        const queue = {
            player: {
                search: jest
                    .fn()
                    .mockResolvedValue({ tracks: [createTrack()] }),
            },
            metadata: { vcMemberIds: ['user-1', 'user-2'] },
            guild: { id: 'guild-1' },
        } as unknown as GuildQueue
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({ queue })
        await collectLastFmCandidates(ctx, user, candidates)

        expect(calculateRecommendationScoreMock).toHaveBeenCalled()
    })

    it('catches getTagTopTracks rejection and uses empty array (line 202 catch)', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        getSimilarTracksMock.mockResolvedValue([])
        createArtistTagFetcherMock.mockReturnValue(
            jest.fn().mockResolvedValue(['rock']),
        )
        getTagTopTracksMock.mockRejectedValue(new Error('last.fm down'))
        const queue = createQueue({ tracks: [createTrack()] })
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({ queue })
        await expect(
            collectLastFmCandidates(ctx, user, candidates),
        ).resolves.toBeUndefined()
        expect(getTagTopTracksMock).toHaveBeenCalledWith('rock', 20)
    })

    it('skips excluded tracks in sparse-artist fallback (line 215 continue)', async () => {
        consumeLastFmSeedSliceMock.mockResolvedValue([
            { title: 'T1', artist: 'A1' },
        ])
        getSimilarTracksMock.mockResolvedValue([])
        createArtistTagFetcherMock.mockReturnValue(
            jest.fn().mockResolvedValue(['pop']),
        )
        getTagTopTracksMock.mockResolvedValue([
            { title: 'TagTrack', artist: 'TagArtist' },
        ])
        // seed: included, genre-fallback: excluded
        shouldIncludeCandidateMock
            .mockReturnValueOnce(true)
            .mockReturnValueOnce(false)
        const queue = createQueue({ tracks: [createTrack()] })
        const user = createUser()
        const candidates = new Map()

        const ctx = createAutoplayContext({ queue })
        await collectLastFmCandidates(ctx, user, candidates)

        const genreCall = upsertScoredCandidateMock.mock.calls.find(
            (c) =>
                (c[2] as { source: string })?.source ===
                'lastfm-genre-fallback',
        )
        expect(genreCall).toBeUndefined()
    })
})
