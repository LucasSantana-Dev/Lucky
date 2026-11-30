import type { Track } from 'discord-player'
import type { AutoplayContext } from './autoplayContext'
import type { ScoredTrack } from './candidateCollector'

const searchLastFmQueryMock = jest.fn()
const calculateRecommendationScoreMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    warnLog: jest.fn(),
}))

jest.mock('./lastFmSeeder', () => ({
    searchLastFmQuery: (...args: unknown[]) => searchLastFmQueryMock(...args),
    spotifySearchBudgetFor: () => ({ remaining: 0 }),
}))

jest.mock('./candidateScorer', () => ({
    calculateRecommendationScore: (...args: unknown[]) =>
        calculateRecommendationScoreMock(...args),
}))

import {
    collectTasteArtistCandidates,
    isByTasteArtist,
    TASTE_SCORE_OFFSET,
    TASTE_TRACKS_PER_ARTIST,
} from './tasteArtistCollector'

function track(title: string, author: string, url = `${title}|${author}`) {
    return { title, author, url, durationMS: 200_000 } as unknown as Track
}

function context(): AutoplayContext {
    return {
        queue: { guild: { id: 'g1' } },
        excludedUrls: new Set<string>(),
        excludedKeys: new Set<string>(),
        dislikedWeights: new Map(),
        likedWeights: new Map(),
        preferredArtistKeys: new Set(),
        blockedArtistKeys: new Set(),
        currentTrack: track('Now', 'Someone'),
        recentArtists: new Set(),
        autoplayMode: 'similar',
        artistFrequency: new Map(),
        implicitDislikeKeys: new Set(),
        implicitLikeKeys: new Set(),
        sessionMood: null,
        genreContext: {},
    } as unknown as AutoplayContext
}

describe('isByTasteArtist', () => {
    it('matches the credited artist, YouTube channels and "Artist - Song" uploads', () => {
        expect(isByTasteArtist(track('Ivy', 'Frank Ocean'), 'frankocean')).toBe(
            true,
        )
        expect(
            isByTasteArtist(track('Ivy', 'Frank Ocean - Topic'), 'frankocean'),
        ).toBe(true)
        expect(
            isByTasteArtist(track('Ivy', 'FrankOceanVEVO'), 'frankocean'),
        ).toBe(true)
        expect(
            isByTasteArtist(
                track('Frank Ocean - Pink + White', 'Some Label'),
                'frankocean',
            ),
        ).toBe(true)
    })

    it('rejects covers and karaoke channels', () => {
        expect(
            isByTasteArtist(
                track('Ivy (Frank Ocean cover)', 'Karaoke Hits'),
                'frankocean',
            ),
        ).toBe(false)
        expect(isByTasteArtist(track('Ivy', 'Someone'), '')).toBe(false)
    })
})

describe('collectTasteArtistCandidates', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        calculateRecommendationScoreMock.mockReturnValue({
            score: 0.6,
            signals: ['preferred artist'],
        })
    })

    it('adds the artist songs as taste-artist candidates, capped per artist', async () => {
        searchLastFmQueryMock.mockResolvedValue([
            track('One', 'Frank Ocean'),
            track('Two', 'Frank Ocean'),
            track('Cover', 'Karaoke Hits'),
            track('Three', 'Frank Ocean - Topic'),
            track('Four', 'Frank Ocean'),
        ])
        const candidates = new Map<string, ScoredTrack>()
        const added = await collectTasteArtistCandidates(
            context(),
            [{ name: 'Frank Ocean', key: 'frankocean', reason: 'preferred' }],
            candidates,
        )
        expect(searchLastFmQueryMock).toHaveBeenCalledWith(
            expect.anything(),
            'Frank Ocean',
            null,
            expect.anything(),
        )
        expect(added).toBe(TASTE_TRACKS_PER_ARTIST)
        const picks = [...candidates.values()]
        expect(picks.map((c) => c.track.title)).toEqual(['One', 'Two', 'Three'])
        expect(picks[0].basis.source).toBe('taste-artist')
        expect(picks[0].score).toBeCloseTo(0.6 + TASTE_SCORE_OFFSET)
    })

    it('keeps going when one artist search fails', async () => {
        searchLastFmQueryMock
            .mockRejectedValueOnce(new Error('down'))
            .mockResolvedValueOnce([track('Snooze', 'SZA')])
        const candidates = new Map<string, ScoredTrack>()
        const added = await collectTasteArtistCandidates(
            context(),
            [
                { name: 'Frank Ocean', key: 'frankocean', reason: 'preferred' },
                { name: 'SZA', key: 'sza', reason: 'requested' },
            ],
            candidates,
        )
        expect(added).toBe(1)
    })

    it('skips songs already played or queued', async () => {
        searchLastFmQueryMock.mockResolvedValue([track('One', 'SZA', 'u1')])
        const ctx = context()
        ctx.excludedUrls.add('u1')
        const candidates = new Map<string, ScoredTrack>()
        expect(
            await collectTasteArtistCandidates(
                ctx,
                [{ name: 'SZA', key: 'sza', reason: 'requested' }],
                candidates,
            ),
        ).toBe(0)
    })

    it('does nothing without taste artists', async () => {
        expect(
            await collectTasteArtistCandidates(context(), [], new Map()),
        ).toBe(0)
        expect(searchLastFmQueryMock).not.toHaveBeenCalled()
    })
})
