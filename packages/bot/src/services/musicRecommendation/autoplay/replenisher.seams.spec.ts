import { partial } from '../../../../tests/utils/partial.js'
import type { Track, GuildQueue } from 'discord-player'
import { User } from 'discord.js'

jest.mock('lru-cache', () => ({
    LRUCache: jest.fn(function () {
        this.get = jest.fn().mockReturnValue(null)
        this.set = jest.fn()
        this.delete = jest.fn()
        this.clear = jest.fn()
    }),
}))

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    warnLog: jest.fn(),
}))

jest.mock('@lucky/shared/services', () => ({
    isSpotifyIntegrationEnabled: async () => true,
    trackHistoryService: {
        getTrackHistory: jest.fn(),
        getReplayFrequentTracks: jest.fn(),
    },
    guildSettingsService: {
        getGuildSettings: jest.fn(),
    },
    spotifyLinkService: {
        getValidAccessToken: jest.fn(),
    },
    premiumService: {
        isPremium: jest.fn(),
    },
}))

jest.mock('../../../services/musicRecommendation/feedbackService', () => ({
    recommendationFeedbackService: {
        getLikedTrackWeights: jest.fn(),
        getDislikedTrackWeights: jest.fn(),
        getImplicitDislikeKeys: jest.fn(),
        getImplicitLikeKeys: jest.fn(),
        getPreferredArtistKeys: jest.fn(),
        getBlockedArtistKeys: jest.fn(),
        getPreferredArtistNames: jest.fn().mockResolvedValue([]),
        getGuildImplicitDislikeKeys: jest.fn(),
        getGuildImplicitArtistDislikeWeights: jest.fn(),
    },
}))

jest.mock(
    '../../../services/musicRecommendation/recommendationTelemetry',
    () => ({
        recordRecommendationOutcome: jest.fn().mockResolvedValue(undefined),
    }),
)

jest.mock('./sessionMood', () => ({
    detectSessionMood: jest.fn(),
}))

jest.mock('./candidateCollector', () => ({
    collectRecommendationCandidates: jest.fn(),
}))

jest.mock('./diversitySelector', () => ({
    buildExcludedUrls: jest.fn(),
    buildExcludedKeys: jest.fn(),
    selectDiverseCandidates: jest.fn(),
    addSelectedTracks: jest.fn(),
    purgeDuplicatesOfCurrentTrack: jest.fn(),
}))

jest.mock('../candidateFallback', () => ({
    collectBroadFallbackCandidates: jest.fn(),
    collectGenreCandidates: jest.fn(),
    interleaveByArtist: jest.fn(),
}))

jest.mock('./vcWeights', () => ({
    buildVcContributionWeights: jest.fn(),
}))

jest.mock('./artistTagCache', () => ({
    createArtistTagFetcher: jest.fn(),
    hasGenreTag: jest.fn(),
}))

jest.mock('./lastFmSeeder', () => ({
    collectLastFmCandidates: jest.fn(),
    spotifySearchBudgetFor: (ctx: { spotifySearchBudget?: unknown }) =>
        (ctx.spotifySearchBudget ??= { remaining: 5 }),
}))

jest.mock('./seedSimilarityCollector', () => {
    const collectSeedSimilarCandidates = jest.fn()
    return {
        collectSeedSimilarCandidates,
        // The refill runs the network half early and adds the hits later;
        // routed through the collect mock so assertions keep its arguments.
        prepareSeedSimilarCandidates:
            async (ctx: unknown, by: unknown) =>
            (candidates: unknown, audit: unknown) =>
                collectSeedSimilarCandidates(ctx, by, candidates, audit),
    }
})

jest.mock('./relatedArtistCollector', () => {
    const collectRelatedArtistCandidates = jest.fn()
    return {
        collectRelatedArtistCandidates,
        prepareRelatedArtistCandidates:
            async (ctx: unknown, by: unknown) =>
            (candidates: unknown, audit: unknown) =>
                collectRelatedArtistCandidates(ctx, by, candidates, audit),
    }
})

jest.mock('./tasteArtistCollector', () => ({
    collectTasteArtistCandidates: jest.fn().mockResolvedValue(0),
    TASTE_ARTISTS_PER_PASS: 2,
}))

jest.mock('../../../spotify/spotifyApi', () => ({
    getArtistPopularity: jest.fn(),
    getArtistGenres: jest.fn(),
}))

jest.mock('./candidateScorer', () => ({
    getGenreFamilies: jest.fn(),
}))

jest.mock('./recommendationBasis', () => ({
    serializeBasis: jest.fn(),
}))

jest.mock('./candidateContracts', () => ({
    getRejectionCounts: jest.fn(),
}))

import {
    evaluateGatingChecks,
    extractSeedAndSessionMood,
    fetchFeedbackAndHistoryData,
    buildExclusionAndDerivedSignals,
    buildAutoplayOnlyArtistPicks,
    buildGenreTagContext,
    collectAllCandidates,
    selectAndRerankCandidates,
    enqueueAndFinalize,
} from './replenisher'

function createTrack(overrides: Partial<Track> = {}): Track {
    return {
        title: 'Test Song',
        author: 'Test Artist',
        durationMS: 3 * 60 * 1000,
        url: 'https://open.spotify.com/track/testid',
        id: 'testid',
        source: 'spotify',
        requestedBy: null,
        ...overrides,
    } as Track
}

function createTracksMap(
    entries: [string, Track][] = [],
): Map<string, Track> & { toArray: () => Track[] } {
    const map = new Map<string, Track>(entries) as Map<string, Track> & {
        toArray: () => Track[]
    }
    map.toArray = () => [...map.values()]
    return map
}

function createGuildQueue(overrides: Partial<GuildQueue> = {}): GuildQueue {
    return {
        guild: { id: 'guildid' },
        tracks: createTracksMap(),
        currentTrack: createTrack(),
        metadata: {},
        history: { tracks: { toArray: () => [] } },
        ...overrides,
    } as GuildQueue
}

function createUser(overrides: Partial<User> = {}): User {
    return {
        id: 'userid',
        bot: false,
        system: false,
        username: 'testuser',
        ...overrides,
    } as User
}

describe('buildAutoplayOnlyArtistPicks', () => {
    const auto = (author: string) =>
        createTrack({ author, metadata: { isAutoplay: true } })

    it('counts the artists only autoplay picked, current track included', () => {
        const picks = buildAutoplayOnlyArtistPicks(auto('Unasked'), [
            auto('Unasked'),
            createTrack({ author: 'Asked' }),
            auto('Unasked'),
        ])
        expect([...picks]).toEqual([['unasked', 3]])
    })

    it('leaves out an artist someone asked for in the session', () => {
        const picks = buildAutoplayOnlyArtistPicks(auto('Shared'), [
            auto('Shared'),
            createTrack({ author: 'Shared' }),
        ])
        expect(picks.size).toBe(0)
    })
})

describe('replenisher seam functions', () => {
    beforeEach(() => {
        jest.clearAllMocks()

        const {
            recommendationFeedbackService,
        } = require('../../../services/musicRecommendation/feedbackService')
        recommendationFeedbackService.getLikedTrackWeights.mockResolvedValue(
            new Map(),
        )
        recommendationFeedbackService.getDislikedTrackWeights.mockResolvedValue(
            new Map(),
        )
        recommendationFeedbackService.getImplicitDislikeKeys.mockResolvedValue(
            new Set(),
        )
        recommendationFeedbackService.getImplicitLikeKeys.mockResolvedValue(
            new Set(),
        )
        recommendationFeedbackService.getPreferredArtistKeys.mockResolvedValue(
            new Set(),
        )
        recommendationFeedbackService.getBlockedArtistKeys.mockResolvedValue(
            new Set(),
        )
        recommendationFeedbackService.getGuildImplicitDislikeKeys.mockReturnValue(
            new Set(),
        )
        recommendationFeedbackService.getGuildImplicitArtistDislikeWeights.mockReturnValue(
            new Map(),
        )

        const {
            trackHistoryService,
            guildSettingsService,
            spotifyLinkService,
            premiumService,
        } = require('@lucky/shared/services')
        trackHistoryService.getTrackHistory.mockResolvedValue([])
        trackHistoryService.getReplayFrequentTracks.mockResolvedValue({
            trackIds: new Set(),
            artists: new Set(),
        })
        guildSettingsService.getGuildSettings.mockResolvedValue(null)
        spotifyLinkService.getValidAccessToken.mockResolvedValue(null)
        premiumService.isPremium.mockResolvedValue(false)

        const { detectSessionMood } = require('./sessionMood')
        detectSessionMood.mockReturnValue({
            deepDiveArtist: null,
            preferLong: false,
            preferShort: false,
            restless: false,
            dominantLocale: null,
        })

        const {
            buildExcludedUrls,
            buildExcludedKeys,
            selectDiverseCandidates,
            addSelectedTracks,
            purgeDuplicatesOfCurrentTrack,
        } = require('./diversitySelector')
        buildExcludedUrls.mockReturnValue(new Set())
        buildExcludedKeys.mockReturnValue(new Set())
        selectDiverseCandidates.mockReturnValue([])
        addSelectedTracks.mockResolvedValue(undefined)
        purgeDuplicatesOfCurrentTrack.mockReturnValue([])

        const {
            collectBroadFallbackCandidates,
            collectGenreCandidates,
            interleaveByArtist,
        } = require('../candidateFallback')
        collectBroadFallbackCandidates.mockResolvedValue(undefined)
        collectGenreCandidates.mockResolvedValue(undefined)
        interleaveByArtist.mockImplementation((tracks: any[]) => tracks)

        const { buildVcContributionWeights } = require('./vcWeights')
        buildVcContributionWeights.mockReturnValue(new Map())

        const {
            createArtistTagFetcher,
            hasGenreTag,
        } = require('./artistTagCache')
        createArtistTagFetcher.mockReturnValue(jest.fn().mockResolvedValue([]))
        hasGenreTag.mockReturnValue(false)

        const { getArtistPopularity } = require('../../../spotify/spotifyApi')
        getArtistPopularity.mockResolvedValue(50)

        const { getGenreFamilies } = require('./candidateScorer')
        getGenreFamilies.mockReturnValue(new Set())

        const { getRejectionCounts } = require('./candidateContracts')
        getRejectionCounts.mockReturnValue({})
    })

    describe('evaluateGatingChecks', () => {
        it('returns null when currentTrack is absent', async () => {
            const queue = createGuildQueue({ currentTrack: undefined })
            const result = await evaluateGatingChecks(queue)
            expect(result).toBeNull()
        })

        it('uses finishedTrack when currentTrack is null', async () => {
            const queue = createGuildQueue({ currentTrack: null })
            const finished = createTrack({ title: 'Finished Song' })
            const result = await evaluateGatingChecks(queue, finished)
            expect(result?.currentTrack.title).toBe('Finished Song')
        })

        it('returns null when missingTracks <= 0', async () => {
            const track = createTrack()
            const autoplayTrack = createTrack({ id: 'autoplayid' })
            ;(autoplayTrack as { metadata: unknown }).metadata = {
                isAutoplay: true,
            }
            const queue = createGuildQueue({
                currentTrack: track,
                tracks: partial(
                    createTracksMap([
                        ['auto1', autoplayTrack],
                        ['auto2', autoplayTrack],
                    ]),
                ),
            })
            const { premiumService } = require('@lucky/shared/services')
            premiumService.isPremium.mockResolvedValue(false)

            const result = await evaluateGatingChecks(queue)
            expect(result).toBeNull()
        })

        it('returns {currentTrack, missingTracks} when gating passes', async () => {
            const queue = createGuildQueue()
            const { premiumService } = require('@lucky/shared/services')
            premiumService.isPremium.mockResolvedValue(false)

            const result = await evaluateGatingChecks(queue)
            expect(result).toEqual({
                currentTrack: queue.currentTrack,
                missingTracks: 2,
            })
        })
    })

    describe('extractSeedAndSessionMood', () => {
        it('extracts history tracks and creates seed tracks', async () => {
            const queue = createGuildQueue()
            const currentTrack = createTrack()

            const result = await extractSeedAndSessionMood(queue, currentTrack)
            expect(result.seedTracks[0]).toBe(currentTrack)
            expect(result.historyTracks).toEqual([])
        })

        it('caches session mood when history length stable', async () => {
            const { detectSessionMood } = require('./sessionMood')
            detectSessionMood.mockClear()

            const queue = createGuildQueue()
            const currentTrack = createTrack()
            const result1 = await extractSeedAndSessionMood(queue, currentTrack)

            const result2 = await extractSeedAndSessionMood(queue, currentTrack)

            expect(detectSessionMood.mock.calls.length).toBeLessThanOrEqual(2)
            expect(result1.sessionMood).toEqual(result2.sessionMood)
        })

        it('recomputes mood when history changes by 3+ tracks', async () => {
            const queue = createGuildQueue()
            const currentTrack = createTrack()
            await extractSeedAndSessionMood(queue, currentTrack)

            const moodDetector = require('./sessionMood')
            moodDetector.detectSessionMood.mockClear()

            const newQueue = createGuildQueue({
                history: partial({
                    tracks: {
                        toArray: () => [
                            createTrack(),
                            createTrack(),
                            createTrack(),
                        ],
                    } as never,
                }),
            })
            await extractSeedAndSessionMood(newQueue, currentTrack)
            expect(moodDetector.detectSessionMood).toHaveBeenCalled()
        })
    })

    describe('fetchFeedbackAndHistoryData', () => {
        it('fetches all feedback and history data in parallel', async () => {
            const queue = createGuildQueue()
            const requestedBy = createUser()

            const result = await fetchFeedbackAndHistoryData(
                queue,
                requestedBy,
                [],
                [requestedBy.id],
                [],
            )

            const {
                recommendationFeedbackService,
            } = require('../../../services/musicRecommendation/feedbackService')
            expect(
                recommendationFeedbackService.getLikedTrackWeights,
            ).toHaveBeenCalled()
            expect(
                recommendationFeedbackService.getDislikedTrackWeights,
            ).toHaveBeenCalled()
            expect(result.likedWeights).toBeInstanceOf(Map)
        })

        it('merges guild and user implicit dislike keys', async () => {
            const queue = createGuildQueue()
            const requestedBy = createUser()

            const {
                recommendationFeedbackService,
            } = require('../../../services/musicRecommendation/feedbackService')
            const userKeys = new Set(['user-key-1'])
            const guildKeys = new Set(['guild-key-1'])

            recommendationFeedbackService.getImplicitDislikeKeys.mockResolvedValue(
                userKeys,
            )
            recommendationFeedbackService.getGuildImplicitDislikeKeys.mockReturnValue(
                guildKeys,
            )

            const result = await fetchFeedbackAndHistoryData(
                queue,
                requestedBy,
                [],
                [requestedBy.id],
                [],
            )

            expect(result.mergedImplicitDislikeKeys).toContain('user-key-1')
            expect(result.mergedImplicitDislikeKeys).toContain('guild-key-1')
        })

        it('applies every voice member track votes and implicit keys (#2933)', async () => {
            const queue = createGuildQueue()
            const requestedBy = createUser()

            const {
                recommendationFeedbackService,
            } = require('../../../services/musicRecommendation/feedbackService')
            recommendationFeedbackService.getDislikedTrackWeights.mockImplementation(
                async (_guildId: string, userId: string) =>
                    userId === 'listener-2'
                        ? new Map([['song::artist', 0.8]])
                        : new Map([['song::artist', 0.3]]),
            )
            recommendationFeedbackService.getLikedTrackWeights.mockImplementation(
                async (_guildId: string, userId: string) =>
                    userId === 'listener-2'
                        ? new Map([['liked::band', 1]])
                        : new Map([['requester-liked::band', 0.6]]),
            )
            recommendationFeedbackService.getImplicitDislikeKeys.mockImplementation(
                async (userId: string) =>
                    userId === 'listener-2'
                        ? new Set(['skipped::band'])
                        : new Set(['requester-skipped::band']),
            )
            recommendationFeedbackService.getImplicitLikeKeys.mockImplementation(
                async (userId: string) =>
                    userId === 'listener-2'
                        ? new Set(['loved::band'])
                        : new Set(['requester-loved::band']),
            )

            const result = await fetchFeedbackAndHistoryData(
                queue,
                requestedBy,
                ['listener-2'],
                [requestedBy.id, 'listener-2'],
                [],
            )

            expect(result.dislikedWeights.get('song::artist')).toBe(0.8)
            expect(result.likedWeights.get('liked::band')).toBe(1)
            expect(result.likedWeights.get('requester-liked::band')).toBe(0.6)
            expect(result.dislikedArtistWeights.get('artist')).toBe(0.8)
            expect(result.mergedImplicitDislikeKeys).toContain('skipped::band')
            expect(result.mergedImplicitDislikeKeys).toContain(
                'requester-skipped::band',
            )
            expect(result.implicitLikeKeys).toContain('loved::band')
            expect(result.implicitLikeKeys).toContain('requester-loved::band')
        })

        it('adds guild implicit artist dislikes to the artist weights, capped (#2933)', async () => {
            const queue = createGuildQueue()
            const requestedBy = createUser()

            const {
                recommendationFeedbackService,
            } = require('../../../services/musicRecommendation/feedbackService')
            recommendationFeedbackService.getDislikedTrackWeights.mockResolvedValue(
                new Map([['song::artist', 1.5]]),
            )
            recommendationFeedbackService.getGuildImplicitArtistDislikeWeights.mockReturnValue(
                new Map([
                    ['artist', 1],
                    ['skippedband', 0.5],
                ]),
            )

            const result = await fetchFeedbackAndHistoryData(
                queue,
                requestedBy,
                [],
                [requestedBy.id],
                [],
            )

            expect(result.dislikedArtistWeights.get('artist')).toBe(2)
            expect(result.dislikedArtistWeights.get('skippedband')).toBe(0.5)
        })

        it('logs a debug note, not a warning, when persistent history is empty', async () => {
            const queue = createGuildQueue()
            const { warnLog, debugLog } = require('@lucky/shared/utils')
            warnLog.mockClear()
            debugLog.mockClear()

            const { trackHistoryService } = require('@lucky/shared/services')
            trackHistoryService.getTrackHistory.mockResolvedValue([])

            await fetchFeedbackAndHistoryData(queue, null, [], [], [])

            expect(debugLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('no play history yet'),
                }),
            )
            expect(warnLog).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('Autoplay:'),
                }),
            )
        })

        it('degrades gracefully when getReplayFrequentTracks rejects', async () => {
            const queue = createGuildQueue()
            const requestedBy = createUser()

            const { trackHistoryService } = require('@lucky/shared/services')
            trackHistoryService.getReplayFrequentTracks.mockRejectedValue(
                new Error('redis connection refused'),
            )

            const result = await fetchFeedbackAndHistoryData(
                queue,
                requestedBy,
                [],
                [requestedBy.id],
                [],
            )

            expect(result.replayFrequency).toEqual({
                trackIds: new Set(),
                artists: new Set(),
            })
            expect(result.likedWeights).toBeInstanceOf(Map)
        })
    })

    describe('buildExclusionAndDerivedSignals', () => {
        it('calls buildExcludedUrls and buildExcludedKeys', async () => {
            const queue = createGuildQueue()
            const currentTrack = createTrack()

            const {
                buildExcludedUrls,
                buildExcludedKeys,
            } = require('./diversitySelector')

            const result = buildExclusionAndDerivedSignals(
                queue,
                currentTrack,
                [],
                [],
                [],
            )

            expect(buildExcludedUrls).toHaveBeenCalled()
            expect(buildExcludedKeys).toHaveBeenCalled()
            expect(result.excludedUrls).toBeInstanceOf(Set)
            expect(result.excludedKeys).toBeInstanceOf(Set)
        })

        it('counts how many times in a row the current artist played (#2961)', () => {
            const streak = (authors: string[]) =>
                buildExclusionAndDerivedSignals(
                    createGuildQueue(),
                    createTrack({ author: 'Artist A' }),
                    authors.map((author) => createTrack({ author })),
                    [],
                    [],
                ).seedArtistStreak

            expect(streak(['Artist A', 'Artist B', 'Artist A'])).toBe(2)
            expect(streak(['Artist B'])).toBe(1)
            expect(streak([])).toBe(1)
        })

        it('builds recent artists from current track and history', () => {
            const currentTrack = createTrack({ author: 'Current Artist' })
            const historyTrack = createTrack({ author: 'History Artist' })

            const result = buildExclusionAndDerivedSignals(
                createGuildQueue(),
                currentTrack,
                [],
                [historyTrack],
                [],
            )

            expect(result.recentArtists.has('current artist')).toBe(true)
            expect(result.recentArtists.has('history artist')).toBe(true)
        })

        it('builds artist frequency from persistent history', () => {
            const history = [
                { author: 'Frequent Artist', isAutoplay: false },
                { author: 'Frequent Artist', isAutoplay: false },
                { author: 'Rare Artist', isAutoplay: false },
            ]

            const result = buildExclusionAndDerivedSignals(
                createGuildQueue(),
                createTrack(),
                [],
                [],
                partial(history),
            )

            expect(result.artistFrequency.size).toBeGreaterThan(0)
        })

        it('keeps skipped plays out of artist frequency, keyed like the scorer (#2933)', () => {
            const history = [
                { author: 'Beyoncé', isAutoplay: false },
                { author: 'Beyoncé', isAutoplay: false },
                { author: 'Skipped Band', isAutoplay: false, skipped: true },
            ]

            const result = buildExclusionAndDerivedSignals(
                createGuildQueue(),
                createTrack(),
                [],
                [],
                partial(history),
            )

            expect(result.artistFrequency.get('beyoncé')).toBe(2)
            expect(result.artistFrequency.has('skippedband')).toBe(false)
        })

        it('logs exclusion set details', () => {
            const { debugLog } = require('@lucky/shared/utils')
            debugLog.mockClear()

            buildExclusionAndDerivedSignals(
                createGuildQueue(),
                createTrack(),
                [],
                [],
                [],
            )

            expect(debugLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('exclusion sets built'),
                }),
            )
        })
    })

    describe('buildGenreTagContext', () => {
        it('fetches artist tags for current track', async () => {
            const queue = createGuildQueue()
            const currentTrack = createTrack()
            const fetcher = jest.fn().mockResolvedValue(['tag1', 'tag2'])

            const result = await buildGenreTagContext(
                queue,
                currentTrack,
                [],
                null,
                fetcher,
            )

            expect(fetcher).toHaveBeenCalledWith(currentTrack.author)
            expect(result.currentTrackTags).toEqual(['tag1', 'tag2'])
        })

        it('detects sertanejo seed with hasGenreTag true', async () => {
            const { hasGenreTag } = require('./artistTagCache')
            hasGenreTag.mockReturnValue(true)

            const result = await buildGenreTagContext(
                createGuildQueue(),
                createTrack(),
                [],
                null,
                jest.fn().mockResolvedValue(['sertanejo', 'forró']),
            )

            expect(result.blockSertanejo).toBe(false)
        })

        it('sets seedIsSertanejo false when currentTrackTags empty', async () => {
            const result = await buildGenreTagContext(
                createGuildQueue(),
                createTrack(),
                [],
                null,
                jest.fn().mockResolvedValue([]),
            )

            expect(result.blockSertanejo).toBe(true)
        })

        it('respects blockSertanejo guild setting', async () => {
            const guildSettings = { blockSertanejo: false }
            const result = await buildGenreTagContext(
                createGuildQueue(),
                createTrack(),
                [],
                guildSettings,
                jest.fn().mockResolvedValue([]),
            )

            expect(result.blockSertanejo).toBe(false)
        })

        it('reuses one fetcher for the seed and the session families', async () => {
            const fetcher = jest.fn().mockResolvedValue([])
            const history = [
                createTrack({ author: 'A' }),
                createTrack({ author: 'B' }),
            ]

            await buildGenreTagContext(
                createGuildQueue(),
                createTrack({ author: 'Seed' }),
                history,
                null,
                fetcher,
            )

            const { createArtistTagFetcher } = require('./artistTagCache')
            expect(createArtistTagFetcher).not.toHaveBeenCalled()
            expect(fetcher).toHaveBeenCalledWith('Seed')
        })

        describe('session genre families', () => {
            // Each tag stands for its own family; artist name → tags.
            const context = async (
                history: string[],
                tagsByArtist: Record<string, string[]>,
                seed = 'Seed',
            ) => {
                const { getGenreFamilies } = require('./candidateScorer')
                getGenreFamilies.mockImplementation(
                    (tags: string[]) => new Set(tags),
                )
                const fetcher = jest.fn(
                    async (artist?: string) => tagsByArtist[artist ?? ''] ?? [],
                )
                const result = await buildGenreTagContext(
                    createGuildQueue(),
                    createTrack({ author: seed }),
                    history.map((author) => createTrack({ author })),
                    null,
                    fetcher,
                )
                return { families: result.sessionGenreFamilies, fetcher }
            }

            it('arms on a single-artist deep dive', async () => {
                const { families, fetcher } = await context(
                    ['MC X', 'MC X', 'MC X'],
                    { 'MC X': ['rap'] },
                )

                expect(families).toEqual(new Set(['rap']))
                expect(
                    fetcher.mock.calls.filter(([a]) => a === 'MC X'),
                ).toHaveLength(1)
            })

            it('reads the newest 10 tracks (history is newest first)', async () => {
                const { families } = await context(
                    [...Array(10).fill('Untagged'), 'K1', 'K2', 'K3'],
                    { K1: ['rock'], K2: ['rock'], K3: ['rock'] },
                )

                expect(families).toEqual(new Set())
            })

            it('stays empty on a mixed session', async () => {
                const { families } = await context(
                    [
                        'R1',
                        'K1',
                        'L1',
                        'R2',
                        'K2',
                        'L2',
                        'P1',
                        'P2',
                        'E1',
                        'J1',
                    ],
                    {
                        R1: ['rap'],
                        R2: ['rap'],
                        K1: ['rock'],
                        K2: ['rock'],
                        L1: ['latin'],
                        L2: ['latin'],
                        P1: ['pop'],
                        E1: ['electronic'],
                        J1: ['jazz'],
                    },
                )

                expect(families).toEqual(new Set())
            })

            it('adds the playing track family once the session is armed', async () => {
                const { families } = await context(['Rock', 'Rock', 'Rock'], {
                    Rock: ['rock'],
                    Seed: ['latin'],
                })

                expect(families).toEqual(new Set(['rock', 'latin']))
            })

            it('does not arm from the playing track alone', async () => {
                const { families } = await context(['Rock'], {
                    Rock: ['rock'],
                    Seed: ['latin'],
                })

                expect(families).toEqual(new Set())
            })
        })

        it('logs genre context details', async () => {
            const { debugLog } = require('@lucky/shared/utils')
            debugLog.mockClear()

            await buildGenreTagContext(
                createGuildQueue(),
                createTrack(),
                [],
                null,
                jest.fn().mockResolvedValue([]),
            )

            expect(debugLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('genre context built'),
                }),
            )
        })
    })

    describe('collectAllCandidates', () => {
        it('collects from all five sources', async () => {
            const {
                collectRecommendationCandidates,
            } = require('./candidateCollector')
            const {
                collectBroadFallbackCandidates,
                collectGenreCandidates,
            } = require('../candidateFallback')
            const {
                collectSeedSimilarCandidates,
            } = require('./seedSimilarityCollector')
            const { collectLastFmCandidates } = require('./lastFmSeeder')

            const candidates = new Map()
            collectRecommendationCandidates.mockResolvedValue(candidates)

            const autoplayContext = {
                queue: createGuildQueue(),
                currentTrack: createTrack(),
                recentArtists: new Set(),
                autoplayMode: 'similar' as const,
                artistFrequency: new Map(),
                excludedUrls: new Set(),
                excludedKeys: new Set(),
                preferredArtistKeys: new Set(),
                blockedArtistKeys: new Set(),
                implicitDislikeKeys: new Set(),
                implicitLikeKeys: new Set(),
                dislikedWeights: new Map(),
                likedWeights: new Map(),
                sessionMood: {
                    deepDiveArtist: null,
                    preferLong: false,
                    preferShort: false,
                    restless: false,
                    dominantLocale: null,
                },
                genreContext: {
                    getArtistTags: jest.fn().mockResolvedValue([]),
                    currentTrackTags: [],
                    sessionGenreFamilies: new Set(),
                },
                replayFrequentTrackIds: new Set(),
                replayFrequentArtists: new Set(),
                recentArtistIndices: new Map(),
            }

            const result = await collectAllCandidates(
                partial(autoplayContext),
                [createTrack()],
                createUser(),
                false,
                { autoplayGenres: ['rock'] },
                new Map(),
            )

            expect(collectRecommendationCandidates).toHaveBeenCalled()
            expect(collectSeedSimilarCandidates).toHaveBeenCalled()
            expect(collectLastFmCandidates).toHaveBeenCalled()
            expect(collectGenreCandidates).toHaveBeenCalled()
            expect(collectBroadFallbackCandidates).toHaveBeenCalled()
            expect(result.sourcesCounts).toHaveProperty('recommendation')
            const genreCtx = collectGenreCandidates.mock.calls.at(-1)?.[3]
            expect(genreCtx.spotifySearchBudget).toBe(
                (autoplayContext as { spotifySearchBudget?: unknown })
                    .spotifySearchBudget,
            )
            expect(genreCtx.spotifySearchBudget).toBeDefined()
        })

        // Profile picks only fill the slots seed picks leave (#3335), so
        // their Spotify searches are wasted when the seed covers the gap.
        describe('Last.fm library when the seed covers the buffer', () => {
            // Distinct authors from the current track ('Test Artist'), so the
            // real per-artist cap would admit every pick.
            const seedPick = (title: string, author: string, score = 0.8) => ({
                track: createTrack({ title, author }),
                score,
                basis: { source: 'spotify-rec', signals: [] },
            })
            const context = () => ({
                queue: createGuildQueue(),
                currentTrack: createTrack(),
                recentArtists: new Set(),
                autoplayMode: 'similar' as const,
                artistFrequency: new Map(),
                excludedUrls: new Set(),
                excludedKeys: new Set(),
                preferredArtistKeys: new Set(),
                blockedArtistKeys: new Set(),
                implicitDislikeKeys: new Set(),
                implicitLikeKeys: new Set(),
                dislikedWeights: new Map(),
                likedWeights: new Map(),
                sessionMood: {
                    deepDiveArtist: null,
                    preferLong: false,
                    preferShort: false,
                    restless: false,
                    dominantLocale: null,
                },
                genreContext: {
                    getArtistTags: jest.fn().mockResolvedValue([]),
                    currentTrackTags: [],
                    sessionGenreFamilies: new Set(),
                },
                replayFrequentTrackIds: new Set(),
                replayFrequentArtists: new Set(),
                recentArtistIndices: new Map(),
            })
            const collect = async (picks: unknown[]) => {
                const {
                    collectRecommendationCandidates,
                } = require('./candidateCollector')
                const {
                    selectDiverseCandidates,
                } = require('./diversitySelector')
                const { collectLastFmCandidates } = require('./lastFmSeeder')
                collectLastFmCandidates.mockClear()
                collectRecommendationCandidates.mockResolvedValue(
                    new Map(picks.map((p, i) => [`k${i}`, p])),
                )
                selectDiverseCandidates.mockReturnValue(picks)
                const result = await collectAllCandidates(
                    partial(context()),
                    [createTrack()],
                    createUser(),
                    false,
                    null,
                    new Map(),
                    { missingTracks: 2 },
                )
                return {
                    result,
                    collectLastFmCandidates,
                    selectDiverseCandidates,
                }
            }

            it('skips it when seed picks fill the gap with one to spare', async () => {
                const { result, collectLastFmCandidates } = await collect([
                    seedPick('Tcheca', 'Danny Bond'),
                    seedPick('Say So', 'Doja Cat'),
                    seedPick('Bond+', 'PZZS'),
                ])

                expect(collectLastFmCandidates).not.toHaveBeenCalled()
                expect(result.sourcesCounts.lastfm).toEqual({
                    skipped: true,
                    reason: 'seed-covered',
                })
            })

            // The final selection re-jitters scores, so a dry run that only
            // just fills the gap could fall one short there.
            it('runs it when the seed picks only just fill the gap', async () => {
                const { collectLastFmCandidates } = await collect([
                    seedPick('Tcheca', 'Danny Bond'),
                    seedPick('Say So', 'Doja Cat'),
                ])

                expect(collectLastFmCandidates).toHaveBeenCalled()
            })

            it('dry-runs with the anchor reservation the final selection uses', async () => {
                const { selectDiverseCandidates } = await collect([
                    seedPick('Tcheca', 'Danny Bond'),
                ])

                expect(selectDiverseCandidates).toHaveBeenCalledWith(
                    expect.any(Map),
                    3,
                    2,
                    3,
                    expect.any(String),
                    true,
                    undefined,
                )
            })

            it('skips the taste artists too', async () => {
                const { result } = await collect([
                    seedPick('Tcheca', 'Danny Bond'),
                    seedPick('Say So', 'Doja Cat'),
                    seedPick('Bond+', 'PZZS'),
                ])

                expect(result.sourcesCounts.taste).toEqual({
                    skipped: true,
                    reason: 'seed-covered',
                })
            })

            it('runs it when a seed pick is penalised', async () => {
                const { collectLastFmCandidates } = await collect([
                    seedPick('Tcheca', 'Danny Bond'),
                    seedPick('Say So', 'Doja Cat'),
                    seedPick('Disliked', 'PZZS', -0.2),
                ])

                expect(collectLastFmCandidates).toHaveBeenCalled()
            })
        })

        // A session restored after a restart has no requester. The seed
        // collectors only need the seed track, so they must still run, or
        // the pool empties and autoplay loops on history replay (#3072).
        it('starts the seed searches before the recommendation collector ends and adds their hits after it', async () => {
            const seedModule = require('./seedSimilarityCollector')
            const original = seedModule.prepareSeedSimilarCandidates
            const order: string[] = []
            seedModule.prepareSeedSimilarCandidates = async () => {
                order.push('seed searches started')
                return async () => {
                    order.push('seed hits added')
                }
            }
            const {
                collectRecommendationCandidates,
            } = require('./candidateCollector')
            collectRecommendationCandidates.mockImplementation(async () => {
                await new Promise((resolve) => setTimeout(resolve, 5))
                order.push('recommendation done')
                return new Map()
            })
            try {
                await collectAllCandidates(
                    partial({
                        queue: createGuildQueue(),
                        currentTrack: createTrack(),
                        recentArtists: new Set(),
                        autoplayMode: 'similar' as const,
                        artistFrequency: new Map(),
                        excludedUrls: new Set(),
                        excludedKeys: new Set(),
                        preferredArtistKeys: new Set(),
                        blockedArtistKeys: new Set(),
                        implicitDislikeKeys: new Set(),
                        implicitLikeKeys: new Set(),
                        dislikedWeights: new Map(),
                        likedWeights: new Map(),
                        sessionMood: null,
                        genreContext: {
                            getArtistTags: jest.fn().mockResolvedValue([]),
                            currentTrackTags: [],
                            sessionGenreFamilies: new Set(),
                        },
                        replayFrequentTrackIds: new Set(),
                        replayFrequentArtists: new Set(),
                        recentArtistIndices: new Map(),
                    }),
                    [createTrack()],
                    null,
                    false,
                    null,
                    new Map(),
                )
            } finally {
                seedModule.prepareSeedSimilarCandidates = original
            }

            expect(order).toEqual([
                'seed searches started',
                'recommendation done',
                'seed hits added',
            ])
        })

        it('runs seedSimilar without a requester', async () => {
            const {
                collectSeedSimilarCandidates,
            } = require('./seedSimilarityCollector')
            collectSeedSimilarCandidates.mockClear()
            const {
                collectRelatedArtistCandidates,
            } = require('./relatedArtistCollector')
            collectRelatedArtistCandidates.mockClear()

            const autoplayContext = {
                queue: createGuildQueue(),
                currentTrack: createTrack(),
                recentArtists: new Set(),
                autoplayMode: 'similar' as const,
                artistFrequency: new Map(),
                excludedUrls: new Set(),
                excludedKeys: new Set(),
                preferredArtistKeys: new Set(),
                blockedArtistKeys: new Set(),
                implicitDislikeKeys: new Set(),
                implicitLikeKeys: new Set(),
                dislikedWeights: new Map(),
                likedWeights: new Map(),
                sessionMood: {
                    deepDiveArtist: null,
                    preferLong: false,
                    preferShort: false,
                    restless: false,
                    dominantLocale: null,
                },
                genreContext: {
                    getArtistTags: jest.fn().mockResolvedValue([]),
                    currentTrackTags: [],
                    sessionGenreFamilies: new Set(),
                },
                replayFrequentTrackIds: new Set(),
                replayFrequentArtists: new Set(),
                recentArtistIndices: new Map(),
            }

            const {
                collectRecommendationCandidates,
            } = require('./candidateCollector')
            collectRecommendationCandidates.mockResolvedValue(new Map())

            const result = await collectAllCandidates(
                partial(autoplayContext),
                [createTrack()],
                null,
                false,
                null,
                new Map(),
            )

            expect(collectSeedSimilarCandidates).toHaveBeenCalledWith(
                expect.objectContaining({ queue: autoplayContext.queue }),
                null,
                expect.any(Map),
                undefined,
            )
            expect(collectRelatedArtistCandidates).toHaveBeenCalledWith(
                expect.objectContaining({ queue: autoplayContext.queue }),
                null,
                expect.any(Map),
                undefined,
            )
            expect(result.sourcesCounts.seedSimilar).toBe(0)
            // The user-linked collectors still need a requester.
            expect(result.sourcesCounts.lastfm).toEqual({ skipped: true })
            expect(result.sourcesCounts.genre).toEqual({
                skipped: true,
                reason: 'no-requester',
            })
        })
    })

    // LUCKY-8G: a seed search that never answers used to hold the whole
    // refill until the 30 s deadline killed it and autoplay stopped.
    describe('seed searches budget (LUCKY-8G)', () => {
        const seedModule = require('./seedSimilarityCollector')
        const relatedModule = require('./relatedArtistCollector')
        const originalSeed = seedModule.prepareSeedSimilarCandidates
        const originalRelated = relatedModule.prepareRelatedArtistCandidates
        const { warnLog } = require('@lucky/shared/utils') as {
            warnLog: jest.Mock
        }

        const seedContext = () =>
            partial({
                queue: createGuildQueue(),
                currentTrack: createTrack(),
                recentArtists: new Set(),
                autoplayMode: 'similar' as const,
                artistFrequency: new Map(),
                excludedUrls: new Set(),
                excludedKeys: new Set(),
                preferredArtistKeys: new Set(),
                blockedArtistKeys: new Set(),
                implicitDislikeKeys: new Set(),
                implicitLikeKeys: new Set(),
                dislikedWeights: new Map(),
                likedWeights: new Map(),
                sessionMood: null,
                genreContext: {
                    getArtistTags: jest.fn().mockResolvedValue([]),
                    currentTrackTags: [],
                    sessionGenreFamilies: new Set(),
                },
                replayFrequentTrackIds: new Set(),
                replayFrequentArtists: new Set(),
                recentArtistIndices: new Map(),
            })
        const collect = (isCancelled?: () => boolean) =>
            collectAllCandidates(
                seedContext(),
                [createTrack()],
                null,
                false,
                null,
                new Map(),
                { isCancelled },
            )

        beforeEach(() => {
            jest.useFakeTimers()
            const {
                collectRecommendationCandidates,
            } = require('./candidateCollector')
            collectRecommendationCandidates.mockResolvedValue(new Map())
        })
        afterEach(() => {
            jest.useRealTimers()
            seedModule.prepareSeedSimilarCandidates = originalSeed
            relatedModule.prepareRelatedArtistCandidates = originalRelated
        })

        it('finishes with the other sources when the seed-similar search never answers', async () => {
            seedModule.prepareSeedSimilarCandidates = () =>
                new Promise<never>(() => {})
            const {
                collectRelatedArtistCandidates,
            } = require('./relatedArtistCollector')
            collectRelatedArtistCandidates.mockImplementationOnce(
                async (
                    _ctx: unknown,
                    _by: unknown,
                    pool: Map<string, unknown>,
                ) => {
                    pool.set('related-pick', { score: 1 })
                },
            )
            let result: Awaited<ReturnType<typeof collect>> | undefined
            void collect().then((r) => {
                result = r
            })

            await jest.advanceTimersByTimeAsync(19_000)

            expect(result?.candidates.has('related-pick')).toBe(true)
            expect(warnLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('seed searches'),
                    data: expect.objectContaining({
                        phase: 'seedSearches',
                        elapsedMs: expect.any(Number),
                    }),
                }),
            )
        })

        it('keeps the hits of searches that finished when the budget expires', async () => {
            seedModule.prepareSeedSimilarCandidates = async (
                _ctx: unknown,
                _by: unknown,
                shouldStop: () => boolean,
            ) => {
                // Like the real collector: no new search after the stop,
                // the in-flight ones finish a little later.
                while (!shouldStop()) {
                    await new Promise((resolve) => setTimeout(resolve, 500))
                }
                await new Promise((resolve) => setTimeout(resolve, 2_000))
                return async (pool: Map<string, unknown>) => {
                    pool.set('finished-hit', { score: 1 })
                }
            }
            let result: Awaited<ReturnType<typeof collect>> | undefined
            void collect().then((r) => {
                result = r
            })

            await jest.advanceTimersByTimeAsync(15_000)

            expect(result?.candidates.has('finished-hit')).toBe(true)
        })

        it('does not wait on seed searches that answer in time', async () => {
            let result: unknown
            void collect().then((r) => {
                result = r
            })

            await jest.advanceTimersByTimeAsync(1)

            expect(result).toBeDefined()
            expect(warnLog).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ phase: 'seedSearches' }),
                }),
            )
        })

        it('tells the searches to stop once the run is cancelled', async () => {
            const stops: Array<() => boolean> = []
            seedModule.prepareSeedSimilarCandidates = async (
                _ctx: unknown,
                _by: unknown,
                shouldStop: () => boolean,
            ) => {
                stops.push(shouldStop)
                return async () => {}
            }
            let cancelled = false

            await collect(() => cancelled)

            expect(stops[0]()).toBe(false)
            cancelled = true
            expect(stops[0]()).toBe(true)
        })

        it('tells the searches to stop once the budget has expired', async () => {
            const stops: Array<() => boolean> = []
            seedModule.prepareSeedSimilarCandidates = (
                _ctx: unknown,
                _by: unknown,
                shouldStop: () => boolean,
            ) => {
                stops.push(shouldStop)
                return new Promise<never>(() => {})
            }
            void collect()

            await jest.advanceTimersByTimeAsync(19_000)

            expect(stops[0]()).toBe(true)
        })
    })

    describe('taste artists step', () => {
        const {
            recommendationFeedbackService,
        } = require('../../../services/musicRecommendation/feedbackService')
        const tasteContext = (extra: Record<string, unknown> = {}) => ({
            queue: createGuildQueue(),
            currentTrack: createTrack(),
            recentArtists: new Set(),
            autoplayMode: 'similar' as const,
            artistFrequency: new Map(),
            excludedUrls: new Set(),
            excludedKeys: new Set(),
            preferredArtistKeys: new Set(),
            blockedArtistKeys: new Set(),
            implicitDislikeKeys: new Set(),
            implicitLikeKeys: new Set(),
            dislikedWeights: new Map(),
            likedWeights: new Map(),
            sessionMood: {
                deepDiveArtist: null,
                preferLong: false,
                preferShort: false,
                restless: false,
                dominantLocale: null,
            },
            genreContext: {
                getArtistTags: jest.fn().mockResolvedValue([]),
                currentTrackTags: [],
                sessionGenreFamilies: new Set(),
            },
            replayFrequentTrackIds: new Set(),
            replayFrequentArtists: new Set(),
            recentArtistIndices: new Map(),
            tasteMemberIds: ['u1'],
            ...extra,
        })
        const run = async (ctx: ReturnType<typeof tasteContext>) => {
            const {
                collectRecommendationCandidates,
            } = require('./candidateCollector')
            collectRecommendationCandidates.mockResolvedValue(new Map())
            const { selectDiverseCandidates } = require('./diversitySelector')
            selectDiverseCandidates.mockReturnValue([])
            return collectAllCandidates(
                partial(ctx),
                [createTrack()],
                null,
                false,
                null,
                new Map(),
                { missingTracks: 2 },
            )
        }

        it('searches the preferred artists of the people in the call, without a requester', async () => {
            const {
                collectTasteArtistCandidates,
            } = require('./tasteArtistCollector')
            collectTasteArtistCandidates.mockClear()
            recommendationFeedbackService.getPreferredArtistNames.mockResolvedValueOnce(
                ['Frank Ocean'],
            )

            await run(tasteContext())

            expect(
                recommendationFeedbackService.getPreferredArtistNames,
            ).toHaveBeenCalledWith(expect.any(String), ['u1'])
            expect(collectTasteArtistCandidates).toHaveBeenCalledWith(
                expect.anything(),
                [
                    {
                        name: 'Frank Ocean',
                        key: 'frankocean',
                        reason: 'preferred',
                    },
                ],
                expect.any(Map),
                undefined,
            )
        })

        it('reports no-taste when nobody has a profile or history', async () => {
            const {
                collectTasteArtistCandidates,
            } = require('./tasteArtistCollector')
            collectTasteArtistCandidates.mockClear()

            const result = await run(tasteContext({ persistentHistory: [] }))

            expect(collectTasteArtistCandidates).not.toHaveBeenCalled()
            expect(result.sourcesCounts.taste).toEqual({
                skipped: true,
                reason: 'no-taste',
            })
        })

        it('falls back to history when the preference lookup fails', async () => {
            const {
                collectTasteArtistCandidates,
            } = require('./tasteArtistCollector')
            collectTasteArtistCandidates.mockClear()
            recommendationFeedbackService.getPreferredArtistNames.mockRejectedValueOnce(
                new Error('db down'),
            )
            const asked = {
                trackId: 't',
                title: 'Snooze',
                author: 'SZA',
                duration: '3:00',
                url: 'u',
                timestamp: 0,
                guildId: 'g',
                playedBy: 'u1',
                isAutoplay: false,
            }

            await run(tasteContext({ persistentHistory: [asked] }))

            expect(
                collectTasteArtistCandidates.mock.calls[0][1].map(
                    (a: { name: string }) => a.name,
                ),
            ).toEqual(['SZA'])
        })
    })

    describe('selectAndRerankCandidates', () => {
        it('calls selectDiverseCandidates with correct parameters', async () => {
            const { selectDiverseCandidates } = require('./diversitySelector')
            selectDiverseCandidates.mockReturnValue([])

            const candidates = new Map()
            const mood = {
                deepDiveArtist: null,
                preferLong: false,
                preferShort: false,
                restless: false,
                dominantLocale: null,
            }

            await selectAndRerankCandidates(
                candidates,
                2,
                mood,
                createTrack(),
                'similar',
                null,
            )

            expect(selectDiverseCandidates).toHaveBeenCalledWith(
                candidates,
                2,
                expect.any(Number),
                expect.any(Number),
                expect.any(String),
                false,
                undefined,
            )
        })

        it('keeps the artist share limit, and drops it only when nothing else is left', async () => {
            const { selectDiverseCandidates } = require('./diversitySelector')
            const { interleaveByArtist } = require('../candidateFallback')
            interleaveByArtist.mockImplementation((tracks: any[]) => tracks)
            const kanye = {
                track: createTrack({ author: 'Kanye West', title: 'Mercy' }),
                score: 0.8,
                basis: { source: 'seed-similar' as const, signals: [] },
            }
            selectDiverseCandidates
                .mockReturnValueOnce([])
                .mockReturnValueOnce([kanye])
            const room = new Map([['kanye west', 0]])
            const mood = {
                deepDiveArtist: null,
                preferLong: false,
                preferShort: false,
                restless: false,
                dominantLocale: null,
            }

            const ranked = await selectAndRerankCandidates(
                new Map([['k', kanye]]),
                2,
                mood,
                createTrack(),
                'similar',
                null,
                { artistRoom: room },
            )

            expect(selectDiverseCandidates).toHaveBeenNthCalledWith(
                1,
                expect.any(Map),
                2,
                expect.any(Number),
                expect.any(Number),
                expect.any(String),
                false,
                room,
            )
            expect(selectDiverseCandidates).toHaveBeenNthCalledWith(
                2,
                expect.any(Map),
                2,
                expect.any(Number),
                expect.any(Number),
                expect.any(String),
                false,
                undefined,
            )
            expect(ranked).toEqual([kanye])
        })

        it('relaxes max-per-artist when deep-diving', async () => {
            const { selectDiverseCandidates } = require('./diversitySelector')
            const { interleaveByArtist } = require('../candidateFallback')
            selectDiverseCandidates.mockReturnValue([])
            interleaveByArtist.mockImplementation((tracks: any[]) => tracks)

            const currentTrack = createTrack({ author: 'Deep Dive Artist' })
            const mood = {
                deepDiveArtist: 'deep dive artist',
                preferLong: false,
                preferShort: false,
                restless: false,
                dominantLocale: null,
            }

            await selectAndRerankCandidates(
                new Map(),
                2,
                mood,
                currentTrack,
                'similar',
                null,
            )

            const callArgs = selectDiverseCandidates.mock.calls[0]
            expect(callArgs[2]).toBe(5)
        })

        it('relaxes max-per-artist when the deep dive is a "feat." credit of the seed artist', async () => {
            const { selectDiverseCandidates } = require('./diversitySelector')
            const { interleaveByArtist } = require('../candidateFallback')
            selectDiverseCandidates.mockClear()
            selectDiverseCandidates.mockReturnValue([])
            interleaveByArtist.mockImplementation((tracks: any[]) => tracks)

            await selectAndRerankCandidates(
                new Map(),
                2,
                {
                    deepDiveArtist: 'michael jackson feat. steve aoki',
                    preferLong: false,
                    preferShort: false,
                    restless: false,
                    dominantLocale: null,
                },
                createTrack({ author: 'Michael Jackson' }),
                'similar',
                null,
            )

            const callArgs = selectDiverseCandidates.mock.calls[0]
            expect(callArgs[2]).toBe(5)
            expect(callArgs[4]).toBe('michael jackson')
        })

        it('keeps the reserved anchor first after the popularity rerank (#2961)', async () => {
            const { selectDiverseCandidates } = require('./diversitySelector')
            const { interleaveByArtist } = require('../candidateFallback')
            const { spotifyLinkService } = require('@lucky/shared/services')
            const {
                getArtistPopularity,
            } = require('../../../spotify/spotifyApi')
            const anchor = {
                track: createTrack({ title: 'Anchor', author: 'Seed Artist' }),
                score: 1,
                basis: { source: 'seed-similar', signals: [] },
            }
            const liked = {
                track: createTrack({ title: 'Liked', author: 'Big Star' }),
                score: 0.95,
                basis: { source: 'lastfm-loved', signals: [] },
            }
            selectDiverseCandidates.mockReturnValue([anchor, liked])
            interleaveByArtist.mockImplementation((tracks: any[]) => tracks)
            spotifyLinkService.getValidAccessToken.mockResolvedValue('token')
            getArtistPopularity.mockImplementation(
                async (_t: string, a: string) => (a === 'Big Star' ? 100 : 0),
            )
            const mood = {
                deepDiveArtist: null,
                preferLong: false,
                preferShort: false,
                restless: false,
                dominantLocale: null,
            }

            const ranked = await selectAndRerankCandidates(
                new Map(),
                2,
                mood,
                createTrack(),
                'similar',
                partial({ id: 'user-1' }),
                { reserveAnchor: true },
            )

            expect(ranked.map((t) => t.track.title)).toEqual([
                'Anchor',
                'Liked',
            ])
        })

        describe('seed-grounded picks stay ahead of the Last.fm profile (#3335)', () => {
            const mood = {
                deepDiveArtist: null,
                preferLong: false,
                preferShort: false,
                restless: false,
                dominantLocale: null,
            }
            const seedPick = {
                track: createTrack({ title: 'Tcheca', author: 'Danny Bond' }),
                score: 0.75,
                basis: { source: 'spotify-rec', signals: [] },
            }
            const profilePick = {
                track: createTrack({ title: 'o mundo', author: 'miseryswin' }),
                score: 0.7,
                basis: { source: 'lastfm-loved', signals: [] },
            }

            it('after the artist interleave', async () => {
                const {
                    selectDiverseCandidates,
                } = require('./diversitySelector')
                const { interleaveByArtist } = require('../candidateFallback')
                selectDiverseCandidates.mockReturnValue([seedPick, profilePick])
                interleaveByArtist.mockReturnValue([profilePick, seedPick])

                const ranked = await selectAndRerankCandidates(
                    new Map(),
                    2,
                    mood,
                    createTrack(),
                    'similar',
                    null,
                )

                expect(ranked.map((t) => t.track.title)).toEqual([
                    'Tcheca',
                    'o mundo',
                ])
            })

            it('after the popularity rerank', async () => {
                const {
                    selectDiverseCandidates,
                } = require('./diversitySelector')
                const { interleaveByArtist } = require('../candidateFallback')
                const { spotifyLinkService } = require('@lucky/shared/services')
                const {
                    getArtistPopularity,
                } = require('../../../spotify/spotifyApi')
                selectDiverseCandidates.mockReturnValue([seedPick, profilePick])
                interleaveByArtist.mockImplementation((tracks: any[]) => tracks)
                spotifyLinkService.getValidAccessToken.mockResolvedValue(
                    'token',
                )
                getArtistPopularity.mockImplementation(
                    async (_t: string, a: string) =>
                        a === 'miseryswin' ? 100 : 0,
                )

                const ranked = await selectAndRerankCandidates(
                    new Map(),
                    2,
                    mood,
                    createTrack(),
                    'similar',
                    partial({ id: 'user-1' }),
                )

                expect(ranked.map((t) => t.track.title)).toEqual([
                    'Tcheca',
                    'o mundo',
                ])
            })

            it('keeps a penalised seed pick behind once the popularity boost lifts it above 0', async () => {
                const {
                    selectDiverseCandidates,
                } = require('./diversitySelector')
                const { interleaveByArtist } = require('../candidateFallback')
                const { spotifyLinkService } = require('@lucky/shared/services')
                const {
                    getArtistPopularity,
                } = require('../../../spotify/spotifyApi')
                const penalisedSeed = {
                    track: createTrack({
                        title: 'Disliked Hit',
                        author: 'Danny Bond',
                    }),
                    score: -0.05,
                    basis: { source: 'spotify-rec', signals: [] },
                }
                const loved = {
                    track: createTrack({
                        title: 'nuvens',
                        author: 'miseryswin',
                    }),
                    score: 0.7,
                    basis: { source: 'lastfm-loved', signals: [] },
                }
                selectDiverseCandidates.mockReturnValue([loved, penalisedSeed])
                interleaveByArtist.mockImplementation((tracks: any[]) => tracks)
                spotifyLinkService.getValidAccessToken.mockResolvedValue(
                    'token',
                )
                getArtistPopularity.mockImplementation(
                    async (_t: string, a: string) =>
                        a === 'Danny Bond' ? 100 : 0,
                )

                const ranked = await selectAndRerankCandidates(
                    new Map(),
                    2,
                    mood,
                    createTrack(),
                    'similar',
                    partial({ id: 'user-1' }),
                )

                expect(ranked.map((t) => t.track.title)).toEqual([
                    'nuvens',
                    'Disliked Hit',
                ])
            })
        })
    })

    describe('enqueueAndFinalize', () => {
        it('logs and returns early when enriched is empty', async () => {
            const { warnLog } = require('@lucky/shared/utils')
            warnLog.mockClear()

            const queue = createGuildQueue()
            const autoplayContext = {
                queue,
                currentTrack: createTrack(),
                excludedUrls: new Set(),
                excludedKeys: new Set(),
                autoplayMode: 'similar' as const,
            } as any
            await enqueueAndFinalize(
                autoplayContext,
                [],
                new Map(),
                null,
                {
                    recommendation: 0,
                    seedSimilar: 0,
                    lastfm: 0,
                    genre: 0,
                    fallback: 0,
                },
                Date.now(),
            )

            expect(warnLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('no candidates selected'),
                }),
            )
        })

        it('calls addSelectedTracks when enriched has items', async () => {
            const { addSelectedTracks } = require('./diversitySelector')
            addSelectedTracks.mockResolvedValue(undefined)

            const track = createTrack()
            const enriched = [
                {
                    track,
                    score: 0.8,
                    basis: { sources: ['recommendation'] },
                } as any,
            ]

            const queue = createGuildQueue()
            const autoplayContext = {
                queue,
                currentTrack: createTrack(),
                excludedUrls: new Set(),
                excludedKeys: new Set(),
                autoplayMode: 'similar' as const,
            } as any
            await enqueueAndFinalize(
                autoplayContext,
                enriched,
                new Map(),
                createUser(),
                {
                    recommendation: 1,
                    seedSimilar: 0,
                    lastfm: 0,
                    genre: 0,
                    fallback: 0,
                },
                Date.now(),
            )

            expect(addSelectedTracks).toHaveBeenCalled()
        })

        it('logs completion when tracks are enqueued', async () => {
            const { debugLog } = require('@lucky/shared/utils')
            debugLog.mockClear()

            const track = createTrack()
            const enriched = [
                {
                    track,
                    score: 0.8,
                    basis: { sources: ['recommendation'] },
                } as any,
            ]

            const queue = createGuildQueue()
            const autoplayContext = {
                queue,
                currentTrack: createTrack(),
                excludedUrls: new Set(),
                excludedKeys: new Set(),
                autoplayMode: 'similar' as const,
            } as any
            await enqueueAndFinalize(
                autoplayContext,
                enriched,
                new Map(),
                null,
                {
                    recommendation: 1,
                    seedSimilar: 0,
                    lastfm: 0,
                    genre: 0,
                    fallback: 0,
                },
                Date.now(),
            )

            expect(debugLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('Autoplay pass complete'),
                }),
            )
        })
    })

    describe('splitSpotifyBudget', () => {
        const { splitSpotifyBudget } = require('./replenisher')

        it('keeps one search per seed for the recommendation collector', () => {
            const ctx = { spotifySearchBudget: { remaining: 3 } }
            const { early } = splitSpotifyBudget(ctx, 2)
            expect(early.remaining).toBe(1)
            expect(ctx.spotifySearchBudget.remaining).toBe(3)
        })

        it('charges what the early searches spent to the shared budget once', () => {
            const ctx = { spotifySearchBudget: { remaining: 3 } }
            const { early, settle } = splitSpotifyBudget(ctx, 1)
            early.remaining -= 1
            ctx.spotifySearchBudget.remaining -= 1 // the recommendation search
            settle()
            settle()
            expect(ctx.spotifySearchBudget.remaining).toBe(1)
        })

        it('grants nothing when the seeds take the whole budget', () => {
            const ctx = { spotifySearchBudget: { remaining: 2 } }
            expect(splitSpotifyBudget(ctx, 5).early.remaining).toBe(0)
        })
    })
})
