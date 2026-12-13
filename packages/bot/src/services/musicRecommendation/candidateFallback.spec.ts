import { partial } from '../../../tests/utils/partial.js'
import { asFixture } from '../../../tests/utils/services/serviceFixtures.js'
import type { GuildQueue, Track } from 'discord-player'
import type { ScoredTrack } from './autoplay/candidateCollector'
import type { AutoplayContext } from './autoplay/autoplayContext'

const getArtistGenresMock = jest.fn()
const getValidAccessTokenMock = jest.fn()
const getTagTopTracksMock = jest.fn()
const searchLastFmQueryMock = jest.fn()
const claimSpotifySearchMock = jest.fn<
    boolean,
    [budget?: { remaining: number }]
>()
const recordSpotifySearchResultMock = jest.fn()
const shouldIncludeCandidateMock = jest.fn()
const upsertScoredCandidateMock = jest.fn()
const calculateRecommendationScoreMock = jest.fn()
const cleanSearchQueryMock = jest.fn()
const cleanAuthorMock = jest.fn()
const normalizeTrackKeyMock = jest.fn()
const calculateGenreFamilyPenaltyMock = jest.fn()
const artistTagFetcherMock = jest.fn()
const createArtistTagFetcherMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    warnLog: jest.fn(),
}))

jest.mock('discord-player', () => ({
    QueryType: { SPOTIFY_SEARCH: 'spotify_search', AUTO: 'auto' },
}))

jest.mock('../../spotify/spotifyApi', () => ({
    getArtistGenres: (...args: unknown[]) => getArtistGenresMock(...args),
}))

jest.mock('@lucky/shared/services', () => ({
    spotifyLinkService: {
        getValidAccessToken: (...args: unknown[]) =>
            getValidAccessTokenMock(...args),
    },
}))

jest.mock('../../lastfm', () => ({
    getTagTopTracks: (...args: unknown[]) => getTagTopTracksMock(...args),
}))

jest.mock('./autoplay/lastFmSeeder', () => ({
    searchLastFmQuery: (...args: unknown[]) => searchLastFmQueryMock(...args),
    recordSpotifySearchResult: (...args: unknown[]) =>
        recordSpotifySearchResultMock(...args),
    claimSpotifySearch: (budget?: { remaining: number }) =>
        claimSpotifySearchMock(budget),
    spotifySearchBudgetFor: (ctx: { spotifySearchBudget?: unknown }) =>
        ctx.spotifySearchBudget,
}))

jest.mock('./autoplay/candidateCollector', () => ({
    shouldIncludeCandidate: (...args: unknown[]) =>
        shouldIncludeCandidateMock(...args),
    upsertScoredCandidate: (...args: unknown[]) =>
        upsertScoredCandidateMock(...args),
}))

jest.mock('./autoplay/candidateScorer', () => ({
    calculateRecommendationScore: (...args: unknown[]) =>
        calculateRecommendationScoreMock(...args),
}))

jest.mock('../../utils/music/searchQueryCleaner', () => ({
    cleanSearchQuery: (...args: unknown[]) => cleanSearchQueryMock(...args),
    cleanAuthor: (...args: unknown[]) => cleanAuthorMock(...args),
}))

jest.mock('../../utils/music/trackNormalization', () => ({
    // The real helper, so the fallback's artist gate is tested as it runs.
    primaryArtistKey: (author: string) =>
        jest
            .requireActual<
                typeof import('../../utils/music/trackNormalization')
            >('../../utils/music/trackNormalization')
            .primaryArtistKey(author),
    normalizeTrackKey: (...args: unknown[]) => normalizeTrackKeyMock(...args),
    calculateGenreFamilyPenalty: (...args: unknown[]) =>
        calculateGenreFamilyPenaltyMock(...args),
}))

jest.mock('./autoplay/artistTagCache', () => ({
    createArtistTagFetcher: (...args: unknown[]) =>
        createArtistTagFetcherMock(...args),
}))

import {
    interleaveByArtist,
    collectBroadFallbackCandidates,
    collectGenreCandidates,
} from './candidateFallback'

function createScoredTrack(
    author: string,
    score = 0.5,
    url = 'https://url',
): ScoredTrack {
    return {
        track: asFixture({
            title: 'Track',
            author,
            url,
            durationMS: 200_000,
        }),
        score,
        basis: asFixture({ source: 'spotify-rec', signals: [] }),
    }
}

function createAutoplayContext(
    overrides: Partial<AutoplayContext> = {},
): AutoplayContext {
    return {
        queue: asFixture({ player: { search: jest.fn() } }),
        excludedUrls: new Set(),
        excludedKeys: new Set(),
        dislikedWeights: new Map(),
        likedWeights: new Map(),
        preferredArtistKeys: new Set(),
        blockedArtistKeys: new Set(),
        currentTrack: asFixture<Track>({
            author: 'Artist',
            title: 'Song',
            url: 'u1',
            durationMS: 200_000,
        }),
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

describe('interleaveByArtist', () => {
    beforeEach(() => {
        cleanAuthorMock.mockImplementation((s: unknown) => s)
    })

    it('returns empty array for empty input and preserves single artist', () => {
        const result = interleaveByArtist([])
        expect(result).toEqual([])

        const singleArtistResult = interleaveByArtist([
            createScoredTrack('Artist A'),
        ])
        expect(singleArtistResult).toHaveLength(1)
    })

    it('interleaves tracks round-robin by artist', () => {
        const a1 = createScoredTrack('Artist A', 0.9, 'u1')
        const a2 = createScoredTrack('Artist A', 0.8, 'u2')
        const b1 = createScoredTrack('Artist B', 0.7, 'u3')
        const b2 = createScoredTrack('Artist B', 0.6, 'u4')
        const result = interleaveByArtist([a1, a2, b1, b2])
        expect(result).toHaveLength(4)
        const authors = result.map((t) => t.track.author)
        expect(new Set(authors.slice(0, 2)).size).toBe(2)
    })
})

describe('collectGenreCandidates', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        normalizeTrackKeyMock.mockReturnValue('key')
        shouldIncludeCandidateMock.mockReturnValue(true)
        calculateRecommendationScoreMock.mockReturnValue({
            score: 0.5,
            signals: [],
        })
        cleanSearchQueryMock.mockImplementation(
            (t: unknown, a: unknown) => `${t} ${a}`,
        )
        artistTagFetcherMock.mockResolvedValue([])
        createArtistTagFetcherMock.mockReturnValue((...args: unknown[]) =>
            artistTagFetcherMock(...args),
        )
    })

    function createCtx() {
        return {
            candidates: new Map(),
            recentArtists: new Set<string>(),
            likedTrackKeys: new Map<string, number>(),
            dislikedTrackKeys: new Map<string, number>(),
            currentTrack: asFixture<Track>({
                title: 'Now',
                author: 'Artist',
                url: 'u0',
                durationMS: 200_000,
            }),
            excludedUrls: new Set<string>(),
            excludedKeys: new Set<string>(),
            preferredArtistKeys: new Set<string>(),
            blockedArtistKeys: new Set<string>(),
            autoplayMode: 'similar' as const,
        }
    }

    it.each([
        [
            ['metal', 'thrash metal'],
            ['metal', 'thrash metal'],
        ],
        [[], []],
    ])(
        'scores a genre pick on its artist tags %j, not the configured tag (#2934)',
        async (artistTags, expectedTags) => {
            getTagTopTracksMock.mockResolvedValue([
                { title: 'Seed', artist: 'Artist' },
            ])
            searchLastFmQueryMock.mockResolvedValue([
                { title: 'T1', author: 'A1', url: 'u1', durationMS: 180_000 },
            ])
            artistTagFetcherMock.mockResolvedValue(artistTags)

            await collectGenreCandidates(
                asFixture({ player: { search: jest.fn() } }),
                ['rock'],
                asFixture({ id: 'user-1' }),
                createCtx(),
            )

            expect(artistTagFetcherMock).toHaveBeenCalledWith('A1')
            expect(calculateRecommendationScoreMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    genreContext: expect.objectContaining({
                        candidateTags: expectedTags,
                    }),
                }),
            )
        },
    )

    it('passes the seed-artist streak to the scorer (#2961)', async () => {
        getTagTopTracksMock.mockResolvedValue([
            { title: 'Seed', artist: 'Artist' },
        ])
        searchLastFmQueryMock.mockResolvedValue([
            { title: 'T1', author: 'A1', url: 'u1', durationMS: 180_000 },
        ])

        await collectGenreCandidates(
            asFixture({ player: { search: jest.fn() } }),
            ['rock'],
            asFixture({ id: 'user-1' }),
            { ...createCtx(), seedArtistStreak: 1 },
        )

        expect(calculateRecommendationScoreMock).toHaveBeenCalledWith(
            expect.objectContaining({ seedArtistStreak: 1 }),
        )
    })

    it('scores a pick as untagged when its tag lookup fails', async () => {
        getTagTopTracksMock.mockResolvedValue([
            { title: 'Seed', artist: 'Artist' },
        ])
        searchLastFmQueryMock.mockResolvedValue([
            { title: 'T1', author: 'A1', url: 'u1', durationMS: 180_000 },
        ])
        artistTagFetcherMock.mockRejectedValue(new Error('lastfm down'))

        await collectGenreCandidates(
            asFixture({ player: { search: jest.fn() } }),
            ['rock'],
            asFixture({ id: 'user-1' }),
            createCtx(),
        )

        expect(calculateRecommendationScoreMock).toHaveBeenCalledWith(
            expect.objectContaining({
                genreContext: expect.objectContaining({ candidateTags: [] }),
            }),
        )
    })

    it('skips the tag lookup for excluded and disliked picks', async () => {
        getTagTopTracksMock.mockResolvedValue([
            { title: 'Seed', artist: 'Artist' },
        ])
        searchLastFmQueryMock.mockResolvedValue([
            { title: 'T1', author: 'A1', url: 'u1', durationMS: 180_000 },
            { title: 'T2', author: 'A2', url: 'u2', durationMS: 180_000 },
        ])
        shouldIncludeCandidateMock.mockImplementation(
            (track: { author: string }) => track.author !== 'A1',
        )
        const ctx = createCtx()
        ctx.dislikedTrackKeys.set('key', 1)

        await collectGenreCandidates(
            asFixture({ player: { search: jest.fn() } }),
            ['rock'],
            asFixture({ id: 'user-1' }),
            ctx,
        )

        expect(artistTagFetcherMock).not.toHaveBeenCalled()
        expect(upsertScoredCandidateMock).not.toHaveBeenCalled()
    })

    it('looks up tags for only the first few results of each search', async () => {
        getTagTopTracksMock.mockResolvedValue([
            { title: 'Seed', artist: 'Artist' },
        ])
        searchLastFmQueryMock.mockResolvedValue(
            Array.from({ length: 6 }, (_, i) => ({
                title: `T${i}`,
                author: `A${i}`,
                url: `u${i}`,
                durationMS: 180_000,
            })),
        )

        await collectGenreCandidates(
            asFixture({ player: { search: jest.fn() } }),
            ['rock'],
            asFixture({ id: 'user-1' }),
            createCtx(),
        )

        expect(artistTagFetcherMock).toHaveBeenCalledTimes(3)
    })

    it('does nothing when genres array is empty', async () => {
        const queue = asFixture<GuildQueue>({ player: { search: jest.fn() } })
        const ctx = createCtx()
        await collectGenreCandidates(
            queue,
            [],
            asFixture({ id: 'user-1' }),
            ctx,
        )
        expect(getTagTopTracksMock).not.toHaveBeenCalled()
    })

    it('threads the replenish Spotify search budget into the search (#2971)', async () => {
        getTagTopTracksMock.mockResolvedValue([
            { title: 'Seed', artist: 'Artist' },
        ])
        searchLastFmQueryMock.mockResolvedValue([])
        const budget = { remaining: 3 }

        await collectGenreCandidates(
            asFixture({ player: { search: jest.fn() } }),
            ['rock'],
            asFixture({ id: 'user-1' }),
            { ...createCtx(), spotifySearchBudget: budget },
        )

        expect(searchLastFmQueryMock).toHaveBeenCalledTimes(1)
        expect(searchLastFmQueryMock.mock.calls[0]?.[3]).toBe(budget)
    })

    it('processes genres and respects buffer limits and inclusion filters', async () => {
        // Setup: empty buffer, normal inclusion
        getTagTopTracksMock.mockResolvedValue([
            { title: 'Seed', artist: 'Artist' },
        ])
        searchLastFmQueryMock.mockResolvedValue([
            {
                title: 'T1',
                author: 'A1',
                url: 'u1',
                durationMS: 180_000,
            },
        ])
        const queue = asFixture<GuildQueue>({ player: { search: jest.fn() } })
        const ctx = createCtx()

        await collectGenreCandidates(
            queue,
            ['rock'],
            asFixture({ id: 'user-1' }),
            ctx,
        )
        expect(upsertScoredCandidateMock).toHaveBeenCalled()

        // Buffer full: stops early
        jest.clearAllMocks()
        getTagTopTracksMock.mockResolvedValue([
            { title: 'Seed', artist: 'Artist' },
        ])
        searchLastFmQueryMock.mockResolvedValue([])
        const ctx2 = createCtx()
        for (let i = 0; i < 8; i++) {
            ctx2.candidates.set(`key-${i}`, {
                track: asFixture({}),
                score: 0.5,
                basis: { source: 'spotify-rec', signals: [] },
            })
        }
        await collectGenreCandidates(
            queue,
            ['rock', 'pop'],
            asFixture({ id: 'user-1' }),
            ctx2,
        )
        expect(getTagTopTracksMock).not.toHaveBeenCalled()

        // Inclusion filter rejects candidate
        jest.clearAllMocks()
        getTagTopTracksMock.mockResolvedValue([
            { title: 'Seed', artist: 'Artist' },
        ])
        searchLastFmQueryMock.mockResolvedValue([
            {
                title: 'T1',
                author: 'A1',
                url: 'u1',
                durationMS: 180_000,
            },
        ])
        shouldIncludeCandidateMock.mockReturnValue(false)
        const ctx3 = createCtx()
        await collectGenreCandidates(
            queue,
            ['rock'],
            asFixture({ id: 'user-1' }),
            ctx3,
        )
        expect(upsertScoredCandidateMock).not.toHaveBeenCalled()
    })
})

describe('collectBroadFallbackCandidates', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        claimSpotifySearchMock.mockReturnValue(true)
        normalizeTrackKeyMock.mockReturnValue('normalized-key')
        shouldIncludeCandidateMock.mockReturnValue(true)
        calculateRecommendationScoreMock.mockReturnValue({
            score: 0.5,
            signals: [],
        })
        artistTagFetcherMock.mockResolvedValue([])
        createArtistTagFetcherMock.mockReturnValue((...args: unknown[]) =>
            artistTagFetcherMock(...args),
        )
        // primaryArtistKey cleans the author first.
        cleanAuthorMock.mockImplementation(
            jest.requireActual<
                typeof import('../../utils/music/searchQueryCleaner')
            >('../../utils/music/searchQueryCleaner').cleanAuthor,
        )
    })

    it('makes no Spotify search while Spotify is blocked (#2972)', async () => {
        claimSpotifySearchMock.mockReturnValue(false)
        searchLastFmQueryMock.mockResolvedValue([])
        const searchMock = jest.fn().mockResolvedValue({ tracks: [] })
        const queue = asFixture<GuildQueue>({ player: { search: searchMock } })
        const currentTrack = asFixture<AutoplayContext['currentTrack']>({
            author: 'Artist',
            title: 'Song',
            url: 'u1',
            durationMS: 200_000,
        })
        const ctx = createAutoplayContext({ queue, currentTrack })

        await collectBroadFallbackCandidates(ctx, new Map())

        expect(searchMock).not.toHaveBeenCalled()
        expect(recordSpotifySearchResultMock).not.toHaveBeenCalled()
    })

    it('searches the artist on the other engines while Spotify is blocked', async () => {
        claimSpotifySearchMock.mockReturnValue(false)
        const searchMock = jest.fn()
        const queue = asFixture<GuildQueue>({ player: { search: searchMock } })
        const currentTrack = asFixture<AutoplayContext['currentTrack']>({
            author: 'Artist',
            title: 'Song',
            url: 'u1',
            durationMS: 200_000,
        })
        const budget = { remaining: 5 }
        searchLastFmQueryMock.mockResolvedValue([
            { title: 'Other Song', author: 'Artist', url: 'u2', durationMS: 1 },
            {
                title: 'Cover',
                author: 'Someone Else',
                url: 'u3',
                durationMS: 1,
            },
        ])
        const ctx = createAutoplayContext({
            queue,
            currentTrack,
            spotifySearchBudget: budget,
        })

        await collectBroadFallbackCandidates(ctx, new Map())

        expect(searchMock).not.toHaveBeenCalled()
        // One search only: the other engines are slower than Spotify.
        expect(searchLastFmQueryMock).toHaveBeenCalledTimes(1)
        expect(searchLastFmQueryMock).toHaveBeenCalledWith(
            queue,
            'Artist',
            null,
            budget,
        )
        expect(upsertScoredCandidateMock).toHaveBeenCalledTimes(1)
        expect(upsertScoredCandidateMock.mock.calls[0]?.[1]).toMatchObject({
            url: 'u2',
        })
        expect(recordSpotifySearchResultMock).not.toHaveBeenCalled()
    })

    it('makes no Spotify search once the replenish budget is spent (#2972)', async () => {
        claimSpotifySearchMock.mockImplementation((budget) => {
            if (!budget || budget.remaining <= 0) return false
            budget.remaining -= 1
            return true
        })
        const searchMock = jest.fn().mockResolvedValue({ tracks: [] })
        const queue = asFixture<GuildQueue>({ player: { search: searchMock } })
        const currentTrack = asFixture<AutoplayContext['currentTrack']>({
            author: 'Artist',
            title: 'Song',
            url: 'u1',
            durationMS: 200_000,
        })
        const budget = { remaining: 0 }
        searchLastFmQueryMock.mockResolvedValue([])
        const ctx = createAutoplayContext({
            queue,
            currentTrack,
            spotifySearchBudget: budget,
        })

        await collectBroadFallbackCandidates(ctx, new Map())

        expect(claimSpotifySearchMock).toHaveBeenCalledWith(budget)
        expect(searchMock).not.toHaveBeenCalled()
    })

    it('handles search errors and inclusion filters gracefully', async () => {
        // Search rejects: resolves without error
        const searchMock = jest
            .fn()
            .mockRejectedValue(new Error('network error'))
        let queue = asFixture<AutoplayContext['queue']>({
            player: { search: searchMock },
        })
        let currentTrack = asFixture<AutoplayContext['currentTrack']>({
            author: 'Artist',
            title: 'Song',
            url: 'u1',
            durationMS: 200_000,
        })
        let candidates = new Map<string, ScoredTrack>()
        let ctx = createAutoplayContext({ queue, currentTrack })
        await expect(
            collectBroadFallbackCandidates(ctx, candidates),
        ).resolves.toBeUndefined()

        // Search succeeds but inclusion filter rejects
        jest.clearAllMocks()
        searchMock.mockResolvedValue({
            tracks: [
                {
                    title: 'Found',
                    author: 'Artist',
                    url: 'u2',
                    durationMS: 180_000,
                },
            ],
        })
        shouldIncludeCandidateMock.mockReturnValue(false)
        queue = asFixture({ player: { search: searchMock } })
        candidates = new Map<string, ScoredTrack>()
        ctx = createAutoplayContext({ queue, currentTrack })
        await collectBroadFallbackCandidates(ctx, candidates)
        expect(upsertScoredCandidateMock).not.toHaveBeenCalled()
    })

    it('adds candidates from search and fetches artist tags', async () => {
        const foundTrack = {
            title: 'Princess of China',
            // A feature credit: same primary artist, a different author.
            author: 'Coldplay, Rihanna',
            url: 'u2',
            durationMS: 180_000,
        }
        const searchMock = jest.fn().mockResolvedValue({ tracks: [foundTrack] })
        const queue = asFixture<GuildQueue>({ player: { search: searchMock } })
        const currentTrack = asFixture<AutoplayContext['currentTrack']>({
            author: 'Coldplay',
            title: 'Yellow',
            url: 'u1',
            durationMS: 200_000,
        })
        const getArtistTagsMock = jest
            .fn()
            .mockResolvedValue(['latin gospel', 'latin christian'])
        const candidates = new Map<string, ScoredTrack>()

        const ctx = createAutoplayContext({
            queue,
            currentTrack,
            genreContext: { getArtistTags: getArtistTagsMock },
        })
        await collectBroadFallbackCandidates(ctx, candidates)

        expect(upsertScoredCandidateMock).toHaveBeenCalled()
        expect(getArtistTagsMock).toHaveBeenCalledWith('Coldplay, Rihanna')
        expect(calculateRecommendationScoreMock).toHaveBeenCalledWith(
            expect.objectContaining({
                genreContext: expect.objectContaining({
                    candidateTags: ['latin gospel', 'latin christian'],
                }),
            }),
        )
    })

    // Prod, 2026-11-17: searching "Michael Jackson" returned a karaoke label's
    // "You Rock My World (made popular by Michael Jackson)", which autoplay
    // then played. The fallback searches the current artist, so only that
    // artist's tracks belong in it.
    it('keeps only tracks by the current artist', async () => {
        const searchMock = jest.fn().mockResolvedValue({
            tracks: [
                {
                    title: 'You Rock My World (made popular by Michael Jackson)',
                    author: 'Party Tyme',
                    url: 'u2',
                    durationMS: 180_000,
                },
                {
                    title: 'Billie Jean',
                    author: 'Michael Jackson',
                    url: 'u3',
                    durationMS: 180_000,
                },
            ],
        })
        const ctx = createAutoplayContext({
            queue: asFixture({ player: { search: searchMock } }),
            currentTrack: asFixture<Track>({
                author: 'Michael Jackson',
                title: 'Human Nature',
                url: 'u1',
                durationMS: 200_000,
            }),
        })

        await collectBroadFallbackCandidates(ctx, new Map())

        const added = upsertScoredCandidateMock.mock.calls.map(
            (call) => (call[1] as { author: string }).author,
        )
        expect(added.length).toBeGreaterThan(0)
        expect(added.every((author) => author === 'Michael Jackson')).toBe(true)
    })

    it('passes the seed-artist streak to the scorer (#2961)', async () => {
        const searchMock = jest.fn().mockResolvedValue({
            tracks: [
                {
                    title: 'Found',
                    author: 'Artist',
                    url: 'u2',
                    durationMS: 180_000,
                },
            ],
        })
        const ctx = createAutoplayContext({
            queue: asFixture({ player: { search: searchMock } }),
            seedArtistStreak: 1,
        })

        await collectBroadFallbackCandidates(ctx, new Map())

        expect(calculateRecommendationScoreMock).toHaveBeenCalledWith(
            expect.objectContaining({ seedArtistStreak: 1 }),
        )
    })

    it('falls back to empty tags when fetches fail or no tokens available', async () => {
        const foundTrack = {
            title: 'Song',
            author: 'Artist',
            url: 'u2',
            durationMS: 180_000,
        }

        // getArtistTags rejects
        const searchMock = jest.fn().mockResolvedValue({ tracks: [foundTrack] })
        let queue = asFixture<AutoplayContext['queue']>({
            player: { search: searchMock },
        })
        let currentTrack = asFixture<AutoplayContext['currentTrack']>({
            author: 'Artist',
            title: 'Song',
            url: 'u1',
            durationMS: 200_000,
        })
        let getArtistTagsMock = jest
            .fn()
            .mockRejectedValue(new Error('lastfm down'))
        let candidates = new Map<string, ScoredTrack>()
        let ctx = createAutoplayContext({
            queue,
            currentTrack,
            genreContext: { getArtistTags: getArtistTagsMock },
        })
        await expect(
            collectBroadFallbackCandidates(ctx, candidates),
        ).resolves.toBeUndefined()
        expect(calculateRecommendationScoreMock).toHaveBeenCalledWith(
            expect.objectContaining({
                genreContext: expect.objectContaining({ candidateTags: [] }),
            }),
        )

        // No Spotify token but Last.fm available
        jest.clearAllMocks()
        searchMock.mockResolvedValue({ tracks: [foundTrack] })
        getArtistTagsMock = jest.fn().mockResolvedValue(['rock', 'indie'])
        getValidAccessTokenMock.mockResolvedValue(null)
        queue = asFixture({ player: { search: searchMock } })
        candidates = new Map<string, ScoredTrack>()
        ctx = createAutoplayContext({
            queue,
            currentTrack,
            genreContext: { getArtistTags: getArtistTagsMock },
        })
        await collectBroadFallbackCandidates(ctx, candidates)
        expect(getArtistGenresMock).not.toHaveBeenCalled()
    })

    it('records a degraded-search sample for every SPOTIFY_SEARCH call', async () => {
        const foundTrack = {
            title: 'Song',
            author: 'Artist',
            url: 'u2',
            durationMS: 180_000,
        }
        const searchMock = jest.fn().mockResolvedValue({ tracks: [foundTrack] })
        const queue = asFixture<GuildQueue>({ player: { search: searchMock } })
        const currentTrack = asFixture<AutoplayContext['currentTrack']>({
            author: 'Artist',
            title: 'Song',
            url: 'u1',
            durationMS: 200_000,
        })
        const ctx = createAutoplayContext({ queue, currentTrack })
        await collectBroadFallbackCandidates(ctx, new Map())

        expect(recordSpotifySearchResultMock).toHaveBeenCalledWith(true)
    })

    it('records an empty sample when the search returns nothing', async () => {
        const searchMock = jest.fn().mockResolvedValue({ tracks: [] })
        const queue = asFixture<GuildQueue>({ player: { search: searchMock } })
        const currentTrack = asFixture<AutoplayContext['currentTrack']>({
            author: 'Artist',
            title: 'Song',
            url: 'u1',
            durationMS: 200_000,
        })
        const ctx = createAutoplayContext({ queue, currentTrack })
        await collectBroadFallbackCandidates(ctx, new Map())

        expect(recordSpotifySearchResultMock).toHaveBeenCalledWith(false)
    })

    it('records an empty sample when the search throws', async () => {
        const searchMock = jest
            .fn()
            .mockRejectedValue(new Error('network error'))
        const queue = asFixture<GuildQueue>({ player: { search: searchMock } })
        const currentTrack = asFixture<AutoplayContext['currentTrack']>({
            author: 'Artist',
            title: 'Song',
            url: 'u1',
            durationMS: 200_000,
        })
        const ctx = createAutoplayContext({ queue, currentTrack })
        await collectBroadFallbackCandidates(ctx, new Map())

        expect(recordSpotifySearchResultMock).toHaveBeenCalledWith(false)
    })
})
