import { partial } from '../../../tests/utils/partial.js'
import type { YearRecapPayload } from '@lucky/shared/services'

const getRecapCardTracksMock = jest.fn()
const fetchCoversMock = jest.fn()
const requestRecapCardMock = jest.fn()
const renderEnabledMock = jest.fn(() => true)
const lookupSoundMock = jest.fn()
const NO_SOUND = { genres: [], album: null, artistPhotos: [], trackCovers: [] }

jest.mock('@lucky/shared/services', () => ({
    getRecapCardTracks: (...a: unknown[]) => getRecapCardTracksMock(...a),
}))
jest.mock('@lucky/shared/utils', () => ({ warnLog: jest.fn() }))
jest.mock('../../config/featureFlags', () => ({
    isRecapRenderEnabled: () => renderEnabledMock(),
}))
jest.mock('@lucky/shared/services/render/recapIdentity', () => ({
    recapIdentity: {
        track: (title: string, author: string) => ({
            key: `${title.toLowerCase()}::${author.toLowerCase()}`,
            title,
            author,
        }),
    },
}))
jest.mock('@lucky/shared/services/render/recapCovers', () => ({
    fetchCovers: (...a: unknown[]) => fetchCoversMock(...a),
    sanitizeCardText: (s: string) => s,
}))
jest.mock('./recapYearSound', () => ({
    PHOTO_ARTISTS: 5,
    lookupYearSound: (...a: unknown[]) => lookupSoundMock(...a),
}))
jest.mock('@lucky/shared/services/render/recapRenderClient', () => ({
    requestRecapCard: (...a: unknown[]) => requestRecapCardMock(...a),
}))

import {
    buildYearCardPayloads,
    renderYearCards,
    yearHours,
    yearPersona,
} from './recapYearCards'

const t = partial((key: string, vars?: Record<string, unknown>) =>
    vars ? `${key} ${JSON.stringify(vars)}` : key,
)
const NOW = new Date('2026-12-13T18:00:00Z')

function year(overrides: Partial<YearRecapPayload> = {}): YearRecapPayload {
    return {
        year: 2026,
        guildId: 'g-1',
        from: '2026-11-01T18:00:00.000Z',
        to: '2026-12-13T18:00:00.000Z',
        weeks: 6,
        plays: 100,
        skips: 5,
        autoplayPlays: 30,
        listenedSeconds: 187_200,
        artistCount: 40,
        topTracks: [
            { title: 'Song', author: 'A', plays: 9 },
            { title: 'Two', author: 'B', plays: 5 },
        ],
        topArtists: [
            { name: 'A', plays: 10 },
            { name: 'B', plays: 8 },
        ],
        busiestWeek: null,
        ...overrides,
    }
}

describe('yearPersona', () => {
    it('is loyal when one artist is a quarter of the requests', () => {
        expect(
            yearPersona(year({ topArtists: [{ name: 'A', plays: 20 }] })),
        ).toEqual({ persona: 'loyal', vars: { artist: 'A', percent: 29 } })
    })

    it.each([
        [{ autoplayPlays: 60 }, 'autoplay'],
        [{ skips: 30 }, 'picky'],
        [{ autoplayPlays: 10 }, 'dj'],
        [{}, 'eclectic'],
    ])('rules in order: %j is %s', (overrides, persona) => {
        expect(yearPersona(year(overrides)).persona).toBe(persona)
    })
})

describe('yearHours', () => {
    it('shows hours, or minutes under an hour', () => {
        expect(yearHours(187_200)).toBe('52H')
        expect(yearHours(1_800)).toBe('30MIN')
    })
})

describe('buildYearCardPayloads', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        getRecapCardTracksMock.mockResolvedValue([
            { title: 'song', author: 'a', plays: 3, thumbnail: 'https://x/1' },
        ])
        fetchCoversMock.mockResolvedValue(['B64'])
        lookupSoundMock.mockResolvedValue(NO_SOUND)
    })

    it('finds covers among recent plays and builds both cards', async () => {
        const { hero, grid } = await buildYearCardPayloads(year(), t, NOW)

        expect(getRecapCardTracksMock).toHaveBeenCalledWith(
            'g-1',
            new Date('2026-11-13T18:00:00Z'),
            NOW,
            expect.anything(),
            200,
        )
        expect(fetchCoversMock).toHaveBeenCalledWith(['https://x/1'])
        expect(hero.topTracks).toEqual([
            { title: 'Song', author: 'A', plays: 9, cover: 'B64' },
        ])
        expect(hero.heading).toContain('music.recap.yearCardHeading')
        expect(hero.hero).toMatchObject({
            bigValue: '52H',
            sideStats: [{ value: '100' }, { value: '70%' }],
        })
        expect(grid.topTracks).toHaveLength(2)
        expect(grid.topTracks[1]).not.toHaveProperty('cover')
        expect(grid).not.toHaveProperty('hero')
    })

    it('prefers Spotify album art and builds the sound card', async () => {
        lookupSoundMock.mockResolvedValue({
            genres: [{ name: 'pop punk', percent: 41 }],
            album: {
                title: 'Enema',
                artist: 'A',
                plays: 12,
                coverUrl: 'https://album',
            },
            artistPhotos: ['https://photo-a', null],
            trackCovers: [null, 'https://art-2'],
        })
        fetchCoversMock
            .mockResolvedValueOnce(['TRACK1', 'TRACK2'])
            .mockResolvedValueOnce(['ALBUM', 'PHOTO_A', null])

        const { sound, grid } = await buildYearCardPayloads(year(), t, NOW)

        expect(fetchCoversMock.mock.calls[0][0]).toEqual([
            'https://x/1',
            'https://art-2',
        ])
        expect(fetchCoversMock.mock.calls[1][0]).toEqual([
            'https://album',
            'https://photo-a',
            null,
        ])
        expect(grid.topTracks.map((t) => t.cover)).toEqual(['TRACK1', 'TRACK2'])
        expect(sound?.heading).toContain('music.recap.yearSoundHeading')
        expect(sound?.topTracks).toEqual([])
        expect(sound?.topArtists).toEqual([
            { name: 'A', plays: 10, photo: 'PHOTO_A' },
            { name: 'B', plays: 8 },
        ])
        expect(sound?.sound).toMatchObject({
            genres: [{ name: 'POP PUNK', percent: 41 }],
            album: { title: 'Enema', artist: 'A', plays: 12, cover: 'ALBUM' },
        })
    })

    it('leaves the sound card out without genres or an album', async () => {
        const { sound } = await buildYearCardPayloads(year(), t, NOW)
        expect(sound).toBeNull()
    })

    it('still builds the cards when the cover lookup fails', async () => {
        getRecapCardTracksMock.mockRejectedValue(new Error('db'))
        fetchCoversMock.mockResolvedValue([])

        const { grid } = await buildYearCardPayloads(year(), t, NOW)

        expect(grid.topTracks.every((t) => !('cover' in t))).toBe(true)
    })
})

describe('renderYearCards', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        renderEnabledMock.mockReturnValue(true)
        getRecapCardTracksMock.mockResolvedValue([])
        fetchCoversMock.mockResolvedValue([])
        lookupSoundMock.mockResolvedValue(NO_SOUND)
    })

    it('renders the story card, then the grid', async () => {
        requestRecapCardMock
            .mockResolvedValueOnce({ ok: true, jpeg: Buffer.from('h') })
            .mockResolvedValueOnce({ ok: false, reason: 'timeout' })

        const cards = await renderYearCards(year(), t, NOW)

        expect(cards.hero?.toString()).toBe('h')
        expect(cards.sound).toBeNull()
        expect(cards.grid).toBeNull()
        expect(requestRecapCardMock).toHaveBeenCalledTimes(2)
        expect(requestRecapCardMock.mock.calls[0][0]).toHaveProperty('hero')
    })

    it('skips rendering when the sidecar is off or nothing ranked', async () => {
        renderEnabledMock.mockReturnValue(false)
        expect(await renderYearCards(year(), t, NOW)).toEqual({
            hero: null,
            sound: null,
            grid: null,
        })
        renderEnabledMock.mockReturnValue(true)
        expect(await renderYearCards(year({ topTracks: [] }), t, NOW)).toEqual({
            hero: null,
            sound: null,
            grid: null,
        })
        expect(requestRecapCardMock).not.toHaveBeenCalled()
    })
})
