import type { GuildQueue, Track } from 'discord-player'
import { partial } from '../../../../tests/utils/partial'
import { normalizeTrackKey } from '../../../utils/music/trackNormalization'

const catalogMock = jest.fn()
const searchMock = jest.fn()
const historyMock = jest.fn()
const dislikedMock = jest.fn()
const addSelectedMock = jest.fn()

jest.mock('./focusCatalog', () => ({
    focusCatalog: (...a: unknown[]) => catalogMock(...a),
}))
jest.mock('./lastFmSeeder', () => ({
    searchLastFmQuery: (...a: unknown[]) => searchMock(...a),
}))
jest.mock('./diversitySelector', () => ({
    addSelectedTracks: (...a: unknown[]) => addSelectedMock(...a),
}))
jest.mock('./requester', () => ({
    getRequestedBy: () => ({ id: 'user-1' }),
}))
jest.mock(
    '../../../functions/music/commands/play/handlers/deezerCatalogMatch',
    () => ({
        isDeezerSong: () => true,
        dressWithDeezer: (
            track: { title: string; author: string },
            named: { title: string; artist: string },
        ) => {
            track.title = named.title
            track.author = named.artist
        },
    }),
)
jest.mock('../../../utils/music/historyTracks', () => ({
    getAllHistoryTracks: () => [],
}))
jest.mock('@lucky/shared/services', () => ({
    trackHistoryService: {
        getTrackHistory: (...a: unknown[]) => historyMock(...a),
    },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    debugLog: jest.fn(),
    errorLog: jest.fn(),
}))
jest.mock('../feedbackService', () => ({
    recommendationFeedbackService: {
        getBlockedArtistKeys: async () => new Set(['blocked']),
        getDislikedTrackWeights: (...a: unknown[]) => dislikedMock(...a),
    },
}))

import {
    orderFocusSongs,
    pickFocusTracks,
    refillFromFocus,
    type FocusPickInput,
} from './focusRefill'

const song = (title: string, artist = 'Queen') => ({ title, artist })
const played = (title: string, author = 'Queen') => ({ title, author })
const pickInput = (over: Partial<FocusPickInput> = {}): FocusPickInput => ({
    player: partial<GuildQueue['player']>({}),
    guildId: 'guild-1',
    focus: { kind: 'artist', name: 'Queen' },
    memberIds: ['user-1'],
    session: [],
    queued: [],
    requestedBy: null,
    limit: 1,
    ...over,
})
const titles = (tracks: Track[]) => tracks.map((t) => t.title)

beforeEach(() => {
    jest.resetAllMocks()
    historyMock.mockResolvedValue([])
    dislikedMock.mockResolvedValue(new Map())
    searchMock.mockImplementation(async (_queue, query: string) => [
        { title: query, author: 'Uploader' },
    ])
})

describe('orderFocusSongs', () => {
    it('plays unheard songs first, then the ones heard longest ago', () => {
        const key = (title: string) => normalizeTrackKey(title, 'Queen')

        const order = orderFocusSongs(
            [song('Newest'), song('Oldest'), song('Unheard')],
            [key('Newest'), key('Oldest'), key('Newest')],
        )

        expect(order.map((s) => s.title)).toEqual([
            'Unheard',
            'Oldest',
            'Newest',
        ])
    })
})

describe('pickFocusTracks', () => {
    it('skips the playing, queued and disliked songs', async () => {
        catalogMock.mockResolvedValue([
            song('Playing'),
            song('Queued'),
            song('Disliked'),
            song('Free'),
        ])
        dislikedMock.mockResolvedValue(
            new Map([[normalizeTrackKey('Disliked', 'Queen'), 1]]),
        )

        const picks = await pickFocusTracks(
            pickInput({
                session: [played('Playing')],
                queued: [played('Queued')],
                limit: 4,
            }),
        )

        expect(titles(picks)).toEqual(['Free'])
    })

    it('loops a small catalog instead of running out', async () => {
        catalogMock.mockResolvedValue([song('One'), song('Two')])

        const picks = await pickFocusTracks(
            pickInput({ session: [played('One'), played('Two')] }),
        )

        expect(titles(picks)).toEqual(['Two'])
    })

    it('tries further songs when the first ones have no upload', async () => {
        catalogMock.mockResolvedValue([song('A'), song('B'), song('Third')])
        searchMock.mockImplementation(async (_queue, query: string) =>
            query.includes('Third') ? [{ title: query, author: 'x' }] : [],
        )

        expect(titles(await pickFocusTracks(pickInput()))).toEqual(['Third'])
    })

    it('rests an artist in a genre, but not in an artist session', async () => {
        catalogMock.mockResolvedValue([song('Next'), song('Other', 'Rush')])
        const session = [played('Now')]

        const genre = await pickFocusTracks(
            pickInput({ session, focus: { kind: 'genre', name: 'rock' } }),
        )
        const artist = await pickFocusTracks(pickInput({ session }))

        expect(titles(genre)).toEqual(['Other'])
        expect(titles(artist)).toEqual(['Next'])
    })

    it('spends no Spotify search', async () => {
        catalogMock.mockResolvedValue([song('One')])

        await pickFocusTracks(pickInput())

        expect(searchMock.mock.calls[0][3]).toEqual({ remaining: 0 })
    })
})

describe('refillFromFocus', () => {
    const queue = partial<GuildQueue>({
        guild: partial<GuildQueue['guild']>({ id: 'guild-1' }),
        metadata: { vcMemberIds: ['user-2'] },
        tracks: partial<GuildQueue['tracks']>({ toArray: () => [] }),
    })
    const current = partial<Track>({ title: 'Now', author: 'Queen' })

    it('queues what it found for everyone in the call', async () => {
        catalogMock.mockResolvedValue([song('One')])

        const added = await refillFromFocus(
            queue,
            { kind: 'artist', name: 'Queen' },
            current,
            2,
            () => true,
        )

        expect(added).toBe(1)
        expect(addSelectedMock).toHaveBeenCalledTimes(1)
        expect(catalogMock.mock.calls[0][1].memberIds).toEqual([
            'user-1',
            'user-2',
        ])
    })

    it('queues nothing when the session changed during the search', async () => {
        catalogMock.mockResolvedValue([song('One')])

        const added = await refillFromFocus(
            queue,
            { kind: 'dj' },
            current,
            2,
            () => false,
        )

        expect(added).toBe(0)
        expect(addSelectedMock).not.toHaveBeenCalled()
    })
})
