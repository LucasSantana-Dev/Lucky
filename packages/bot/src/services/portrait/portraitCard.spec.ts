const getMemberRecapMock = jest.fn()
const getMemberCardTracksMock = jest.fn()
const requestRecapCardMock = jest.fn()
const fetchCoversMock = jest.fn()
const warnLogMock = jest.fn()
const renderEnabledMock = jest.fn()

jest.mock('@lucky/shared/services', () => ({
    getMemberRecap: (...a: unknown[]) => getMemberRecapMock(...a),
    getMemberCardTracks: (...a: unknown[]) => getMemberCardTracksMock(...a),
}))
jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...a: unknown[]) => warnLogMock(...a),
}))
jest.mock('../../config/featureFlags', () => ({
    isRecapRenderEnabled: () => renderEnabledMock(),
}))
jest.mock('../recap/recapRenderClient', () => ({
    requestRecapCard: (...a: unknown[]) => requestRecapCardMock(...a),
}))
jest.mock('../recap/recapCovers', () => ({
    fetchCovers: (...a: unknown[]) => fetchCoversMock(...a),
    sanitizeCardText: (text: string, max = 200) =>
        Array.from(text).slice(0, max).join(''),
}))
jest.mock('../recap/recapYearCards', () => ({
    yearHours: (seconds: number) => `${Math.floor(seconds / 3600)}H`,
}))
jest.mock('../recap/recapIdentity', () => ({ recapIdentity: {} }))

import {
    MIN_PORTRAIT_PLAYS,
    PORTRAIT_WINDOW_DAYS,
    portraitPersona,
    renderPortrait,
} from './portraitCard'

const NOW = new Date('2026-12-03T20:00:00.000Z')
const t = ((key: string, opts?: Record<string, unknown>) =>
    opts ? `${key} ${JSON.stringify(opts)}` : key) as never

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

describe('renderPortrait', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        renderEnabledMock.mockReturnValue(true)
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
        const result = await renderPortrait('u1', 'Lucas Santana', 'g1', t, NOW)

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
            heading: 'music.portrait.card.heading {"name":"LUCAS SANT"}',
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
            sideStats: [
                { value: '20', label: 'music.portrait.card.playsLabel' },
                { value: '90%', label: 'music.portrait.card.finishedLabel' },
            ],
            personaTitle: 'music.portrait.persona.explorer.title',
        })
    })

    it('needs enough requests and never calls the renderer without them', async () => {
        getMemberRecapMock.mockResolvedValue(
            recap({ plays: MIN_PORTRAIT_PLAYS - 1 }),
        )

        await expect(
            renderPortrait('u1', 'Luk', 'g1', t, NOW),
        ).resolves.toEqual({
            ok: false,
            reason: 'not_enough',
            plays: MIN_PORTRAIT_PLAYS - 1,
        })
        expect(requestRecapCardMock).not.toHaveBeenCalled()
    })

    it('is unavailable when the renderer is off or fails', async () => {
        renderEnabledMock.mockReturnValue(false)
        await expect(
            renderPortrait('u1', 'Luk', 'g1', t, NOW),
        ).resolves.toMatchObject({ ok: false, reason: 'unavailable' })

        renderEnabledMock.mockReturnValue(true)
        requestRecapCardMock.mockResolvedValue({ ok: false, reason: 'timeout' })
        await expect(
            renderPortrait('u1', 'Luk', 'g1', t, NOW),
        ).resolves.toMatchObject({ ok: false, reason: 'unavailable' })
    })

    it('renders without a cover when the cover lookup fails', async () => {
        fetchCoversMock.mockRejectedValue(new Error('cover'))

        await renderPortrait('u1', 'Luk', 'g1', t, NOW)

        const [top] = requestRecapCardMock.mock.calls[0][0].topTracks
        expect(top.cover).toBeUndefined()
        expect(top.title).toBeTruthy()
    })

    it('keeps the recap #1 when the card track lookup fails', async () => {
        getMemberCardTracksMock.mockRejectedValue(new Error('db'))

        await renderPortrait('u1', 'Luk', 'g1', t, NOW)

        expect(requestRecapCardMock.mock.calls[0][0].topTracks).toEqual([
            { title: 'Song', author: 'Artist A', plays: 4 },
        ])
    })

    it('never throws', async () => {
        getMemberRecapMock.mockRejectedValue(new Error('db down'))

        await expect(
            renderPortrait('u1', 'Luk', 'g1', t, NOW),
        ).resolves.toEqual({ ok: false, reason: 'unavailable', plays: 0 })
    })
})
