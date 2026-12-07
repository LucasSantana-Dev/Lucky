import { describe, expect, it, jest, beforeEach } from '@jest/globals'

type AnyMock = jest.Mock<(...args: any[]) => any>
const getMemberRecapMock = jest.fn() as AnyMock
const getMemberCardTracksMock = jest.fn() as AnyMock
const requestRecapCardMock = jest.fn() as AnyMock
const fetchCoversMock = jest.fn() as AnyMock
const warnLogMock = jest.fn() as AnyMock

jest.mock('../weeklyRecap', () => ({
    getMemberRecap: (...a: unknown[]) => getMemberRecapMock(...a),
    getMemberCardTracks: (...a: unknown[]) => getMemberCardTracksMock(...a),
}))
jest.mock('../../utils/general/log', () => ({
    warnLog: (...a: unknown[]) => warnLogMock(...a),
}))
jest.mock('./recapRenderClient', () => ({
    requestRecapCard: (...a: unknown[]) => requestRecapCardMock(...a),
}))
jest.mock('./recapCovers', () => ({
    fetchCovers: (...a: unknown[]) => fetchCoversMock(...a),
    sanitizeCardText: (text: string, max = 200) =>
        Array.from(text).slice(0, max).join(''),
}))
jest.mock('./recapIdentity', () => ({ recapIdentity: {} }))

import {
    MIN_PORTRAIT_PLAYS,
    PORTRAIT_WINDOW_DAYS,
    portraitWindow,
    buildPortraitHero,
    portraitPersona,
    renderPortrait,
} from './portraitCard'

const NOW = new Date('2026-12-03T20:00:00.000Z')

function recap(overrides: Record<string, unknown> = {}) {
    return {
        from: '2026-11-03T20:00:00.000Z',
        to: '2026-12-03T20:00:00.000Z',
        plays: 20,
        skips: 2,
        autoplayPlays: 0,
        listenedSeconds: 7200,
        topTracks: [{ title: 'Song', author: 'Artist A', plays: 4 }],
        topArtists: [
            { name: 'Artist A', plays: 4 },
            { name: 'Artist B', plays: 3 },
        ],
        ...overrides,
    }
}

describe('portraitPersona', () => {
    it('is loyal when one artist is a quarter of the requests', () => {
        expect(
            portraitPersona(
                recap({ topArtists: [{ name: 'A', plays: 5 }] }) as never,
            ),
        ).toEqual({ persona: 'loyal', vars: { artist: 'A', percent: 25 } })
    })

    it('is picky when a quarter of the requests were skipped', () => {
        expect(portraitPersona(recap({ skips: 10 }) as never)).toEqual({
            persona: 'picky',
            vars: { every: 2 },
        })
    })

    it('compares the quarter before rounding', () => {
        // 49 of 200 is 24.5%: rounds to 25 but is under a quarter.
        expect(
            portraitPersona(
                recap({
                    plays: 200,
                    skips: 49,
                    topArtists: [{ name: 'A', plays: 49 }],
                }) as never,
            ).persona,
        ).toBe('explorer')
    })

    it('is an explorer otherwise', () => {
        expect(portraitPersona(recap() as never).persona).toBe('explorer')
    })
})

describe('portrait text in other languages', () => {
    it('fills the loyal line in English and Spanish', () => {
        const recapLoyal = recap({
            topArtists: [{ name: 'A', plays: 10 }],
        }) as never
        expect(buildPortraitHero(recapLoyal, 'en').personaLine).toBe(
            'A was 50% of everything you requested.',
        )
        expect(buildPortraitHero(recapLoyal, 'es')).toMatchObject({
            personaTitle: 'Fan incondicional',
            personaLine: 'A fue el 50% de todo lo que pediste.',
        })
    })
})

describe('renderPortrait', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        getMemberRecapMock.mockResolvedValue(recap())
        getMemberCardTracksMock.mockResolvedValue([
            {
                title: 'Song',
                author: 'Artist A',
                plays: 4,
                thumbnail: 'https://i.ytimg.com/a.jpg',
            },
        ])
        fetchCoversMock.mockResolvedValue(['b64cover'])
        requestRecapCardMock.mockResolvedValue({
            ok: true,
            jpeg: Buffer.from('jpeg'),
        })
    })

    it('reads the member requests of the last 30 days and renders the story card', async () => {
        const result = await renderPortrait(
            'u1',
            'Lucas Santana',
            'g1',
            'pt-BR',
            { now: NOW },
        )

        expect(result).toEqual({
            ok: true,
            jpeg: Buffer.from('jpeg'),
            plays: 20,
        })
        const [userId, from, to] = getMemberRecapMock.mock.calls[0]
        expect(userId).toBe('u1')
        expect(to).toEqual(NOW)
        expect(NOW.getTime() - from.getTime()).toBe(
            PORTRAIT_WINDOW_DAYS * 24 * 60 * 60 * 1000,
        )
        const payload = requestRecapCardMock.mock.calls[0][0]
        expect(payload).toMatchObject({
            schemaVersion: 1,
            guildId: 'g1',
            autoplayPlays: 0,
            heading: 'RETRATO MUSICAL · LUCAS SANT',
            topTracks: [
                {
                    title: 'Song',
                    author: 'Artist A',
                    plays: 4,
                    cover: 'b64cover',
                },
            ],
        })
        expect(payload.hero).toMatchObject({
            bigValue: '2H',
            personaLine: 'Nenhum artista passou de um quarto dos seus pedidos.',
            sideStats: [
                { value: '20', label: 'MÚSICAS PEDIDAS' },
                { value: '90%', label: 'OUVIDAS ATÉ O FIM' },
            ],
            personaTitle: 'Explorador',
        })
    })

    it('draws the yearly card from the requests in one guild', async () => {
        await renderPortrait('u1', 'Luk', 'g1', 'pt-BR', {
            now: NOW,
            year: { year: NOW.getUTCFullYear(), guildId: 'g1' },
        })

        const call = getMemberRecapMock.mock.calls[0]
        expect(call[5]).toBe('g1')
        expect(getMemberCardTracksMock.mock.calls[0][5]).toBe('g1')
        expect(requestRecapCardMock.mock.calls[0][0]).toMatchObject({
            heading: `MEU ${NOW.getUTCFullYear()} · LUK`,
        })
    })

    it('needs enough requests and never calls the renderer without them', async () => {
        getMemberRecapMock.mockResolvedValue(
            recap({ plays: MIN_PORTRAIT_PLAYS - 1 }),
        )

        await expect(
            renderPortrait('u1', 'Luk', 'g1', 'pt-BR', { now: NOW }),
        ).resolves.toEqual({
            ok: false,
            reason: 'not_enough',
            plays: MIN_PORTRAIT_PLAYS - 1,
        })
        expect(requestRecapCardMock).not.toHaveBeenCalled()
    })

    it('is unavailable when the renderer is off or fails', async () => {
        await expect(
            renderPortrait('u1', 'Luk', 'g1', 'pt-BR', {
                now: NOW,
                renderEnabled: false,
            }),
        ).resolves.toMatchObject({ ok: false, reason: 'unavailable' })
        expect(requestRecapCardMock).not.toHaveBeenCalled()

        requestRecapCardMock.mockResolvedValue({ ok: false, reason: 'timeout' })
        await expect(
            renderPortrait('u1', 'Luk', 'g1', 'pt-BR', { now: NOW }),
        ).resolves.toMatchObject({ ok: false, reason: 'unavailable' })
    })

    it('renders without a cover when the cover lookup fails', async () => {
        fetchCoversMock.mockRejectedValue(new Error('cover'))

        await renderPortrait('u1', 'Luk', 'g1', 'pt-BR', { now: NOW })

        const [top] = requestRecapCardMock.mock.calls[0][0].topTracks
        expect(top.cover).toBeUndefined()
        expect(top.title).toBeTruthy()
    })

    it('keeps the recap #1 when the card track lookup fails', async () => {
        getMemberCardTracksMock.mockRejectedValue(new Error('db'))

        await renderPortrait('u1', 'Luk', 'g1', 'pt-BR', { now: NOW })

        expect(requestRecapCardMock.mock.calls[0][0].topTracks).toEqual([
            { title: 'Song', author: 'Artist A', plays: 4 },
        ])
    })

    it('never throws', async () => {
        getMemberRecapMock.mockRejectedValue(new Error('db down'))

        await expect(
            renderPortrait('u1', 'Luk', 'g1', 'pt-BR', { now: NOW }),
        ).resolves.toEqual({ ok: false, reason: 'unavailable', plays: 0 })
    })
})

describe('portraitWindow', () => {
    const DAY = 24 * 60 * 60 * 1000

    it('is the last 30 days without a year', () => {
        const now = new Date('2026-12-13T18:00:00Z')
        const { from, to } = portraitWindow(now)
        expect(to).toEqual(now)
        expect(now.getTime() - from.getTime()).toBe(30 * DAY)
    })

    it('stays inside the year in January and in early January', () => {
        const jan = portraitWindow(new Date('2027-01-10T00:00:00Z'), 2026)
        expect(jan.to).toEqual(new Date('2027-01-01T00:00:00Z'))
        expect(jan.from).toEqual(new Date('2026-12-11T00:00:00Z'))

        const early = portraitWindow(new Date('2026-01-05T00:00:00Z'), 2026)
        expect(early.from).toEqual(new Date('2026-01-01T00:00:00Z'))
    })

    it('is empty once the year is long gone', () => {
        const { from, to } = portraitWindow(
            new Date('2027-03-01T00:00:00Z'),
            2026,
        )
        expect(from).toEqual(to)
    })
})
