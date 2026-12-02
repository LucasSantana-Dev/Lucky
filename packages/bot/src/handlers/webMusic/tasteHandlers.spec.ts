const resolveGuildQueueMock = jest.fn()
const setFeedbackMock = jest.fn()
const getFeedbackMock = jest.fn()
const clearTrackFeedbackMock = jest.fn()
const setArtistFeedbackMock = jest.fn()
const invalidateTasteSuggestionsMock = jest.fn()

jest.mock('../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...a: unknown[]) => resolveGuildQueueMock(...a),
}))
jest.mock('../../services/musicRecommendation/feedbackService', () => ({
    recommendationFeedbackService: {
        // Same shape as the real key, enough to tell tracks apart.
        buildTrackKey: (title: string, author: string) =>
            `${title.toLowerCase().replaceAll(/[^a-z0-9]/g, '')}::${author
                .toLowerCase()
                .replaceAll(/[^a-z0-9]/g, '')}`,
        setFeedback: (...a: unknown[]) => setFeedbackMock(...a),
        getFeedback: (...a: unknown[]) => getFeedbackMock(...a),
        clearTrackFeedback: (...a: unknown[]) => clearTrackFeedbackMock(...a),
        setArtistFeedback: (...a: unknown[]) => setArtistFeedbackMock(...a),
    },
}))
jest.mock('../../services/musicTaste/tasteArtistButtons', () => ({
    tasteArtistFromAuthor: (author: string) =>
        author.split(',')[0].trim() || null,
}))
jest.mock('../../services/musicTaste/tasteProfile', () => ({
    invalidateTasteSuggestions: (...a: unknown[]) =>
        invalidateTasteSuggestionsMock(...a),
}))

import { handleTrackVote } from './tasteHandlers'

const playing = {
    id: 't-now',
    title: 'Pressure to Party',
    author: 'Julia Jacklin',
}
const queued = {
    id: 't-next',
    title: 'Motion Sickness',
    author: 'Phoebe Bridgers, Maggie Rogers',
}
const played = { id: 't-old', title: 'Dark Red', author: 'Steve Lacy' }
const nameless = { id: 't-empty', title: '???', author: '' }
const artistless = { id: 't-empty-artist', title: 'Interlude', author: '' }
const titleless = { id: 't-titleless', title: '!!!', author: 'Julia Jacklin' }

function queueWith() {
    return {
        currentTrack: playing,
        tracks: { toArray: () => [queued, nameless, titleless, artistless] },
        channel: { id: 'vc-1' },
        history: { tracks: { toArray: () => [played] } },
    }
}

function cmd(data?: Record<string, unknown>) {
    return {
        id: 'c-1',
        guildId: 'g-1',
        userId: 'u-1',
        type: 'track_vote',
        data,
        timestamp: 1,
    } as any
}

let listenerChannel: string | null = 'vc-1'
const client = {
    guilds: {
        cache: {
            get: () => ({
                voiceStates: {
                    cache: {
                        get: (userId: string) =>
                            userId === 'u-1' && listenerChannel
                                ? { channelId: listenerChannel }
                                : undefined,
                    },
                },
            }),
        },
    },
} as any

describe('handleTrackVote', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        listenerChannel = 'vc-1'
        setArtistFeedbackMock.mockResolvedValue(true)
        resolveGuildQueueMock.mockReturnValue({ queue: queueWith() })
        setFeedbackMock.mockResolvedValue(true)
        clearTrackFeedbackMock.mockResolvedValue(true)
        getFeedbackMock.mockResolvedValue(null)
    })

    it('reads the vote of whoever asked, on the playing track', async () => {
        getFeedbackMock.mockResolvedValue('like')
        const result = await handleTrackVote(client, cmd({ trackId: 't-now' }))
        expect(getFeedbackMock).toHaveBeenCalledWith(
            'g-1',
            'u-1',
            'pressuretoparty::juliajacklin',
        )
        expect(setFeedbackMock).not.toHaveBeenCalled()
        expect(result).toMatchObject({
            success: true,
            data: { vote: 'like', artist: 'Julia Jacklin' },
        })
    })

    it('saves a like with the same key the Discord thumbs write', async () => {
        const result = await handleTrackVote(
            client,
            cmd({ trackId: 't-next', vote: 'like', username: 'luk' }),
        )
        expect(setFeedbackMock).toHaveBeenCalledWith(
            'g-1',
            'u-1',
            'luk',
            'motionsickness::phoebebridgersmaggierogers',
            'like',
        )
        expect(setArtistFeedbackMock).not.toHaveBeenCalled()
        expect(result).toMatchObject({
            success: true,
            data: { vote: 'like', artist: 'Phoebe Bridgers' },
        })
    })

    it('finds a track that already played', async () => {
        await handleTrackVote(
            client,
            cmd({ trackId: 't-old', vote: 'dislike' }),
        )
        expect(setFeedbackMock).toHaveBeenCalledWith(
            'g-1',
            'u-1',
            'u-1',
            'darkred::stevelacy',
            'dislike',
        )
    })

    it('turns a dislike with artist into "less of" that artist', async () => {
        const result = await handleTrackVote(
            client,
            cmd({ trackId: 't-now', vote: 'dislike', artist: true }),
        )
        expect(setArtistFeedbackMock).toHaveBeenCalledWith(
            'g-1',
            'u-1',
            'Julia Jacklin',
            'block',
        )
        expect(invalidateTasteSuggestionsMock).toHaveBeenCalledWith(
            'g-1',
            'u-1',
        )
        expect(result).toMatchObject({
            success: true,
            data: { vote: 'dislike', artistSaved: true },
        })
    })

    it('turns a like with artist into "more of" that artist', async () => {
        await handleTrackVote(
            client,
            cmd({ trackId: 't-now', vote: 'like', artist: true }),
        )
        expect(setArtistFeedbackMock).toHaveBeenCalledWith(
            'g-1',
            'u-1',
            'Julia Jacklin',
            'prefer',
        )
    })

    it('takes a vote back with null', async () => {
        const result = await handleTrackVote(
            client,
            cmd({ trackId: 't-now', vote: null }),
        )
        expect(clearTrackFeedbackMock).toHaveBeenCalledWith(
            'g-1',
            'u-1',
            'pressuretoparty::juliajacklin',
        )
        expect(setFeedbackMock).not.toHaveBeenCalled()
        expect(result).toMatchObject({ success: true, data: { vote: null } })
    })

    it('reports a failed write', async () => {
        setFeedbackMock.mockResolvedValue(false)
        const result = await handleTrackVote(
            client,
            cmd({ trackId: 't-now', vote: 'like' }),
        )
        expect(result).toMatchObject({ success: false, error: 'save_failed' })
    })

    it.each([
        ['no track id', {}],
        ['an unknown vote', { trackId: 't-now', vote: 'love' }],
    ])('refuses %s', async (_label, data) => {
        const result = await handleTrackVote(client, cmd(data))
        expect(result).toMatchObject({
            success: false,
            error: 'invalid_request',
        })
        expect(setFeedbackMock).not.toHaveBeenCalled()
    })

    it('refuses a track that is not in this queue', async () => {
        const result = await handleTrackVote(
            client,
            cmd({ trackId: 'gone', vote: 'like' }),
        )
        expect(result).toMatchObject({
            success: false,
            error: 'track_not_found',
        })
    })

    it('refuses when nothing is playing in the server', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: null })
        const result = await handleTrackVote(client, cmd({ trackId: 't-now' }))
        expect(result).toMatchObject({
            success: false,
            error: 'track_not_found',
        })
    })

    it('never votes on a title that normalizes to nothing', async () => {
        const result = await handleTrackVote(
            client,
            cmd({ trackId: 't-empty', vote: 'like' }),
        )
        expect(result).toMatchObject({
            success: false,
            error: 'track_not_found',
        })
        expect(setFeedbackMock).not.toHaveBeenCalled()
    })

    it('never votes on a title that normalizes to nothing, even with an artist', async () => {
        const result = await handleTrackVote(
            client,
            cmd({ trackId: 't-titleless', vote: 'like' }),
        )
        expect(result).toMatchObject({
            success: false,
            error: 'track_not_found',
        })
        expect(setFeedbackMock).not.toHaveBeenCalled()
    })

    it.each([
        ['outside any call', null],
        ['in another call', 'vc-2'],
    ])(
        'refuses a vote from someone %s, like the Discord thumbs',
        async (_l, channel) => {
            listenerChannel = channel
            const result = await handleTrackVote(
                client,
                cmd({ trackId: 't-now', vote: 'like' }),
            )
            expect(result).toMatchObject({
                success: false,
                error: 'not_listening',
            })
            expect(setFeedbackMock).not.toHaveBeenCalled()
            expect(clearTrackFeedbackMock).not.toHaveBeenCalled()
        },
    )

    it('still reads the vote for someone outside the call', async () => {
        listenerChannel = null
        const result = await handleTrackVote(client, cmd({ trackId: 't-now' }))
        expect(result).toMatchObject({ success: true })
    })

    it('saves nothing when the artist follow-up has no artist', async () => {
        const result = await handleTrackVote(
            client,
            cmd({ trackId: 't-empty-artist', vote: 'like', artist: true }),
        )
        expect(result).toMatchObject({ success: false })
        expect(setFeedbackMock).not.toHaveBeenCalled()
    })

    it('reports a failed artist write instead of claiming it saved', async () => {
        setArtistFeedbackMock.mockResolvedValue(false)
        const result = await handleTrackVote(
            client,
            cmd({ trackId: 't-now', vote: 'like', artist: true }),
        )
        expect(result).toMatchObject({ success: false, error: 'save_failed' })
        expect(invalidateTasteSuggestionsMock).not.toHaveBeenCalled()
    })
})
