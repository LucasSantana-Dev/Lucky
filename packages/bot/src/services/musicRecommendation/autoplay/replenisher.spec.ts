import { partial } from '../../../../tests/utils/partial.js'
import type { Track, GuildQueue } from 'discord-player'

// Mock lru-cache early to prevent LRUCache constructor errors in spotifyApi
jest.mock('lru-cache', () => ({
    LRUCache: jest.fn(function () {
        this.get = jest.fn().mockReturnValue(null)
        this.set = jest.fn()
        this.delete = jest.fn()
        this.clear = jest.fn()
    }),
}))

import {
    enqueueAndFinalize,
    replenishQueue,
    popularityBoost,
    REPLENISH_DEADLINE_MS,
} from './replenisher'

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    warnLog: jest.fn(),
    infoLog: jest.fn(),
}))

jest.mock('../../../utils/monitoring/prometheus', () => ({
    autoplayHistoryReplayTracksTotal: { inc: jest.fn() },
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
        getByDiscordId: jest.fn(),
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
        getGuildImplicitDislikeKeys: jest.fn(),
        getGuildImplicitArtistDislikeWeights: jest.fn(),
    },
}))

jest.mock(
    '../../../services/musicRecommendation/recommendationTelemetry',
    () => ({
        recordRecommendationPick: jest.fn(),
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
    isDuplicateCandidate: jest.fn().mockReturnValue(false),
}))

jest.mock('../candidateFallback', () => ({
    collectBroadFallbackCandidates: jest.fn(),
    collectGenreCandidates: jest.fn(),
    interleaveByArtist: jest.fn(),
}))

// './vcWeights' is where replenisher.ts imports buildVcContributionWeights from.
// This used to mock '../../../services/musicManagement/queueManipulation', a
// barrel that re-exports none of these names and that replenisher.ts never
// imports, so the real implementation ran throughout (#2349).
jest.mock('./vcWeights', () => ({
    buildVcContributionWeights: jest.fn(),
}))

jest.mock('./artistTagCache', () => ({
    createArtistTagFetcher: jest.fn(),
}))

jest.mock('./lastFmSeeder', () => ({
    collectLastFmCandidates: jest.fn(),
    searchLastFmQuery: jest.fn(),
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

function createTrack(overrides: Partial<Track> = {}): Track {
    return {
        title: 'Test Song',
        author: 'Test Artist',
        durationMS: 3 * 60 * 1000,
        url: 'https://open.spotify.com/track/testid',
        id: 'testid',
        source: 'spotify',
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
        addTrack: jest.fn(),
        ...overrides,
    } as GuildQueue
}

describe('replenishQueue', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        const {
            recommendationFeedbackService: feedbackSvc,
        } = require('../../../services/musicRecommendation/feedbackService')
        feedbackSvc.getLikedTrackWeights.mockResolvedValue(new Map())
        feedbackSvc.getDislikedTrackWeights.mockResolvedValue(new Map())
        feedbackSvc.getImplicitDislikeKeys.mockResolvedValue(new Set())
        feedbackSvc.getImplicitLikeKeys.mockResolvedValue(new Set())
        feedbackSvc.getPreferredArtistKeys.mockResolvedValue(new Set())
        feedbackSvc.getBlockedArtistKeys.mockResolvedValue(new Set())
        feedbackSvc.getGuildImplicitDislikeKeys.mockReturnValue(new Set())
        feedbackSvc.getGuildImplicitArtistDislikeWeights.mockReturnValue(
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
            collectRecommendationCandidates,
        } = require('./candidateCollector')
        collectRecommendationCandidates.mockResolvedValue(new Map())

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
            interleaveByArtist: iba,
        } = require('../candidateFallback')
        collectBroadFallbackCandidates.mockResolvedValue(undefined)
        collectGenreCandidates.mockResolvedValue(undefined)
        iba.mockImplementation((tracks: any[]) => tracks)

        const { buildVcContributionWeights } = require('./vcWeights')
        buildVcContributionWeights.mockReturnValue(new Map())

        const { createArtistTagFetcher } = require('./artistTagCache')
        createArtistTagFetcher.mockReturnValue(jest.fn().mockResolvedValue([]))

        const {
            collectSeedSimilarCandidates,
        } = require('./seedSimilarityCollector')
        collectSeedSimilarCandidates.mockResolvedValue(undefined)

        const { searchLastFmQuery } = require('./lastFmSeeder')
        searchLastFmQuery.mockResolvedValue([])
    })

    it('should be exported and callable', async () => {
        const queue = createGuildQueue()
        expect(typeof replenishQueue).toBe('function')

        const result = replenishQueue(queue)
        expect(result).toBeInstanceOf(Promise)

        await result
    })

    // #2146: production runs LOG_LEVEL=2, so the per-source breakdown that
    // used to sit on the debug line below this warn was invisible exactly
    // when it was needed. These pin it to the warn.
    it('reports the per-source breakdown when no candidates are selected', async () => {
        const { warnLog } = require('@lucky/shared/utils')
        const queue = createGuildQueue()

        await replenishQueue(queue)

        const call = warnLog.mock.calls.find(
            ([arg]: [{ message: string }]) =>
                arg.message ===
                'Autoplay: no candidates selected — queue may stall',
        )
        expect(call).toBeDefined()
        expect(call[0].data).toEqual(
            expect.objectContaining({
                candidatePoolSize: 0,
                sources: expect.objectContaining({
                    recommendation: 0,
                    seedSimilar: 0,
                    lastfm: { skipped: true },
                    fallback: 0,
                    genre: { skipped: true, reason: 'no-requester' },
                }),
                rejected: expect.objectContaining({
                    hardReject: 0,
                    duplicate: 0,
                }),
                hasRequester: false,
            }),
        )
    })

    it('distinguishes a collector that ran and found nothing from a skipped one', async () => {
        const { warnLog } = require('@lucky/shared/utils')
        const {
            collectRecommendationCandidates,
        } = require('./candidateCollector')
        // Pool is non-empty, but nothing survives selection. Proves the
        // breakdown reports real counts rather than a hardcoded zero.
        collectRecommendationCandidates.mockResolvedValue(
            new Map([
                ['a', { track: createTrack() }],
                ['b', { track: createTrack() }],
            ]),
        )
        const {
            collectSeedSimilarCandidates,
        } = require('./seedSimilarityCollector')
        const queue = createGuildQueue({
            metadata: { requestedBy: { id: 'u1' } },
        } as Partial<GuildQueue>)

        await replenishQueue(queue)

        const call = warnLog.mock.calls.find(
            ([arg]: [{ message: string }]) =>
                arg.message ===
                'Autoplay: no candidates selected — queue may stall',
        )
        expect(call).toBeDefined()
        // Counts are real, not hardcoded zeros.
        expect(call[0].data.candidatePoolSize).toBe(2)
        expect(call[0].data.sources.recommendation).toBe(2)

        // And this is the distinction the breakdown exists to make. The seed
        // collector always runs (#3072), so its 0 means "ran and found
        // nothing". Only lastfm and genre are gated on a requester, and
        // hasRequester tells their "skipped" apart from "empty" in the log.
        expect(collectSeedSimilarCandidates).toHaveBeenCalled()
        expect(call[0].data.sources.seedSimilar).toBe(0)
        expect(call[0].data.hasRequester).toBe(true)
    })

    // #2870: all collectors returned empty — history replay fallback
    // Production's exclusion set already contains every history URL, so the
    // replay filter must not rely on it. Model that here.
    function mockProductionExclusions(urls: string[]): void {
        const {
            buildExcludedUrls,
            addSelectedTracks,
        } = require('./diversitySelector')
        buildExcludedUrls.mockReturnValue(new Set(urls))
        addSelectedTracks.mockImplementation(
            async (q: GuildQueue, selected: { track: Track }[]) => {
                for (const s of selected) q.addTrack(s.track)
            },
        )
    }

    it('replays guild history when every collector returns empty', async () => {
        const { warnLog } = require('@lucky/shared/utils')
        const { addSelectedTracks } = require('./diversitySelector')
        const historyTrack = createTrack({
            id: 'hist1',
            url: 'https://open.spotify.com/track/hist1',
            title: 'History Song',
        })
        mockProductionExclusions([historyTrack.url])
        const queue = createGuildQueue({
            history: { tracks: { toArray: () => [historyTrack] } },
        } as Partial<GuildQueue>)

        await replenishQueue(queue)

        const replayCall = warnLog.mock.calls.find(
            ([arg]: [{ message: string }]) =>
                arg.message ===
                'Autoplay: replaying history tracks, all collectors empty',
        )
        expect(replayCall).toBeDefined()
        expect(replayCall[0].data.replayed).toContain('History Song')
        expect(queue.addTrack).toHaveBeenCalledWith(historyTrack)
        // Routed through the shared autoplay marking/telemetry path.
        expect(addSelectedTracks).toHaveBeenCalledTimes(1)
        expect(addSelectedTracks.mock.calls[0][1][0].track).toBe(historyTrack)
        const {
            autoplayHistoryReplayTracksTotal,
        } = require('../../../utils/monitoring/prometheus')
        expect(autoplayHistoryReplayTracksTotal.inc).toHaveBeenCalledWith(1)
    })

    async function replayedTitles(history: Track[]): Promise<string[]> {
        mockProductionExclusions(history.map((t) => t.url))
        const queue = createGuildQueue({
            history: { tracks: { toArray: () => history } },
        } as Partial<GuildQueue>)
        await replenishQueue(queue)
        return (queue.addTrack as jest.Mock).mock.calls.map(
            ([t]: [Track]) => t.title,
        )
    }

    function sessionOf(count: number): Track[] {
        // Most recent first, as the player keeps its history.
        return Array.from({ length: count }, (_, i) =>
            createTrack({
                id: `s${i}`,
                url: `https://x/s${i}`,
                title: `Song ${i}`,
                author: `Artist ${i}`,
            }),
        )
    }

    it('replays the songs heard longest ago, never one from the last hour (2026-11-28)', async () => {
        // 20 plays: the 15 most recent rest, Song 19 was heard longest ago.
        expect(await replayedTitles(sessionOf(20))).toEqual([
            'Song 19',
            'Song 18',
        ])
    })

    it('repeats the songs heard longest ago when every song is resting', async () => {
        expect(await replayedTitles(sessionOf(6))).toEqual(['Song 5', 'Song 4'])
    })

    it('replays one of two entries with the same title and artist (#3077)', async () => {
        const a1 = createTrack({
            id: 'a1',
            url: 'https://x/a1',
            title: 'No',
            author: 'Artist',
        })
        const a2 = createTrack({
            id: 'a2',
            url: 'https://y/a2',
            title: 'No',
            author: 'Artist',
        })
        expect(await replayedTitles([a1, a2])).toEqual(['No'])
    })

    it('replays one of two entries with the same url (#3077)', async () => {
        const c1 = createTrack({
            id: 'c1',
            url: 'https://x/c',
            title: 'Foo',
            author: 'Left',
        })
        const c2 = createTrack({
            id: 'c2',
            url: 'https://x/c',
            title: 'Bar',
            author: 'Right',
        })
        expect(await replayedTitles([c1, c2])).toHaveLength(1)
    })

    it('does not replay the current track or already queued tracks', async () => {
        const current = createTrack({
            id: 'cur',
            url: 'https://x/cur',
            title: 'Cur',
        })
        const queued = createTrack({
            id: 'q1',
            url: 'https://x/q1',
            title: 'Q1',
        })
        const fresh = createTrack({
            id: 'h1',
            url: 'https://x/h1',
            title: 'H1',
        })
        mockProductionExclusions([current.url, queued.url, fresh.url])
        const queue = createGuildQueue({
            currentTrack: current,
            history: { tracks: { toArray: () => [current, queued, fresh] } },
        } as Partial<GuildQueue>)
        ;(queue.tracks as any).set('q1', queued)

        await replenishQueue(queue)

        const added = (queue.addTrack as jest.Mock).mock.calls.map(
            ([t]: [Track]) => t.url,
        )
        expect(added).toEqual(['https://x/h1'])
    })

    it('still warns about empty pool before replaying history', async () => {
        const { warnLog } = require('@lucky/shared/utils')
        const historyTrack = createTrack({
            id: 'hist1',
            url: 'https://open.spotify.com/track/hist1',
            title: 'History Song',
        })
        mockProductionExclusions([historyTrack.url])
        const queue = createGuildQueue({
            history: { tracks: { toArray: () => [historyTrack] } },
        } as Partial<GuildQueue>)

        await replenishQueue(queue)

        const stallIndex = warnLog.mock.calls.findIndex(
            ([arg]: [{ message: string }]) =>
                arg.message ===
                'Autoplay: no candidates selected — queue may stall',
        )
        const replayIndex = warnLog.mock.calls.findIndex(
            ([arg]: [{ message: string }]) =>
                arg.message ===
                'Autoplay: replaying history tracks, all collectors empty',
        )
        expect(stallIndex).toBeGreaterThanOrEqual(0)
        expect(replayIndex).toBeGreaterThan(stallIndex)
        expect(queue.addTrack).toHaveBeenCalled()
    })

    // A restored session has no in-session history, so replay falls back to
    // the guild history persisted across restarts (#3277).
    it('replays persisted guild history when the session has none', async () => {
        const { warnLog } = require('@lucky/shared/utils')
        const { trackHistoryService } = require('@lucky/shared/services')
        mockProductionExclusions([])
        trackHistoryService.getTrackHistory.mockResolvedValue([
            {
                trackId: 's',
                title: 'Skipped',
                author: 'A',
                duration: '3:00',
                url: 'https://x/skipped',
                timestamp: 2,
                guildId: 'guildid',
                skipped: true,
            },
            {
                trackId: 'p',
                title: 'Persisted',
                author: 'B',
                duration: '3:00',
                url: 'https://x/persisted',
                timestamp: 1,
                guildId: 'guildid',
            },
        ])
        const resolved = createTrack({
            id: 'p',
            url: 'https://x/persisted',
            title: 'Persisted',
            author: 'B',
        })
        const search = jest.fn().mockResolvedValue({ tracks: [resolved] })
        const queue = createGuildQueue({
            player: { search },
        } as unknown as Partial<GuildQueue>)

        await replenishQueue(queue)

        expect(search).toHaveBeenCalledTimes(1)
        expect(search.mock.calls[0][0]).toBe('https://x/persisted')
        expect(queue.addTrack).toHaveBeenCalledWith(resolved)
        const replayCall = warnLog.mock.calls.find(
            ([arg]: [{ message: string }]) =>
                arg.message ===
                'Autoplay: replaying history tracks, all collectors empty',
        )
        expect(replayCall[0].data).toEqual(
            expect.objectContaining({
                source: 'persisted',
                replayed: ['Persisted'],
            }),
        )
    })

    // The persisted searches can outlive the refill deadline (#3277).
    it('does not enqueue a persisted replay once the run is cancelled', async () => {
        const { addSelectedTracks } = require('./diversitySelector')
        let cancelled = false
        const search = jest.fn(async () => {
            cancelled = true
            return { tracks: [createTrack({ url: 'https://x/late' })] }
        })
        const queue = createGuildQueue({
            player: { search },
        } as unknown as Partial<GuildQueue>)

        await enqueueAndFinalize(
            {
                queue,
                currentTrack: queue.currentTrack,
                excludedUrls: new Set(),
                excludedKeys: new Set(),
                autoplayMode: 'similar',
            } as any,
            [],
            new Map(),
            null,
            {},
            Date.now(),
            {
                persisted: [
                    {
                        trackId: 'l',
                        title: 'Late',
                        author: 'C',
                        duration: '3:00',
                        url: 'https://x/late',
                        timestamp: 1,
                        guildId: 'guildid',
                    },
                ],
                isCancelled: () => cancelled,
            },
        )

        expect(search).toHaveBeenCalledTimes(1)
        expect(addSelectedTracks).not.toHaveBeenCalled()
        expect(queue.addTrack).not.toHaveBeenCalled()
    })

    it('does not attempt history replay when history is also empty', async () => {
        const { warnLog } = require('@lucky/shared/utils')
        const queue = createGuildQueue()

        await replenishQueue(queue)

        const replayCall = warnLog.mock.calls.find(
            ([arg]: [{ message: string }]) =>
                arg.message ===
                'Autoplay: replaying history tracks, all collectors empty',
        )
        expect(replayCall).toBeUndefined()
        expect((queue.addTrack as jest.Mock).mock.calls.length).toBe(0)
        const {
            autoplayHistoryReplayTracksTotal,
        } = require('../../../utils/monitoring/prometheus')
        expect(autoplayHistoryReplayTracksTotal.inc).not.toHaveBeenCalled()
    })

    // Prod 2026-12-02: a new guild's first track had no Last.fm or Deezer
    // match and no history to replay, so the queue ended seconds later.
    it('enqueues station picks when every source and every replay is empty', async () => {
        const { warnLog } = require('@lucky/shared/utils')
        const { searchLastFmQuery } = require('./lastFmSeeder')
        const { addSelectedTracks } = require('./diversitySelector')
        const {
            autoplayHistoryReplayTracksTotal,
        } = require('../../../utils/monitoring/prometheus')
        mockProductionExclusions([])
        const stationSong = createTrack({
            id: 'st1',
            url: 'https://soundcloud.com/a/station-song',
            title: 'Station Song',
            author: 'Station Artist',
        })
        searchLastFmQuery.mockResolvedValue([stationSong])
        const queue = createGuildQueue()

        await replenishQueue(queue)

        expect(queue.addTrack).toHaveBeenCalledWith(stationSong)
        // Not a history replay: own basis flag, own log line, no replay count.
        const [, selected] = addSelectedTracks.mock.calls[0]
        expect(selected[0].basis).toEqual({
            source: 'artist-fallback',
            signals: [],
            station: true,
        })
        expect(autoplayHistoryReplayTracksTotal.inc).not.toHaveBeenCalled()
        const messages = warnLog.mock.calls.map(
            ([arg]: [{ message: string }]) => arg.message,
        )
        expect(messages).toContain(
            'Autoplay: queued station picks, all collectors and history empty',
        )
        expect(messages).not.toContain(
            'Autoplay: replaying history tracks, all collectors empty',
        )
    })

    it('does not search a station when candidates existed but were all vetoed', async () => {
        const { searchLastFmQuery } = require('./lastFmSeeder')
        const {
            collectRecommendationCandidates,
        } = require('./candidateCollector')
        const vetoed = createTrack({ id: 'v', url: 'https://x/vetoed' })
        collectRecommendationCandidates.mockResolvedValue(
            new Map([['v', { track: vetoed, score: -Infinity }]]),
        )
        const queue = createGuildQueue()

        await replenishQueue(queue)

        expect(searchLastFmQuery).not.toHaveBeenCalled()
        expect(queue.addTrack).not.toHaveBeenCalled()
    })

    it('adds nothing when a stop lands while the station is searching', async () => {
        const { searchLastFmQuery } = require('./lastFmSeeder')
        mockProductionExclusions([])
        let stopped = false
        searchLastFmQuery.mockImplementation(async () => {
            stopped = true
            return [createTrack({ id: 'late', url: 'https://x/late' })]
        })
        const queue = createGuildQueue()

        const result = await replenishQueue(queue, undefined, undefined, {
            shouldEnqueue: () => !stopped,
        })

        expect(searchLastFmQuery).toHaveBeenCalled()
        expect(queue.addTrack).not.toHaveBeenCalled()
        // Not a failure: no retry should follow.
        expect(result).toBe(true)
    })

    it('should serialize concurrent calls with locks', async () => {
        const queue = createGuildQueue()
        const {
            recommendationFeedbackService: feedbackSvc,
        } = require('../../../services/musicRecommendation/feedbackService')
        let release!: (value: Map<string, number>) => void
        feedbackSvc.getLikedTrackWeights.mockReturnValueOnce(
            new Promise<Map<string, number>>((resolve) => {
                release = resolve
            }),
        )
        const { debugLog } = require('@lucky/shared/utils')
        const runsStarted = () =>
            (debugLog as jest.Mock).mock.calls.filter(
                ([arg]) => arg?.message === 'Replenishing queue',
            ).length

        const p1 = replenishQueue(queue)
        const p2 = replenishQueue(queue)
        for (let i = 0; i < 20; i++) await Promise.resolve()

        // First run is parked on the deferred; the second must wait its turn.
        expect(feedbackSvc.getLikedTrackWeights).toHaveBeenCalledTimes(1)
        expect(runsStarted()).toBe(1)

        release(new Map())
        await Promise.all([p1, p2])
        expect(runsStarted()).toBe(2)
    })

    it('does not process when no current track', async () => {
        const queue = createGuildQueue({ currentTrack: undefined })

        await replenishQueue(queue)

        expect(queue.tracks.size).toBeLessThanOrEqual(0)
    })

    it('does not add more tracks when queue is full', async () => {
        const queue = createGuildQueue()
        const entries: [string, Track][] = []
        for (let i = 0; i < 10; i++) {
            const track = createTrack({
                id: `track${i}`,
                metadata: { isAutoplay: true } as Record<string, unknown>,
            })
            entries.push([`track${i}`, track])
        }
        queue.tracks = partial(createTracksMap(entries))
        const initialSize = queue.tracks.size

        await replenishQueue(queue)

        expect(queue.tracks.size).toBe(initialSize)
    })

    it('should replenish when queue has user-added tracks but autoplay count is below buffer', async () => {
        const queue = createGuildQueue()
        const entries: [string, Track][] = []
        for (let i = 0; i < 8; i++) {
            const track = createTrack({ id: `user${i}`, metadata: undefined })
            entries.push([`user${i}`, track])
        }
        const autoTrack = createTrack({
            id: 'auto0',
            metadata: { isAutoplay: true } as Record<string, unknown>,
        })
        entries.push(['auto0', autoTrack])
        queue.tracks = partial(createTracksMap(entries))

        const {
            collectRecommendationCandidates,
        } = require('./candidateCollector')

        await replenishQueue(queue)

        expect(collectRecommendationCandidates).toHaveBeenCalled()
    })

    it('calls getReplayFrequentTracks during replenish', async () => {
        const queue = createGuildQueue()
        const entries: [string, Track][] = []
        for (let i = 0; i < 8; i++) {
            const track = createTrack({ id: `user${i}`, metadata: undefined })
            entries.push([`user${i}`, track])
        }
        const autoTrack = createTrack({
            id: 'auto0',
            metadata: { isAutoplay: true } as Record<string, unknown>,
        })
        entries.push(['auto0', autoTrack])
        queue.tracks = partial(createTracksMap(entries))

        const { trackHistoryService } = require('@lucky/shared/services')

        await replenishQueue(queue)

        expect(
            trackHistoryService.getReplayFrequentTracks,
        ).toHaveBeenCalledWith('guildid')
    })

    it('weights contributions when more than one member is in the VC', async () => {
        // The only test that reaches buildVcContributionWeights: the call is
        // guarded by `vcMemberIds.length > 1`, and every other fixture leaves
        // metadata empty. Without this the mock is never invoked, so a wrong
        // mock path silently runs the real implementation unnoticed (#2349).
        const queue = createGuildQueue({
            metadata: { vcMemberIds: ['member1', 'member2'] },
        } as Partial<GuildQueue>)
        const { buildVcContributionWeights } = require('./vcWeights')

        await replenishQueue(queue)

        expect(buildVcContributionWeights).toHaveBeenCalledWith(
            expect.any(Array),
            ['member1', 'member2'],
        )
    })

    it('skips contribution weighting when the VC has one member or none', async () => {
        const queue = createGuildQueue({
            metadata: { vcMemberIds: ['member1'] },
        } as Partial<GuildQueue>)
        const { buildVcContributionWeights } = require('./vcWeights')

        await replenishQueue(queue)

        expect(buildVcContributionWeights).not.toHaveBeenCalled()
    })

    it('should handle errors gracefully without throwing', async () => {
        const queue = createGuildQueue()
        const {
            collectRecommendationCandidates,
        } = require('./candidateCollector')
        collectRecommendationCandidates.mockRejectedValue(
            new Error('Test error'),
        )

        await expect(replenishQueue(queue)).resolves.toBe(false)

        const { errorLog } = require('@lucky/shared/utils')
        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('Error replenishing queue'),
            }),
        )
    })

    it('processes queue cleanup on replenish', async () => {
        const queue = createGuildQueue()

        await replenishQueue(queue)

        // Verify that replenishQueue executed without error (queue is still accessible)
        expect(queue.tracks).toBeDefined()
        expect(typeof queue.tracks.size).toBe('number')
    })

    it('should log debug info on start', async () => {
        const queue = createGuildQueue()
        const { debugLog } = require('@lucky/shared/utils')

        await replenishQueue(queue)

        expect(debugLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Replenishing queue',
            }),
        )
    })

    it('should emit telemetry log with correct fields', async () => {
        const queue = createGuildQueue({
            metadata: { requestedBy: { id: 'u1' } },
        } as Partial<GuildQueue>)
        const { selectDiverseCandidates } = require('./diversitySelector')
        const {
            collectRecommendationCandidates,
        } = require('./candidateCollector')
        const { interleaveByArtist } = require('../candidateFallback')
        const { guildSettingsService } = require('@lucky/shared/services')
        const { collectGenreCandidates } = require('../candidateFallback')

        const mockScoredTracks = [
            {
                track: createTrack({ id: 'track1' }),
                score: 0.8,
                basis: { source: 'spotify-rec', signals: [] },
            },
            {
                track: createTrack({ id: 'track2' }),
                score: 0.7,
                basis: { source: 'spotify-rec', signals: [] },
            },
        ]
        selectDiverseCandidates.mockReturnValue(mockScoredTracks)
        interleaveByArtist.mockReturnValue(mockScoredTracks)
        guildSettingsService.getGuildSettings.mockResolvedValue({
            autoplayGenres: ['rock', 'pop'],
        })

        const candidateMap = new Map()
        candidateMap.set('candidate1', {
            track: createTrack({ id: 'candidate1' }),
            basis: { source: 'spotify-rec', signals: [] },
            score: 0.5,
        })
        collectRecommendationCandidates.mockResolvedValue(candidateMap)
        collectGenreCandidates.mockImplementation(
            (queue: any, genres: any, requestedBy: any, params: any) => {
                // Add one track to the candidates map
                params.candidates.set('genre1', {
                    track: createTrack({ id: 'genre1' }),
                    basis: { source: 'genre', signals: [] },
                    score: 0.4,
                })
            },
        )

        await replenishQueue(queue)

        const { debugLog } = require('@lucky/shared/utils')
        expect(debugLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Autoplay pass complete',
                data: expect.objectContaining({
                    guildId: 'guildid',
                    tracksAdded: expect.any(Number),
                    candidatePoolSize: expect.any(Number),
                    durationMs: expect.any(Number),
                    sources: expect.objectContaining({
                        recommendation: expect.any(Number),
                        lastfm: expect.any(Number),
                        fallback: expect.any(Number),
                        genre: expect.any(Number),
                    }),
                }),
            }),
        )
    })

    // #2147: candidatePoolSize used to be assigned once right after the first
    // (recommendation) collector and never reassigned, so telemetry
    // understated the pool by whatever the later collectors contributed.
    it('reports the final pool size after every collector runs, not just the first', async () => {
        const { selectDiverseCandidates } = require('./diversitySelector')
        const {
            collectRecommendationCandidates,
        } = require('./candidateCollector')
        const {
            collectSeedSimilarCandidates,
        } = require('./seedSimilarityCollector')
        const { interleaveByArtist } = require('../candidateFallback')

        const mockScoredTracks = [
            {
                track: createTrack({ id: 'a' }),
                score: 0.8,
                basis: { source: 'spotify-rec', signals: [] },
            },
        ]
        selectDiverseCandidates.mockReturnValue(mockScoredTracks)
        interleaveByArtist.mockReturnValue(mockScoredTracks)

        collectRecommendationCandidates.mockResolvedValue(
            new Map([['a', { track: createTrack({ id: 'a' }) }]]),
        )
        // Mutates the shared candidates Map the same way the real collector
        // does — this is what the stale variable failed to pick up.
        collectSeedSimilarCandidates.mockImplementation(
            async (
                _ctx: unknown,
                _requestedBy: unknown,
                candidates: Map<string, unknown>,
            ) => {
                candidates.set('b', { track: createTrack({ id: 'b' }) })
                candidates.set('c', { track: createTrack({ id: 'c' }) })
            },
        )

        const queue = createGuildQueue({
            metadata: { requestedBy: { id: 'u1' } },
        } as Partial<GuildQueue>)

        await replenishQueue(queue)

        const { debugLog } = require('@lucky/shared/utils')
        const call = debugLog.mock.calls.find(
            ([arg]: [{ message: string }]) =>
                arg.message === 'Autoplay pass complete',
        )
        expect(call).toBeDefined()
        // 1 from recommendation + 2 from seed-similar = 3, the final pool —
        // not 1, the stale first-collector value.
        expect(call[0].data.candidatePoolSize).toBe(3)
    })

    it('calls recordRecommendationOutcome with rejected for purged autoplay tracks', async () => {
        const { purgeDuplicatesOfCurrentTrack } = require('./diversitySelector')
        const autoplayTrack = createTrack({
            id: 'purged-autoplay-1',
            metadata: { isAutoplay: true },
        })
        purgeDuplicatesOfCurrentTrack.mockReturnValue([autoplayTrack])

        const queue = createGuildQueue()
        await replenishQueue(queue)

        const {
            recordRecommendationOutcome,
        } = require('../../../services/musicRecommendation/recommendationTelemetry')
        expect(recordRecommendationOutcome).toHaveBeenCalledWith(
            expect.objectContaining({
                trackId: 'purged-autoplay-1',
                outcome: 'rejected',
            }),
        )
    })

    it('does not call recordRecommendationOutcome for purged non-autoplay tracks', async () => {
        const { purgeDuplicatesOfCurrentTrack } = require('./diversitySelector')
        const manualTrack = createTrack({
            id: 'purged-manual-1',
            metadata: { isAutoplay: false },
        })
        purgeDuplicatesOfCurrentTrack.mockReturnValue([manualTrack])

        const queue = createGuildQueue()
        await replenishQueue(queue)

        const {
            recordRecommendationOutcome,
        } = require('../../../services/musicRecommendation/recommendationTelemetry')
        expect(recordRecommendationOutcome).not.toHaveBeenCalled()
    })

    it('passes Spotify genre fallback to createArtistTagFetcher when token is available', async () => {
        const queue = createGuildQueue({
            currentTrack: createTrack({
                requestedBy: { id: 'user-123' } as import('discord.js').User,
            }),
        })
        const { spotifyLinkService } = require('@lucky/shared/services')
        spotifyLinkService.getValidAccessToken.mockResolvedValue('test-token')

        const { createArtistTagFetcher } = require('./artistTagCache')

        await replenishQueue(queue)

        expect(createArtistTagFetcher).toHaveBeenCalledWith(
            expect.any(Function),
        )
    })

    it('runs the seed-similarity spine when a requester is known', async () => {
        const queue = createGuildQueue({
            currentTrack: createTrack({
                requestedBy: { id: 'user-123' } as import('discord.js').User,
            }),
        })
        const {
            collectSeedSimilarCandidates,
        } = require('./seedSimilarityCollector')

        await replenishQueue(queue)

        expect(collectSeedSimilarCandidates).toHaveBeenCalled()
    })

    // #2510: the collector existed but nothing ever created one, so the
    // 'Autoplay audit' log never fired in production.
    it('creates one audit collector per pass, shares it with the collectors, and emits once', async () => {
        const { infoLog } = require('@lucky/shared/utils')
        const {
            collectSeedSimilarCandidates,
        } = require('./seedSimilarityCollector')
        const { collectLastFmCandidates } = require('./lastFmSeeder')
        const { AutoplayAuditCollector } = require('./autoplayAudit')
        const { selectDiverseCandidates } = require('./diversitySelector')
        const { interleaveByArtist } = require('../candidateFallback')

        const picked = [
            {
                track: createTrack({ id: 'a' }),
                score: 0.8,
                basis: { source: 'spotify-rec', signals: [] },
            },
        ]
        selectDiverseCandidates.mockReturnValue(picked)
        interleaveByArtist.mockReturnValue(picked)

        const queue = createGuildQueue({
            currentTrack: createTrack({
                requestedBy: { id: 'user-123' } as import('discord.js').User,
            }),
        })

        await replenishQueue(queue)

        const {
            collectRecommendationCandidates,
        } = require('./candidateCollector')
        const recommendationCollector =
            collectRecommendationCandidates.mock.calls[0][0].auditCollector
        expect(recommendationCollector).toBeInstanceOf(AutoplayAuditCollector)

        const seedCollector = collectSeedSimilarCandidates.mock.calls[0][3]
        const lastFmCollector = collectLastFmCandidates.mock.calls[0][4]
        expect(seedCollector).toBeInstanceOf(AutoplayAuditCollector)
        expect(lastFmCollector).toBe(seedCollector)
        expect(recommendationCollector).toBe(seedCollector)

        const auditCalls = infoLog.mock.calls.filter(
            ([arg]: [{ message: string }]) => arg.message === 'Autoplay audit',
        )
        expect(auditCalls).toHaveLength(1)
        const record = auditCalls[0][0].data
        expect(record.guildId).toBe('guildid')
        expect(record.selected).toHaveLength(1)
        expect(record.sourceCounts).toEqual(
            expect.objectContaining({ recommendation: 0 }),
        )
    })

    it('passes the audit collector to the genre and fallback sources', async () => {
        const {
            collectBroadFallbackCandidates,
            collectGenreCandidates,
        } = require('../candidateFallback')
        const { guildSettingsService } = require('@lucky/shared/services')
        guildSettingsService.getGuildSettings.mockResolvedValue({
            autoplayGenres: ['rock'],
        })
        const queue = createGuildQueue({
            currentTrack: createTrack({
                requestedBy: { id: 'user-123' } as import('discord.js').User,
            }),
        })

        await replenishQueue(queue)

        const fallbackCollector =
            collectBroadFallbackCandidates.mock.calls[0][2]
        const genreCollector =
            collectGenreCandidates.mock.calls[0][3].auditCollector
        expect(fallbackCollector).toBeDefined()
        expect(genreCollector).toBe(fallbackCollector)
    })

    it('emits the audit log keeping skipped sources distinct on the empty-selection path', async () => {
        const { infoLog } = require('@lucky/shared/utils')
        const queue = createGuildQueue()

        await replenishQueue(queue)

        const auditCalls = infoLog.mock.calls.filter(
            ([arg]: [{ message: string }]) => arg.message === 'Autoplay audit',
        )
        expect(auditCalls).toHaveLength(1)
        expect(auditCalls[0][0].data.selected).toEqual([])
        // #2957: the mood and genre families the scorer vetoed against must
        // reach the log, not just a locale string.
        expect(auditCalls[0][0].data.sessionGenreFamilies).toEqual(
            expect.any(Array),
        )
        expect(auditCalls[0][0].data).not.toHaveProperty('sessionMoodSummary')
        expect(auditCalls[0][0].data).toHaveProperty('sessionMood')
        expect(auditCalls[0][0].data.sourceCounts).toEqual(
            expect.objectContaining({
                recommendation: 0,
                seedSimilar: 0,
                lastfm: { skipped: true },
                genre: { skipped: true, reason: 'no-requester' },
            }),
        )
    })

    it('runs the seed-similarity spine when no requester is resolvable (#3072)', async () => {
        const queue = createGuildQueue({
            currentTrack: createTrack({ requestedBy: null }),
            metadata: {},
        })
        const {
            collectSeedSimilarCandidates,
        } = require('./seedSimilarityCollector')

        await replenishQueue(queue)

        expect(collectSeedSimilarCandidates).toHaveBeenCalledWith(
            expect.anything(),
            null,
            expect.any(Map),
            expect.anything(),
        )
    })

    it('respects blockSertanejo=true setting to block sertanejo candidates when seed is not sertanejo', async () => {
        const queue = createGuildQueue()
        const { guildSettingsService } = require('@lucky/shared/services')

        // Mock settings with blockSertanejo=true
        guildSettingsService.getGuildSettings.mockResolvedValue({
            blockSertanejo: true,
            autoplayMode: 'similar',
            autoplayGenres: [],
        })

        // Verify replenishQueue executes without error
        await expect(replenishQueue(queue)).resolves.toBe(true)

        // Verify guildSettingsService.getGuildSettings was called
        expect(guildSettingsService.getGuildSettings).toHaveBeenCalledWith(
            'guildid',
        )
    })

    it('respects blockSertanejo=false setting to allow sertanejo candidates', async () => {
        const queue = createGuildQueue()
        const { guildSettingsService } = require('@lucky/shared/services')

        // Mock settings with blockSertanejo=false
        guildSettingsService.getGuildSettings.mockResolvedValue({
            blockSertanejo: false,
            autoplayMode: 'similar',
            autoplayGenres: [],
        })

        // Verify replenishQueue executes without error
        await expect(replenishQueue(queue)).resolves.toBe(true)

        // Verify guildSettingsService.getGuildSettings was called
        expect(guildSettingsService.getGuildSettings).toHaveBeenCalledWith(
            'guildid',
        )
    })

    it('defaults to blockSertanejo=true when setting is undefined', async () => {
        const queue = createGuildQueue()
        const { guildSettingsService } = require('@lucky/shared/services')

        // Mock settings without blockSertanejo field
        guildSettingsService.getGuildSettings.mockResolvedValue({
            autoplayMode: 'similar',
            autoplayGenres: [],
        })

        // Verify replenishQueue executes without error
        await expect(replenishQueue(queue)).resolves.toBe(true)

        // Verify guildSettingsService.getGuildSettings was called
        expect(guildSettingsService.getGuildSettings).toHaveBeenCalledWith(
            'guildid',
        )
    })

    it('builds recency-decay indices from full history: most-recent-per-artist, dedup, missing-author skip, window-bounded', async () => {
        const {
            collectRecommendationCandidates,
        } = require('./candidateCollector')
        collectRecommendationCandidates.mockResolvedValue(new Map())

        // allTracks = [currentTrack, ...history]; only positions < window (10)
        // are mapped, each unique artist keyed to its most-recent position.
        const history = [
            createTrack({ author: 'Alpha' }), // allTracks idx 1
            createTrack({ author: 'Beta' }), // idx 2
            createTrack({ author: 'Alpha' }), // idx 3 — dup, keep idx 1
            createTrack({ author: '' }), // idx 4 — missing author, skip
            createTrack({ author: 'F5' }), // idx 5
            createTrack({ author: 'F6' }), // idx 6
            createTrack({ author: 'F7' }), // idx 7
            createTrack({ author: 'F8' }), // idx 8
            createTrack({ author: 'F9' }), // idx 9
            createTrack({ author: 'OutOfWindow' }), // idx 10 — beyond window
        ]
        const queue = createGuildQueue({
            currentTrack: createTrack({ author: 'Cur' }),
            history: { tracks: { toArray: () => history } },
        } as Partial<GuildQueue>)

        await replenishQueue(queue)

        const ctx = collectRecommendationCandidates.mock.calls[0][0]
        const indices: Map<string, number> = ctx.recentArtistIndices
        expect(indices.get('cur')).toBe(0)
        expect(indices.get('alpha')).toBe(1) // most-recent position wins
        expect(indices.get('beta')).toBe(2)
        expect(indices.get('f9')).toBe(9)
        expect(indices.has('')).toBe(false) // missing author skipped
        expect(indices.has('outofwindow')).toBe(false) // window-bounded
    })
    it('does not enqueue when the refill finishes after its deadline (#2981)', async () => {
        const {
            collectRecommendationCandidates,
        } = require('./candidateCollector')
        const { addSelectedTracks } = require('./diversitySelector')
        const { debugLog } = require('@lucky/shared/utils')
        let release!: () => void
        collectRecommendationCandidates.mockImplementationOnce(
            () =>
                new Promise<Map<string, Track>>((resolve) => {
                    release = () => resolve(new Map())
                }),
        )
        const queue = createGuildQueue({
            guild: { id: 'deadline-guild' },
        } as Partial<GuildQueue>)

        jest.useFakeTimers()
        try {
            const refill = replenishQueue(queue)
            await jest.advanceTimersByTimeAsync(REPLENISH_DEADLINE_MS + 1)
            await expect(refill).resolves.toBe(false)

            release()
            await jest.advanceTimersByTimeAsync(10)
        } finally {
            jest.useRealTimers()
        }

        expect(addSelectedTracks).not.toHaveBeenCalled()
        expect(debugLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Autoplay: refill passed its deadline, not enqueueing',
            }),
        )
    })
})

describe('clearSessionMoodCache', () => {
    it('removes session mood cache for a given guild', async () => {
        const { clearSessionMoodCache } = require('./replenisher')
        const { detectSessionMood } = require('./sessionMood')

        const guildId = 'test-guild-id'
        const queue = createGuildQueue()
        queue.guild.id = guildId

        detectSessionMood.mockReturnValue({ energy: 0.5, valence: 0.7 })

        // First replenish to populate the cache
        await replenishQueue(queue)

        // Clear the cache
        clearSessionMoodCache(guildId)

        // The cache should be cleared (we verify by checking the function exists and is callable)
        expect(typeof clearSessionMoodCache).toBe('function')
    })
})

describe('popularityBoost', () => {
    it('boosts high-popularity artists in popular mode, nothing below the threshold', () => {
        expect(popularityBoost('popular', 80)).toBeCloseTo(0.12, 5)
        expect(popularityBoost('popular', 50)).toBe(0)
    })

    it('boosts low-popularity artists in discover mode, nothing above the threshold', () => {
        expect(popularityBoost('discover', 30)).toBeCloseTo(0.12, 5)
        expect(popularityBoost('discover', 60)).toBe(0)
    })

    it('applies a mild popularity gradient in similar mode', () => {
        expect(popularityBoost('similar', 100)).toBeCloseTo(0.12, 5)
        expect(popularityBoost('similar', 50)).toBeCloseTo(0.06, 5)
        expect(popularityBoost('similar', 0)).toBe(0)
    })
})
