import type { GuildQueue, Track } from 'discord-player'
import type { User } from 'discord.js'
import { trackHistoryService } from '@lucky/shared/services'
import { infoLog, warnLog } from '@lucky/shared/utils'
import {
    dressWithDeezer,
    isDeezerSong,
    type DeezerMatch,
} from '../../../functions/music/commands/play/handlers/deezerCatalogMatch'
import type { QueueMetadata } from '../../../types/QueueMetadata'
import { getAllHistoryTracks } from '../../../utils/music/historyTracks'
import { cleanSearchQuery } from '../../../utils/music/searchQueryCleaner'
import {
    normalizeTrackKey,
    primaryArtistKey,
} from '../../../utils/music/trackNormalization'
import type { SeedSong } from '../../onboarding/hitSeeds'
import { recommendationFeedbackService } from '../feedbackService'
import { addSelectedTracks } from './diversitySelector'
import { focusCatalog } from './focusCatalog'
import { searchLastFmQuery } from './lastFmSeeder'
import type { RecommendationBasis } from './recommendationBasis'
import { getRequestedBy } from './requester'
import type { SessionFocus } from './sessionFocus'

/** A song among this many last plays waits until the others had a turn. */
const COOLDOWN_PLAYS = 50
/** In a genre or a DJ mix, an artist sits out this many songs. */
const ARTIST_GAP = 4
/** Songs searched at once, and how many times: some have no clean upload. */
const SEARCH_BATCH = 2
const MAX_BATCHES = 4
const MAX_FEEDBACK_MEMBERS = 10

export type FocusPickInput = {
    player: GuildQueue['player']
    guildId: string
    focus: SessionFocus
    memberIds: readonly string[]
    /** This session's songs, newest first, the playing one included. */
    session: readonly Pick<Track, 'title' | 'author'>[]
    queued: readonly Pick<Track, 'title' | 'author'>[]
    requestedBy: User | null
    limit: number
}

/** What a pick is recorded and explained as ("why it played"). */
export function focusBasis(focus: SessionFocus): RecommendationBasis {
    if (focus.kind === 'genre') {
        return { source: 'genre-tag', signals: [], genre: focus.name }
    }
    return {
        source: 'taste-artist',
        signals: focus.kind === 'artist' ? ['preferred artist'] : [],
    }
}

/**
 * The catalog in the order to play it: songs not heard lately first, then the
 * ones heard longest ago, so a small catalog loops instead of running out.
 */
export function orderFocusSongs(
    songs: readonly SeedSong[],
    /** Song keys, newest first. */
    recentKeys: readonly string[],
): SeedSong[] {
    const lastPlay = new Map<string, number>()
    recentKeys.forEach((key, i) => {
        if (!lastPlay.has(key)) lastPlay.set(key, i)
    })
    const age = (song: SeedSong) =>
        lastPlay.get(normalizeTrackKey(song.title, song.artist)) ?? Infinity
    return songs
        .map((song, i) => ({ song, i, age: age(song) }))
        .sort((a, b) => (a.age === b.age ? a.i - b.i : b.age - a.age))
        .map(({ song }) => song)
}

/** Songs by artists outside the gap first; the rest stay as a reserve. */
function spacedByArtist(
    songs: SeedSong[],
    recentArtists: readonly string[],
): SeedSong[] {
    const ready: SeedSong[] = []
    const reserve: SeedSong[] = []
    const resting = [...recentArtists].slice(0, ARTIST_GAP)
    for (const song of songs) {
        const artist = primaryArtistKey(song.artist)
        if (resting.includes(artist)) {
            reserve.push(song)
            continue
        }
        ready.push(song)
        resting.unshift(artist)
        resting.length = Math.min(resting.length, ARTIST_GAP)
    }
    return [...ready, ...reserve]
}

async function findSong(
    input: FocusPickInput,
    song: SeedSong,
): Promise<Track | null> {
    const named: DeezerMatch = {
        title: song.title,
        artist: song.artist,
        album: null,
        durationMs: null,
        imageUrl: null,
        coverUrl: null,
    }
    // No Spotify: its quota is kept for what people type.
    const [track] = await searchLastFmQuery(
        { player: input.player } as GuildQueue,
        cleanSearchQuery(song.title, song.artist),
        input.requestedBy,
        { remaining: 0 },
        (hit) => isDeezerSong(hit, named),
    )
    if (!track) return null
    // The catalog's names, so the history recognises the song next time.
    dressWithDeezer(track, named)
    return track
}

/** Up to `limit` playable songs of the focus, best first. */
export async function pickFocusTracks(input: FocusPickInput): Promise<Track[]> {
    const { guildId, focus, session, queued } = input
    const memberIds = input.memberIds.slice(0, MAX_FEEDBACK_MEMBERS)
    const [history, blocked, disliked] = await Promise.all([
        trackHistoryService.getTrackHistory(guildId, 150),
        Promise.all(
            memberIds.map((id) =>
                recommendationFeedbackService.getBlockedArtistKeys(guildId, id),
            ),
        ),
        Promise.all(
            memberIds.map((id) =>
                recommendationFeedbackService.getDislikedTrackWeights(
                    guildId,
                    id,
                ),
            ),
        ),
    ])
    const catalog = await focusCatalog(focus, {
        guildId,
        memberIds: input.memberIds,
        history,
        blockedArtistKeys: new Set(blocked.flatMap((keys) => [...keys])),
    })
    const keyOf = (t: { title: string; author: string }) =>
        normalizeTrackKey(t.title, t.author)
    // The one playing and the queued ones never come back right away.
    const taken = new Set([...queued, ...session.slice(0, 1)].map(keyOf))
    for (const weights of disliked) {
        for (const [key, weight] of weights) if (weight > 0.5) taken.add(key)
    }
    const allowed = catalog.filter(
        (song) => !taken.has(normalizeTrackKey(song.title, song.artist)),
    )
    const recent = [...session, ...history.slice(0, COOLDOWN_PLAYS)]
    let order = orderFocusSongs(allowed, recent.map(keyOf))
    if (focus.kind !== 'artist') {
        const lastArtists = [...[...queued].reverse(), ...session].map((t) =>
            primaryArtistKey(t.author),
        )
        order = spacedByArtist(order, lastArtists)
    }

    const picks: Track[] = []
    const batchSize = Math.max(SEARCH_BATCH, input.limit)
    for (let batch = 0; batch < MAX_BATCHES; batch++) {
        const songs = order.slice(batch * batchSize, (batch + 1) * batchSize)
        if (songs.length === 0) break
        const found = await Promise.all(
            songs.map((song) => findSong(input, song).catch(() => null)),
        )
        picks.push(...found.filter((track): track is Track => track !== null))
        if (picks.length >= input.limit) break
    }
    if (picks.length === 0) {
        warnLog({
            message: 'Session focus: no song found',
            data: { guildId, focus, catalog: catalog.length },
        })
    }
    return picks.slice(0, input.limit)
}

/**
 * The autoplay refill of a focused session. Resolves how many songs it added;
 * nothing from outside the focus is ever queued here.
 */
export async function refillFromFocus(
    queue: GuildQueue,
    focus: SessionFocus,
    currentTrack: Track,
    limit: number,
    isWanted: () => boolean,
): Promise<number> {
    const requestedBy = getRequestedBy(queue, currentTrack)
    const metadata = queue.metadata as QueueMetadata | undefined
    const memberIds = [
        ...new Set([
            ...(requestedBy ? [requestedBy.id] : []),
            ...(metadata?.vcMemberIds ?? []),
        ]),
    ]
    const tracks = await pickFocusTracks({
        player: queue.player,
        guildId: queue.guild.id,
        focus,
        memberIds,
        session: [
            currentTrack,
            ...getAllHistoryTracks(queue).filter((t) => t !== currentTrack),
        ],
        queued: queue.tracks.toArray(),
        requestedBy,
        limit,
    })
    if (tracks.length === 0 || !isWanted()) return 0
    await queueFocusTracks(queue, focus, tracks, requestedBy?.id)
    infoLog({
        message: 'Session focus: queued songs',
        data: {
            guildId: queue.guild.id,
            focus,
            queued: tracks.map((t) => `${t.author} - ${t.title}`),
        },
    })
    return tracks.length
}

/** Queues songs as autoplay picks, so requests from people go ahead of them. */
export async function queueFocusTracks(
    queue: GuildQueue,
    focus: SessionFocus,
    tracks: Track[],
    requestedById?: string,
): Promise<void> {
    await addSelectedTracks(
        queue,
        tracks.map((track) => ({ track, score: 0, basis: focusBasis(focus) })),
        new Set(),
        new Set(),
        requestedById,
    )
}
