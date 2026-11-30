import type { Track } from 'discord-player'
import { logAndSwallow } from '@lucky/shared/utils/error'
import { normalizeArtistKey } from '@lucky/shared/utils/artistKey'
import type { AutoplayContext } from './autoplayContext'
import type { AutoplayAuditCollector } from './autoplayAudit'
import {
    shouldIncludeCandidate,
    upsertScoredCandidate,
} from './candidateContracts'
import type { ScoredTrack } from './candidateCollector'
import { calculateRecommendationScore } from './candidateScorer'
import { searchLastFmQuery, spotifySearchBudgetFor } from './lastFmSeeder'
import type { TasteArtist } from './tasteArtists'
import { cleanAuthor } from '../../../utils/music/searchQueryCleaner'

/** Artists searched per refill. Each is one search on the first engine that answers. */
export const TASTE_ARTISTS_PER_PASS = 2
/** Songs kept per artist, before the diversity selector's own per-artist cap. */
export const TASTE_TRACKS_PER_ARTIST = 3
/**
 * Below the seed sources and Last.fm library picks: taste fills the slots
 * the playing track cannot, it does not pull the session off its vibe.
 */
export const TASTE_SCORE_OFFSET = -0.05

/**
 * True when the track is by this artist. Spotify credits the artist; on
 * YouTube the uploader is often "<Artist> - Topic", "<Artist>VEVO" or a
 * label posting "<Artist> - <Song>", so the channel or the title has to
 * start with the artist's name.
 */
export function isByTasteArtist(track: Track, artistKey: string): boolean {
    if (!artistKey) return false
    const author = normalizeArtistKey(cleanAuthor(track.author ?? ''))
    if (author.startsWith(artistKey)) return true
    const title = normalizeArtistKey(track.title ?? '')
    return title.startsWith(artistKey)
}

async function collectForArtist(
    ctx: AutoplayContext,
    artist: TasteArtist,
    candidates: Map<string, ScoredTrack>,
    auditCollector?: AutoplayAuditCollector,
): Promise<void> {
    let found: Track[]
    try {
        found = await searchLastFmQuery(
            ctx.queue,
            artist.name,
            null,
            spotifySearchBudgetFor(ctx),
        )
    } catch (err: unknown) {
        logAndSwallow(err, 'tasteArtistCollector.search', {
            artist: artist.name,
        })
        return
    }

    let kept = 0
    for (const track of found) {
        if (kept >= TASTE_TRACKS_PER_ARTIST) break
        if (!isByTasteArtist(track, artist.key)) continue
        if (
            !shouldIncludeCandidate(
                track,
                ctx.excludedUrls,
                ctx.excludedKeys,
                candidates,
            )
        )
            continue
        const tags = ctx.genreContext.getArtistTags
            ? await ctx.genreContext
                  .getArtistTags(track.author)
                  .catch(() => [] as string[])
            : []
        const rec = calculateRecommendationScore({
            candidate: track,
            currentTrack: ctx.currentTrack,
            recentArtists: ctx.recentArtists,
            likedWeights: ctx.likedWeights,
            likedArtistWeights: ctx.likedArtistWeights,
            dislikedArtistWeights: ctx.dislikedArtistWeights,
            preferredArtistKeys: ctx.preferredArtistKeys,
            blockedArtistKeys: ctx.blockedArtistKeys,
            autoplayMode: ctx.autoplayMode,
            artistFrequency: ctx.artistFrequency,
            recentArtistIndices: ctx.recentArtistIndices,
            seedArtistStreak: ctx.seedArtistStreak,
            autoplayOnlyArtistPicks: ctx.autoplayOnlyArtistPicks,
            implicitDislikeKeys: ctx.implicitDislikeKeys,
            implicitLikeKeys: ctx.implicitLikeKeys,
            dislikedWeights: ctx.dislikedWeights,
            sessionMood: ctx.sessionMood,
            genreContext: {
                candidateTags: tags,
                currentTrackTags: ctx.genreContext.currentTrackTags,
                sessionGenreFamilies: ctx.genreContext.sessionGenreFamilies,
            },
            replayFrequentTrackIds: ctx.replayFrequentTrackIds,
            replayFrequentArtists: ctx.replayFrequentArtists,
        })
        const added = upsertScoredCandidate(
            candidates,
            track,
            {
                score: rec.score + TASTE_SCORE_OFFSET,
                source: 'taste-artist',
                signals: rec.signals,
                veto: rec.veto,
            },
            auditCollector,
        )
        if (added) kept++
    }
}

/**
 * Searches the taste artists of the people in the call and adds
 * their songs as candidates. Uses the same engine chain as the Last.fm
 * seeder, so it keeps working on YouTube or SoundCloud while Spotify has the
 * bot blocked, which used to leave autoplay replaying session history.
 * Returns how many candidates it added.
 */
export async function collectTasteArtistCandidates(
    ctx: AutoplayContext,
    artists: readonly TasteArtist[],
    candidates: Map<string, ScoredTrack>,
    auditCollector?: AutoplayAuditCollector,
): Promise<number> {
    if (artists.length === 0) return 0
    const before = candidates.size
    // Sequential: both artists share one Map and one Spotify budget, and the
    // caller bounds the whole pass with a timeout.
    for (const artist of artists) {
        await collectForArtist(ctx, artist, candidates, auditCollector)
    }
    return candidates.size - before
}
