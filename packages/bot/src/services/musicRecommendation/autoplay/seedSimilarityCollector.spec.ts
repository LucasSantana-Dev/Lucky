import { partial } from '../../../../tests/utils/partial.js'
import type { Track, GuildQueue } from 'discord-player'
import type { AutoplayContext } from './autoplayContext'

const getSimilarTracksMock = jest.fn()
const createArtistTagFetcherMock = jest.fn()
const cleanSearchQueryMock = jest.fn()
const cleanTitleMock = jest.fn()
const splitArtistAndSongMock = jest.fn()
const calculateRecommendationScoreMock = jest.fn()
const normalizeTrackKeyMock = jest.fn()
const shouldIncludeCandidateMock = jest.fn()
const upsertScoredCandidateMock = jest.fn()
const searchLastFmQueryMock = jest.fn()
const getDeezerArtistRadioMock = jest.fn()

const warnLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
}))

jest.mock('../../../lastfm', () => ({
    getSimilarTracks: (...args: unknown[]) => getSimilarTracksMock(...args),
}))

jest.mock('../../../deezer/deezerApi', () => ({
    getDeezerArtistRadio: (...args: unknown[]) =>
        getDeezerArtistRadioMock(...args),
}))

jest.mock('./artistTagCache', () => ({
    createArtistTagFetcher: (...args: unknown[]) =>
        createArtistTagFetcherMock(...args),
}))

jest.mock('../../../utils/music/searchQueryCleaner', () => ({
    cleanSearchQuery: (...args: unknown[]) => cleanSearchQueryMock(...args),
    cleanTitle: (...args: unknown[]) => cleanTitleMock(...args),
    cleanAuthor: (s: string) => s.replace(/\s+-\s+topic$/i, ''),
    splitArtistAndSong: (...args: unknown[]) => splitArtistAndSongMock(...args),
}))

jest.mock('./candidateScorer', () => ({
    calculateRecommendationScore: (...args: unknown[]) =>
        calculateRecommendationScoreMock(...args),
}))

jest.mock('./scoringUtils', () => ({
    normalizeTrackKey: (...args: unknown[]) => normalizeTrackKeyMock(...args),
}))

jest.mock('./candidateCollector', () => ({
    shouldIncludeCandidate: (...args: unknown[]) =>
        shouldIncludeCandidateMock(...args),
    upsertScoredCandidate: (...args: unknown[]) =>
        upsertScoredCandidateMock(...args),
}))

jest.mock('./lastFmSeeder', () => ({
    searchLastFmQuery: (...args: unknown[]) => searchLastFmQueryMock(...args),
    spotifySearchBudgetFor: (ctx: { spotifySearchBudget?: unknown }) =>
        (ctx.spotifySearchBudget ??= { remaining: 5 }),
}))

import {
    collectSeedSimilarCandidates,
    fetchDeezerSimilar,
    prepareSeedSimilarCandidates,
} from './seedSimilarityCollector'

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

function createUser(id = 'user-1') {
    return partial({ id })
}

function createAutoplayContext(
    overrides: Partial<AutoplayContext> = {},
): AutoplayContext {
    return {
        queue: { guild: { id: 'guild-1' } } as unknown as GuildQueue,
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

describe('collectSeedSimilarCandidates', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        cleanSearchQueryMock.mockImplementation(
            (t: unknown, a: unknown) => `${t} ${a}`,
        )
        cleanTitleMock.mockImplementation((s: unknown) => s)
        splitArtistAndSongMock.mockReturnValue(null)
        normalizeTrackKeyMock.mockReturnValue('normalized-key')
        shouldIncludeCandidateMock.mockReturnValue(true)
        calculateRecommendationScoreMock.mockReturnValue({
            score: 0.5,
            signals: [],
        })
        createArtistTagFetcherMock.mockReturnValue(
            jest.fn().mockResolvedValue([]),
        )
        searchLastFmQueryMock.mockResolvedValue([])
        getDeezerArtistRadioMock.mockResolvedValue([])
    })

    it('returns early without similars and adds nothing', async () => {
        getSimilarTracksMock.mockResolvedValue([])
        const ctx = createAutoplayContext({
            currentTrack: createTrack('Empty', 'NoSimilars'),
        })
        const candidates = new Map()
        await collectSeedSimilarCandidates(ctx, createUser(), candidates)
        expect(searchLastFmQueryMock).not.toHaveBeenCalled()
        expect(upsertScoredCandidateMock).not.toHaveBeenCalled()
    })

    it('returns early when the seed track has no artist', async () => {
        const ctx = createAutoplayContext({
            currentTrack: createTrack('Title', ''),
        })
        const candidates = new Map()
        await collectSeedSimilarCandidates(ctx, createUser(), candidates)
        expect(getSimilarTracksMock).not.toHaveBeenCalled()
    })

    it('grounds on the CURRENT track (not a user seed slice) via track.getSimilar', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Sim', artist: 'SimA', match: 1 },
        ])
        searchLastFmQueryMock.mockResolvedValue([createTrack('Sim', 'SimA')])
        const ctx = createAutoplayContext({
            currentTrack: createTrack('Purple Rain', 'Prince'),
        })
        const candidates = new Map()
        await collectSeedSimilarCandidates(ctx, createUser(), candidates)

        expect(getSimilarTracksMock).toHaveBeenCalledWith(
            'Prince',
            'Purple Rain',
            expect.any(Number),
        )
        const call = upsertScoredCandidateMock.mock.calls[0]
        expect((call?.[2] as { source: string })?.source).toBe('seed-similar')
    })

    it('starts no search once shouldStop is true, and still searches when it is false or absent', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Sim', artist: 'SimA', match: 1 },
            { title: 'Sim2', artist: 'SimB', match: 1 },
        ])
        const candidates = new Map()

        const stopped = await prepareSeedSimilarCandidates(
            createAutoplayContext({
                currentTrack: createTrack('Stop Song', 'Stop Artist'),
            }),
            createUser(),
            () => true,
        )
        await stopped(candidates)
        expect(searchLastFmQueryMock).not.toHaveBeenCalled()
        expect(candidates.size).toBe(0)

        await prepareSeedSimilarCandidates(
            createAutoplayContext({
                currentTrack: createTrack('Stop Song', 'Stop Artist'),
            }),
            createUser(),
            () => false,
        )
        expect(searchLastFmQueryMock).toHaveBeenCalledTimes(2)
        await prepareSeedSimilarCandidates(
            createAutoplayContext({
                currentTrack: createTrack('Stop Song', 'Stop Artist'),
            }),
            createUser(),
        )
        expect(searchLastFmQueryMock).toHaveBeenCalledTimes(4)
    })

    it('threads the replenish Spotify search budget into every search (#2971)', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Sim', artist: 'SimA', match: 1 },
            { title: 'Sim2', artist: 'SimB', match: 1 },
            { title: 'Sim3', artist: 'SimC', match: 1 },
        ])
        const budget = { remaining: 3 }
        const ctx = createAutoplayContext({ spotifySearchBudget: budget })

        await collectSeedSimilarCandidates(ctx, createUser(), new Map())

        expect(searchLastFmQueryMock).toHaveBeenCalledTimes(3)
        for (const call of searchLastFmQueryMock.mock.calls) {
            expect(call[3]).toBe(budget)
        }
    })

    it('runs the searches four at a time and adds hits in Last.fm order', async () => {
        const similar = ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => ({
            title: `Song ${name}`,
            artist: `Artist ${name}`,
            match: 1,
        }))
        getSimilarTracksMock.mockResolvedValue(similar)
        let inFlight = 0
        let peak = 0
        searchLastFmQueryMock.mockImplementation(async (_q, query: string) => {
            inFlight++
            peak = Math.max(peak, inFlight)
            // The first query answers last: order must not follow timing.
            const delay = query.startsWith('Song A') ? 20 : 5
            await new Promise((resolve) => setTimeout(resolve, delay))
            inFlight--
            const [, name] = query.split(' ')
            return [createTrack(`Song ${name}`, `Artist ${name}`)]
        })

        await collectSeedSimilarCandidates(
            createAutoplayContext({
                currentTrack: createTrack('Parallel Seed', 'Parallel Artist'),
            }),
            createUser(),
            new Map(),
        )

        expect(searchLastFmQueryMock).toHaveBeenCalledTimes(6)
        expect(peak).toBe(4)
        const added = upsertScoredCandidateMock.mock.calls.map(
            (call) => (call[1] as Track).title,
        )
        expect(added).toEqual(similar.map((s) => s.title))
    })

    it('keeps the other hits when one search throws', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Bad', artist: 'BadA', match: 1 },
            { title: 'Good', artist: 'GoodA', match: 1 },
        ])
        searchLastFmQueryMock.mockImplementation(async (_q, query: string) => {
            if (query.startsWith('Bad')) throw new Error('deezer down')
            return [createTrack('Good', 'GoodA')]
        })

        await collectSeedSimilarCandidates(
            createAutoplayContext({
                currentTrack: createTrack('Throwing Seed', 'Throwing Artist'),
            }),
            createUser(),
            new Map(),
        )

        expect(upsertScoredCandidateMock).toHaveBeenCalledTimes(1)
        expect(
            (upsertScoredCandidateMock.mock.calls[0][1] as Track).title,
        ).toBe('Good')
    })

    it('warns once when every search fails', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'One', artist: 'OneA', match: 1 },
            { title: 'Two', artist: 'TwoA', match: 1 },
        ])
        searchLastFmQueryMock.mockRejectedValue(new Error('deezer down'))

        await collectSeedSimilarCandidates(
            createAutoplayContext({
                currentTrack: createTrack('Outage Seed', 'Outage Artist'),
            }),
            createUser(),
            new Map(),
        )

        expect(warnLogMock).toHaveBeenCalledTimes(1)
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Autoplay: every seed-similar search failed',
            }),
        )
    })

    it('grounds on the anchor track when the current pick is unvetted (#2934)', async () => {
        getSimilarTracksMock.mockResolvedValue([])
        const ctx = createAutoplayContext({
            currentTrack: createTrack('Drifted Pick', 'Stranger'),
            anchorTrack: createTrack('Kiss', 'Prince'),
        })
        await collectSeedSimilarCandidates(ctx, createUser(), new Map())

        expect(getSimilarTracksMock).toHaveBeenCalledTimes(1)
        expect(getSimilarTracksMock).toHaveBeenCalledWith(
            'Prince',
            'Kiss',
            expect.any(Number),
        )
    })

    it('retries with the artist from a YouTube title when the channel author finds nothing', async () => {
        getSimilarTracksMock.mockImplementation(async (artist: unknown) =>
            artist === 'Michael Jackson'
                ? [{ title: 'Sim', artist: 'SimA', match: 1 }]
                : [],
        )
        splitArtistAndSongMock.mockReturnValue({
            artist: 'Michael Jackson',
            song: 'Ben',
        })
        searchLastFmQueryMock.mockResolvedValue([createTrack('Sim', 'SimA')])
        const ctx = createAutoplayContext({
            currentTrack: createTrack(
                'Michael Jackson - Ben (4K Remastered)',
                'MoonWalker777',
            ),
        })
        const candidates = new Map()
        await collectSeedSimilarCandidates(ctx, createUser(), candidates)

        expect(getSimilarTracksMock).toHaveBeenNthCalledWith(
            1,
            'MoonWalker777',
            'Michael Jackson - Ben (4K Remastered)',
            expect.any(Number),
        )
        expect(getSimilarTracksMock).toHaveBeenNthCalledWith(
            2,
            'Michael Jackson',
            'Ben',
            expect.any(Number),
        )
        expect(upsertScoredCandidateMock).toHaveBeenCalledTimes(1)
    })

    it('retries with artist and song swapped for a "Song - Artist" title', async () => {
        getSimilarTracksMock.mockImplementation(async (artist: unknown) =>
            artist === 'Michael Jackson'
                ? [{ title: 'Sim', artist: 'SimA', match: 1 }]
                : [],
        )
        // No author overlap, so the parser reads the title as "Artist - Song".
        splitArtistAndSongMock.mockReturnValue({
            artist: 'Thriller',
            song: 'Michael Jackson',
        })
        searchLastFmQueryMock.mockResolvedValue([createTrack('Sim', 'SimA')])
        const ctx = createAutoplayContext({
            currentTrack: createTrack(
                'Thriller - Michael Jackson',
                'MoonWalker777',
            ),
        })
        const candidates = new Map()
        await collectSeedSimilarCandidates(ctx, createUser(), candidates)

        expect(getSimilarTracksMock).toHaveBeenNthCalledWith(
            3,
            'Michael Jackson',
            'Thriller',
            expect.any(Number),
        )
        expect(upsertScoredCandidateMock).toHaveBeenCalledTimes(1)
    })

    it('skips the swapped retry when the title lookup fails rather than comes back empty', async () => {
        getSimilarTracksMock.mockImplementation(async (artist: unknown) => {
            if (artist === 'Thriller') throw new Error('Last.fm down')
            return []
        })
        splitArtistAndSongMock.mockReturnValue({
            artist: 'Thriller',
            song: 'Michael Jackson',
        })
        const ctx = createAutoplayContext({
            currentTrack: createTrack(
                'Thriller - Michael Jackson',
                'MoonWalker777',
            ),
        })
        await collectSeedSimilarCandidates(ctx, createUser(), new Map())

        expect(getSimilarTracksMock).toHaveBeenCalledTimes(2)
    })

    it('does not reparse the title when the author lookup already found similars', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Sim', artist: 'SimA', match: 1 },
        ])
        const ctx = createAutoplayContext({
            currentTrack: createTrack('Run - Live', 'Snow Patrol'),
        })
        getDeezerArtistRadioMock.mockResolvedValue([
            {
                artist: 'Keane',
                title: 'Somewhere Only We Know',
                durationSec: 1,
            },
        ])
        await collectSeedSimilarCandidates(ctx, createUser(), new Map())

        expect(splitArtistAndSongMock).not.toHaveBeenCalled()
        expect(getSimilarTracksMock).toHaveBeenCalledTimes(1)
    })

    it('weights a perfect match (1.0) at full strength', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Sim', artist: 'SimA', match: 1 },
        ])
        searchLastFmQueryMock.mockResolvedValue([createTrack('Sim', 'SimA')])
        const ctx = createAutoplayContext({
            currentTrack: createTrack('FullMatch', 'ArtistFM'),
        })
        const candidates = new Map()
        await collectSeedSimilarCandidates(ctx, createUser(), candidates)
        const score = (
            upsertScoredCandidateMock.mock.calls[0]?.[2] as { score: number }
        )?.score
        expect(score).toBeCloseTo(0.75, 5)
    })

    it('keeps a weak match (0.0) competitive at the 0.5x floor', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Sim', artist: 'SimA', match: 0 },
        ])
        searchLastFmQueryMock.mockResolvedValue([createTrack('Sim', 'SimA')])
        const ctx = createAutoplayContext({
            currentTrack: createTrack('WeakMatch', 'ArtistWM'),
        })
        const candidates = new Map()
        await collectSeedSimilarCandidates(ctx, createUser(), candidates)
        const score = (
            upsertScoredCandidateMock.mock.calls[0]?.[2] as { score: number }
        )?.score
        expect(score).toBeCloseTo(0.375, 5)
    })

    it('skips disliked candidates (weight > 0.5)', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Sim', artist: 'SimA', match: 0.9 },
        ])
        searchLastFmQueryMock.mockResolvedValue([createTrack('Sim', 'SimA')])
        const ctx = createAutoplayContext({
            currentTrack: createTrack('Disliked', 'ArtistD'),
            dislikedWeights: new Map([['normalized-key', 0.9]]),
        })
        const candidates = new Map()
        await collectSeedSimilarCandidates(ctx, createUser(), candidates)
        expect(upsertScoredCandidateMock).not.toHaveBeenCalled()
    })

    it('keeps only the hit by the similar artist, not word-matching uploads (#3042)', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Saoko', artist: 'ROSALÍA', match: 0.8 },
        ])
        // Prod 2026-11-16: the text search for a similar track returned
        // lyric re-uploads and look-alike titles by unrelated channels.
        searchLastFmQueryMock.mockResolvedValue([
            createTrack('Saoko (Lyrics)', 'Letras Tropicales', 'u1'),
            createTrack('Saoko', 'ROSALÍA', 'u2'),
            createTrack('Bizcochito', 'ROSALÍA', 'u3'),
            createTrack('Saoko remix', 'Roselita', 'u4'),
        ])
        upsertScoredCandidateMock.mockReturnValue(true)
        const ctx = createAutoplayContext({
            currentTrack: createTrack('La Perla', 'ROSALÍA'),
        })
        await collectSeedSimilarCandidates(ctx, createUser(), new Map())

        const added = upsertScoredCandidateMock.mock.calls.map(
            (c) => (c[1] as Track).url,
        )
        expect(added).toEqual(['u2'])
    })

    it('accepts a "- Topic" channel upload of the similar artist (#3042)', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Eloen', artist: 'Velorae', match: 0.5 },
        ])
        searchLastFmQueryMock.mockResolvedValue([
            createTrack('Eloen', 'Velorae - Topic', 'u1'),
        ])
        upsertScoredCandidateMock.mockReturnValue(true)
        const ctx = createAutoplayContext({
            currentTrack: createTrack('Seed', 'SeedArtist'),
        })
        await collectSeedSimilarCandidates(ctx, createUser(), new Map())
        expect(upsertScoredCandidateMock).toHaveBeenCalledTimes(1)
    })

    it('does not throw when the similar fetch rejects (never stalls)', async () => {
        getSimilarTracksMock.mockRejectedValue(new Error('last.fm down'))
        const ctx = createAutoplayContext({
            currentTrack: createTrack('Rejects', 'ArtistR'),
        })
        const candidates = new Map()
        await expect(
            collectSeedSimilarCandidates(ctx, createUser(), candidates),
        ).resolves.toBeUndefined()
        expect(upsertScoredCandidateMock).not.toHaveBeenCalled()
    })

    it('tops up from the Deezer radio when Last.fm has fewer than 5 (no Spotify)', async () => {
        getSimilarTracksMock.mockResolvedValue([
            { title: 'Sim', artist: 'SimA', match: 1 },
        ])
        getDeezerArtistRadioMock.mockResolvedValue([
            { artist: 'Matuê', title: 'Quer Voar', durationSec: 187 },
            { artist: 'SimA', title: 'Sim', durationSec: 200 },
            { artist: 'Teto', title: 'Paypal', durationSec: 180 },
        ])
        const ctx = createAutoplayContext({
            currentTrack: createTrack('Quer Voar', 'Matuê'),
        })
        await collectSeedSimilarCandidates(ctx, createUser(), new Map())

        expect(getDeezerArtistRadioMock).toHaveBeenCalledWith('Matuê')
        const queries = searchLastFmQueryMock.mock.calls.map((c) => c[1])
        expect(queries).toEqual(['Sim SimA', 'Paypal Teto'])
        // The Deezer pick never spends the refill's Spotify searches.
        expect(searchLastFmQueryMock.mock.calls[1][3]).toEqual({ remaining: 0 })
        expect(searchLastFmQueryMock.mock.calls[0][3]).toBe(
            ctx.spotifySearchBudget,
        )
    })

    it('leaves Deezer alone when Last.fm already has 5 similars', async () => {
        getSimilarTracksMock.mockResolvedValue(
            Array.from({ length: 5 }, (_, i) => ({
                title: `Five${i}`,
                artist: `FiveA${i}`,
                match: 0.9,
            })),
        )
        await collectSeedSimilarCandidates(
            createAutoplayContext({
                currentTrack: createTrack('Fresh Seed', 'Fresh Artist'),
            }),
            createUser(),
            new Map(),
        )
        expect(getDeezerArtistRadioMock).not.toHaveBeenCalled()
    })
})

describe('fetchDeezerSimilar', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        cleanTitleMock.mockImplementation((s: unknown) => s)
        splitArtistAndSongMock.mockReturnValue(null)
    })

    it('drops the seed and keeps at most 2 songs by the seed artist', async () => {
        getDeezerArtistRadioMock.mockResolvedValue([
            { artist: 'Matuê', title: 'Quer Voar', durationSec: 1 },
            { artist: 'Matuê', title: '333', durationSec: 1 },
            { artist: 'Teto', title: 'Paypal', durationSec: 1 },
            { artist: 'Matuê', title: 'Maria', durationSec: 1 },
            { artist: 'Matuê', title: 'Sem Dó', durationSec: 1 },
        ])
        const picks = await fetchDeezerSimilar('Matuê', 'Quer Voar')
        expect(picks.map((p) => p.title)).toEqual(['333', 'Paypal', 'Maria'])
        expect(picks.every((p) => p.match === 0.5)).toBe(true)
    })

    it('tries the artist from an "Artist - Song" upload when the channel is unknown', async () => {
        splitArtistAndSongMock.mockReturnValue({
            artist: 'Charli xcx',
            song: '360',
        })
        getDeezerArtistRadioMock
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([
                { artist: 'Kim Petras', title: 'Coconuts', durationSec: 1 },
            ])
        const picks = await fetchDeezerSimilar(
            'SomeChannel',
            'Charli xcx - 360',
        )
        expect(getDeezerArtistRadioMock).toHaveBeenNthCalledWith(
            2,
            'Charli xcx',
        )
        expect(picks).toEqual([
            {
                artist: 'Kim Petras',
                title: 'Coconuts',
                match: 0.5,
                fromDeezer: true,
            },
        ])
    })
})
