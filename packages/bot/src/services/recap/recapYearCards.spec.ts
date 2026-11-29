import type { YearRecapPayload } from '@lucky/shared/services'

const getRecapCardTracksMock = jest.fn()
const fetchCoversMock = jest.fn()
const requestRecapCardMock = jest.fn()
const renderEnabledMock = jest.fn(() => true)

jest.mock('@lucky/shared/services', () => ({
    getRecapCardTracks: (...a: unknown[]) => getRecapCardTracksMock(...a),
}))
jest.mock('@lucky/shared/utils', () => ({ warnLog: jest.fn() }))
jest.mock('../../config/featureFlags', () => ({
    isRecapRenderEnabled: () => renderEnabledMock(),
}))
jest.mock('./recapIdentity', () => ({
    recapIdentity: {
        track: (title: string, author: string) => ({
            key: `${title.toLowerCase()}::${author.toLowerCase()}`,
            title,
            author,
        }),
    },
}))
jest.mock('./recapCovers', () => ({
    fetchCovers: (...a: unknown[]) => fetchCoversMock(...a),
    sanitizeCardText: (s: string) => s,
}))
jest.mock('./recapRenderClient', () => ({
    requestRecapCard: (...a: unknown[]) => requestRecapCardMock(...a),
}))

import {
    buildYearCardPayloads,
    renderYearCards,
    yearHours,
    yearPersona,
} from './recapYearCards'

const t = ((key: string, vars?: Record<string, unknown>) =>
    vars ? `${key} ${JSON.stringify(vars)}` : key) as never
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
    })

    it('renders the story card, then the grid', async () => {
        requestRecapCardMock
            .mockResolvedValueOnce({ ok: true, jpeg: Buffer.from('h') })
            .mockResolvedValueOnce({ ok: false, reason: 'timeout' })

        const cards = await renderYearCards(year(), t, NOW)

        expect(cards.hero?.toString()).toBe('h')
        expect(cards.grid).toBeNull()
        expect(requestRecapCardMock.mock.calls[0][0]).toHaveProperty('hero')
    })

    it('skips rendering when the sidecar is off or nothing ranked', async () => {
        renderEnabledMock.mockReturnValue(false)
        expect(await renderYearCards(year(), t, NOW)).toEqual({
            hero: null,
            grid: null,
        })
        renderEnabledMock.mockReturnValue(true)
        expect(await renderYearCards(year({ topTracks: [] }), t, NOW)).toEqual({
            hero: null,
            grid: null,
        })
        expect(requestRecapCardMock).not.toHaveBeenCalled()
    })
})
