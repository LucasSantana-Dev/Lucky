import type { Track } from 'discord-player'
import type { MusicCommand, MusicCommandResult } from '@lucky/shared/services'
import type { CustomClient } from '../../types'
import { resolveGuildQueue } from '../../services/musicManagement/queueResolver'
import { recommendationFeedbackService } from '../../services/musicRecommendation/feedbackService'
import { tasteArtistFromAuthor } from '../../services/musicTaste/tasteArtistButtons'
import { invalidateTasteSuggestions } from '../../services/musicTaste/tasteProfile'

// 👍/👎 from the dashboard player. Same rows as the thumbs on the Discord
// panel and `/taste more|less`, written by the bot so the track key and the
// artist key come from the one normalization the autoplay scorer reads.

type Result = MusicCommandResult

type Vote = 'like' | 'dislike'

function fail(cmd: MusicCommand, error: string): Result {
    return {
        id: cmd.id,
        guildId: cmd.guildId,
        success: false,
        error,
        timestamp: Date.now(),
    }
}

function ok(cmd: MusicCommand, data: Record<string, unknown>): Result {
    return {
        id: cmd.id,
        guildId: cmd.guildId,
        success: true,
        data,
        timestamp: Date.now(),
    }
}

/** The track the panel shows: playing now, queued, or just played. */
function findTrack(
    client: CustomClient,
    guildId: string,
    trackId: string,
): Track | null {
    const queue = resolveGuildQueue(client, guildId).queue
    if (!queue) return null
    if (queue.currentTrack?.id === trackId) return queue.currentTrack
    const queued = queue.tracks.toArray().find((t) => t.id === trackId)
    if (queued) return queued
    return queue.history.tracks.toArray().find((t) => t.id === trackId) ?? null
}

function readVote(value: unknown): Vote | null | undefined {
    if (value === 'like' || value === 'dislike') return value
    if (value === null) return null
    return undefined
}

/**
 * `track_vote` with `{ trackId, vote?, artist? }`:
 * - no `vote` key: reads the person's vote on that track;
 * - `vote: 'like' | 'dislike'`: saves it (the 👍/👎 on the Discord panel);
 * - `vote: null`: takes it back;
 * - `artist: true` with a vote: also "More of / Less of {artist}", the
 *   follow-up the Discord reply offers.
 * Answers `{ vote, artist }`, artist being the name a follow-up would save.
 */
export async function handleTrackVote(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const trackId = cmd.data?.trackId
    if (typeof trackId !== 'string' || !trackId) {
        return fail(cmd, 'invalid_request')
    }
    const hasVote = cmd.data ? 'vote' in cmd.data : false
    const vote = readVote(cmd.data?.vote)
    if (hasVote && vote === undefined) return fail(cmd, 'invalid_request')

    const track = findTrack(client, cmd.guildId, trackId)
    if (!track) return fail(cmd, 'track_not_found')
    const trackKey = recommendationFeedbackService.buildTrackKey(
        track.title,
        track.author,
    )
    // Every title that normalizes to nothing shares "::": never vote on it.
    if (trackKey === '::') return fail(cmd, 'track_not_found')
    const artist = tasteArtistFromAuthor(track.author)

    if (!hasVote) {
        const current = await recommendationFeedbackService.getFeedback(
            cmd.guildId,
            cmd.userId,
            trackKey,
        )
        return ok(cmd, { vote: current, artist })
    }

    if (vote === null) {
        const cleared = await recommendationFeedbackService.clearTrackFeedback(
            cmd.guildId,
            cmd.userId,
            trackKey,
        )
        return cleared
            ? ok(cmd, { vote: null, artist })
            : fail(cmd, 'save_failed')
    }

    const username =
        typeof cmd.data?.username === 'string' && cmd.data.username
            ? cmd.data.username
            : cmd.userId
    const saved = await recommendationFeedbackService.setFeedback(
        cmd.guildId,
        cmd.userId,
        username,
        trackKey,
        vote as Vote,
    )
    if (!saved) return fail(cmd, 'save_failed')

    if (cmd.data?.artist === true) {
        if (!artist) return fail(cmd, 'no_artist')
        await recommendationFeedbackService.setArtistFeedback(
            cmd.guildId,
            cmd.userId,
            artist,
            vote === 'like' ? 'prefer' : 'block',
        )
        invalidateTasteSuggestions(cmd.guildId, cmd.userId)
        return ok(cmd, { vote, artist, artistSaved: true })
    }
    return ok(cmd, { vote, artist })
}
