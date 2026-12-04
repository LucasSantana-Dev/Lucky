const prisma = {
    trackHistory: { groupBy: jest.fn() },
    userTrackFeedback: { groupBy: jest.fn() },
}
const getWeeklyRecapMock = jest.fn()
const getRecapHighlightsMock = jest.fn()
const getRecapCardTracksMock = jest.fn()
const fetchCoversMock = jest.fn()
const warnLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => prisma,
    warnLog: (...a: unknown[]) => warnLogMock(...a),
}))

jest.mock('@lucky/shared/services', () => ({
    getWeeklyRecap: (...a: unknown[]) => getWeeklyRecapMock(...a),
    getRecapHighlights: (...a: unknown[]) => getRecapHighlightsMock(...a),
    getRecapCardTracks: (...a: unknown[]) => getRecapCardTracksMock(...a),
}))

jest.mock('./recapCovers', () => ({
    ...jest.requireActual('./recapCovers'),
    fetchCovers: (...a: unknown[]) => fetchCoversMock(...a),
}))

import { translatorFor } from '../../i18n'
import {
    buildMonthEmbed,
    buildMonthHero,
    findMostLiked,
    loadMonthCardData,
    monthCardDue,
    monthHeading,
    monthName,
    renderMonthCard,
    type MonthCardData,
} from './recapMonth'

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 1])
const WINDOW = {
    from: new Date('2026-12-01T00:00:00.000Z'),
    to: new Date('2026-12-27T18:00:00.000Z'),
}
const t = translatorFor('pt-BR')

function recap(plays: number, autoplayPlays = 0) {
    return {
        schemaVersion: 1 as const,
        guildId: 'g-1',
        from: WINDOW.from.toISOString(),
        to: WINDOW.to.toISOString(),
        plays,
        skips: 3,
        autoplayPlays,
        listenedSeconds: 52 * 3600,
        topTracks: [{ title: 'Song', author: 'Artist', plays: 9 }],
        topArtists: [
            { name: 'Rosalía', plays: 30 },
            { name: 'Bad Bunny', plays: 20 },
        ],
    }
}

function guild(members: Record<string, string> = {}) {
    return {
        id: 'g-1',
        name: 'Game Room',
        members: {
            fetch: jest.fn(async (id: string) => {
                if (!(id in members)) throw new Error('Unknown Member')
                return { displayName: members[id] }
            }),
        },
    } as any
}

function data(overrides: Partial<MonthCardData> = {}): MonthCardData {
    return {
        recap: recap(140),
        dj: { name: 'Eliza', requests: 42 },
        requesters: 6,
        top: {
            track: {
                title: 'Lux',
                author: 'Rosalía',
                plays: 9,
                thumbnail: 'https://i.ytimg.com/x.jpg',
            },
            likes: 4,
        },
        ...overrides,
    }
}

beforeEach(() => {
    jest.clearAllMocks()
    delete process.env.WEBAPP_BACKEND_URL
    fetchCoversMock.mockResolvedValue([null])
})

describe('monthCardDue', () => {
    it('is due on the month last Sunday, from the 1st to the boundary', () => {
        expect(monthCardDue(new Date('2026-12-27T18:00:00.000Z'))).toEqual(
            WINDOW,
        )
    })

    it('keeps a month ending on the 31st inside the 30 days of history', () => {
        const boundary = new Date('2027-01-31T18:00:00.000Z')
        expect(monthCardDue(boundary)).toEqual({
            from: new Date('2027-01-02T18:00:00.000Z'),
            to: boundary,
        })
    })

    it('is not due on any earlier Sunday of the month', () => {
        expect(monthCardDue(new Date('2026-12-20T18:00:00.000Z'))).toBeNull()
        expect(monthCardDue(new Date('2026-12-06T18:00:00.000Z'))).toBeNull()
    })
})

describe('monthHeading', () => {
    it('names the server and the month in upper case', () => {
        expect(monthHeading('Game Room', 'DEZEMBRO')).toBe(
            'GAME ROOM · DEZEMBRO',
        )
    })

    it('clips a long server name so the heading fits 28 characters', () => {
        const heading = monthHeading('Palácio do Loló e amigos', 'DEZEMBRO')
        expect(Array.from(heading).length).toBeLessThanOrEqual(28)
        expect(heading.endsWith(' · DEZEMBRO')).toBe(true)
    })

    it('falls back to the month when the name has nothing printable', () => {
        expect(monthHeading('​', 'DEZEMBRO')).toBe('DEZEMBRO')
    })
})

describe('monthName', () => {
    it('writes the month in the guild language', () => {
        const december = new Date('2026-12-01T00:00:00.000Z')
        expect(monthName(december, 'pt-BR')).toBe('dezembro')
        expect(monthName(december, 'en')).toBe('December')
        expect(monthName(december, 'es')).toBe('diciembre')
    })
})

describe('buildMonthHero', () => {
    it('shows hours, plays, requesters, the DJ and the most liked song', () => {
        const hero = buildMonthHero(data(), t)

        expect(hero).toEqual({
            bigValue: '52H',
            bigLabel: 'DE MÚSICA NO SERVIDOR',
            sideStats: [
                { value: '140', label: 'MÚSICAS TOCADAS' },
                { value: '6', label: 'PESSOAS PEDINDO MÚSICA' },
            ],
            topLabel: 'A MAIS CURTIDA DO MÊS',
            playsLabel: 'curtidas',
            personaTitle: 'DJ do mês: Eliza',
            personaLine: 'Pediu 42 músicas, mais que qualquer um por aqui.',
            artistsLabel: 'ARTISTAS DO MÊS',
        })
    })

    it('uses the singular unit for a single like', () => {
        const base = data()
        const hero = buildMonthHero(
            data({ top: { track: base.top!.track, likes: 1 } }),
            t,
        )
        expect(hero.playsLabel).toBe('curtida')
    })

    it('says most played when nobody liked a song', () => {
        const base = data()
        const hero = buildMonthHero(
            data({ top: { track: base.top!.track, likes: null } }),
            t,
        )
        expect(hero.topLabel).toBe('A MAIS TOCADA DO MÊS')
        expect(hero.playsLabel).toBe('vezes')
    })

    it('without a DJ, credits autoplay when it played most songs', () => {
        const hero = buildMonthHero(
            data({ dj: null, recap: recap(100, 70) }),
            t,
        )
        expect(hero.personaTitle).toBe('Mês no autoplay')
        expect(hero.personaLine).toBe('70% das músicas vieram do autoplay.')
    })

    it('without a DJ and with few autoplay picks, calls it a shared queue', () => {
        const hero = buildMonthHero(data({ dj: null, requesters: 9 }), t)
        expect(hero.personaTitle).toBe('Fila dividida')
        expect(hero.personaLine).toBe(
            'Ninguém dominou a fila: 9 pessoas pediram música.',
        )
    })
})

describe('findMostLiked', () => {
    it('picks the most liked song that also played in the window', async () => {
        prisma.userTrackFeedback.groupBy.mockResolvedValue([
            { trackKey: 'gone::nobody', _count: { _all: 5 } },
            { trackKey: 'lux::rosalía', _count: { _all: 3 } },
        ])
        getRecapCardTracksMock.mockResolvedValue([
            { title: 'Song', author: 'Artist', plays: 12, thumbnail: null },
            { title: 'Lux', author: 'Rosalía', plays: 4, thumbnail: 't.jpg' },
        ])

        const top = await findMostLiked('g-1', WINDOW.from, WINDOW.to)

        expect(top).toEqual({
            track: {
                title: 'Lux',
                author: 'Rosalía',
                plays: 4,
                thumbnail: 't.jpg',
            },
            likes: 3,
        })
        expect(prisma.userTrackFeedback.groupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    guildId: 'g-1',
                    feedback: 'like',
                    updatedAt: { gte: WINDOW.from, lt: WINDOW.to },
                    expiresAt: { gt: WINDOW.to },
                },
            }),
        )
    })

    it('is null without likes, and skips the history read', async () => {
        prisma.userTrackFeedback.groupBy.mockResolvedValue([])

        expect(await findMostLiked('g-1', WINDOW.from, WINDOW.to)).toBeNull()
        expect(getRecapCardTracksMock).not.toHaveBeenCalled()
    })
})

describe('loadMonthCardData', () => {
    beforeEach(() => {
        getWeeklyRecapMock.mockResolvedValue(recap(140))
        prisma.trackHistory.groupBy.mockResolvedValue([
            { playedBy: '1' },
            { playedBy: '2' },
        ])
        prisma.userTrackFeedback.groupBy.mockResolvedValue([])
        getRecapCardTracksMock.mockResolvedValue([
            { title: 'Song', author: 'Artist', plays: 9, thumbnail: null },
        ])
    })

    it('names the first DJ still in the server', async () => {
        getRecapHighlightsMock.mockResolvedValue({
            djs: [
                { userId: 'left', requests: 50 },
                { userId: '2', requests: 30 },
            ],
            milestone: null,
        })

        const result = await loadMonthCardData(guild({ '2': 'Eliza' }), WINDOW)

        expect(result.dj).toEqual({ name: 'Eliza', requests: 30 })
        expect(result.requesters).toBe(2)
        expect(result.top).toEqual({
            track: {
                title: 'Song',
                author: 'Artist',
                plays: 9,
                thumbnail: null,
            },
            likes: null,
        })
    })

    it('drops the optional parts when their reads fail', async () => {
        getRecapHighlightsMock.mockRejectedValue(new Error('db'))
        prisma.trackHistory.groupBy.mockRejectedValue(new Error('db'))

        const result = await loadMonthCardData(guild(), WINDOW)

        expect(result.dj).toBeNull()
        expect(result.requesters).toBe(0)
        expect(warnLogMock).toHaveBeenCalledTimes(2)
    })
})

describe('renderMonthCard', () => {
    it('sends the story card payload and returns the JPEG', async () => {
        const render = jest.fn().mockResolvedValue({ ok: true, jpeg: JPEG })
        fetchCoversMock.mockResolvedValue(['data:cover'])

        const result = await renderMonthCard(guild(), WINDOW, t, 'pt-BR', {
            load: async () => data(),
            render,
        })

        expect(result).toEqual({ jpeg: JPEG, plays: 140, name: 'dezembro' })
        const payload = render.mock.calls[0][0]
        expect(payload.heading).toBe('GAME ROOM · DEZEMBRO')
        expect(payload.topTracks).toEqual([
            { title: 'Lux', author: 'Rosalía', plays: 4, cover: 'data:cover' },
        ])
        expect(payload.topArtists).toEqual(recap(140).topArtists)
        expect(payload.hero.personaTitle).toBe('DJ do mês: Eliza')
    })

    it('leaves a quiet month out without rendering', async () => {
        const render = jest.fn()

        const result = await renderMonthCard(guild(), WINDOW, t, 'pt-BR', {
            load: async () => data({ recap: recap(19) }),
            render,
        })

        expect(result).toBeNull()
        expect(render).not.toHaveBeenCalled()
    })

    it('draws a month with exactly the minimum plays', async () => {
        const render = jest.fn().mockResolvedValue({ ok: true, jpeg: JPEG })

        const result = await renderMonthCard(guild(), WINDOW, t, 'pt-BR', {
            load: async () => data({ recap: recap(20) }),
            render,
        })

        expect(result?.plays).toBe(20)
        expect(render).toHaveBeenCalledTimes(1)
    })

    it('returns null, never throws, when loading or rendering fails', async () => {
        expect(
            await renderMonthCard(guild(), WINDOW, t, 'pt-BR', {
                load: async () => {
                    throw new Error('db')
                },
            }),
        ).toBeNull()
        expect(
            await renderMonthCard(guild(), WINDOW, t, 'pt-BR', {
                load: async () => data(),
                render: async () => ({ ok: false, reason: 'timeout' }),
            }),
        ).toBeNull()
    })
})

describe('buildMonthEmbed', () => {
    it('titles the portrait and links the invite when a backend is set', () => {
        process.env.WEBAPP_BACKEND_URL = 'https://lucky.example'

        const embed = buildMonthEmbed(t, 'dezembro').toJSON()

        expect(embed.title).toBe('O retrato de dezembro do servidor')
        expect(embed.description).toContain(
            'https://lucky.example/invite?utm_source=recap&utm_medium=month',
        )
    })

    it('leaves the invite out without a backend', () => {
        expect(buildMonthEmbed(t, 'dezembro').toJSON().description).toBe(
            t('music.recap.month.embedBody'),
        )
    })
})
