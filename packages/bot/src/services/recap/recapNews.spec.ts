import type { TFunction } from 'i18next'
import type { RecapPayload } from '@lucky/shared/services'
import { buildRecapEmbed } from './recapEmbed'
import { getFrontendOrigin, recapNewsLine } from './recapNews'

const t = ((key: string, options?: Record<string, unknown>) =>
    options ? `${key} ${JSON.stringify(options)}` : key) as unknown as TFunction

const ORIGIN = 'https://lucky.example'

describe('recapNewsLine', () => {
    it('shows on the recap that closes in the announcement week', () => {
        expect(
            recapNewsLine({ to: '2026-12-06T18:00:00.000Z' }, t, ORIGIN),
        ).toBe('music.recap.newsPanel {"url":"https://lucky.example/music"}')
    })

    it('stays off before and after that week', () => {
        expect(
            recapNewsLine({ to: '2026-11-29T18:00:00.000Z' }, t, ORIGIN),
        ).toBeNull()
        expect(
            recapNewsLine({ to: '2026-12-07T00:00:00.000Z' }, t, ORIGIN),
        ).toBeNull()
        expect(
            recapNewsLine({ to: '2026-12-13T18:00:00.000Z' }, t, ORIGIN),
        ).toBeNull()
    })

    it('stays off without a dashboard or with a bad date', () => {
        expect(
            recapNewsLine({ to: '2026-12-06T18:00:00.000Z' }, t, null),
        ).toBeNull()
        expect(recapNewsLine({ to: 'nope' }, t, ORIGIN)).toBeNull()
    })
})

describe('getFrontendOrigin', () => {
    const before = process.env.WEBAPP_FRONTEND_URL
    afterEach(() => {
        if (before === undefined) delete process.env.WEBAPP_FRONTEND_URL
        else process.env.WEBAPP_FRONTEND_URL = before
    })

    it('keeps only the origin of an http(s) URL', () => {
        process.env.WEBAPP_FRONTEND_URL = 'https://lucky.example/some/path'
        expect(getFrontendOrigin()).toBe('https://lucky.example')
    })

    it('is null when unset, blank or not http(s)', () => {
        delete process.env.WEBAPP_FRONTEND_URL
        expect(getFrontendOrigin()).toBeNull()
        process.env.WEBAPP_FRONTEND_URL = '   '
        expect(getFrontendOrigin()).toBeNull()
        process.env.WEBAPP_FRONTEND_URL = 'javascript:alert(1)'
        expect(getFrontendOrigin()).toBeNull()
        process.env.WEBAPP_FRONTEND_URL = 'not a url'
        expect(getFrontendOrigin()).toBeNull()
    })
})

describe('buildRecapEmbed news field', () => {
    const recap: RecapPayload = {
        schemaVersion: 1,
        guildId: 'g-1',
        from: '2026-11-29T18:00:00.000Z',
        to: '2026-12-06T18:00:00.000Z',
        plays: 20,
        skips: 3,
        autoplayPlays: 13,
        listenedSeconds: 3600,
        topTracks: [{ title: 'Song', author: 'Artist', plays: 4 }],
        topArtists: [{ name: 'Artist', plays: 6 }],
    }
    const before = process.env.WEBAPP_FRONTEND_URL
    afterEach(() => {
        if (before === undefined) delete process.env.WEBAPP_FRONTEND_URL
        else process.env.WEBAPP_FRONTEND_URL = before
    })

    it('adds the news as the last field in the announcement week', () => {
        process.env.WEBAPP_FRONTEND_URL = ORIGIN
        const fields = buildRecapEmbed(recap, t).toJSON().fields ?? []
        expect(fields.at(-1)).toEqual({
            name: 'music.recap.newsName',
            value: 'music.recap.newsPanel {"url":"https://lucky.example/music"}',
            inline: false,
        })
    })

    it('leaves the recap as it was in any other week', () => {
        process.env.WEBAPP_FRONTEND_URL = ORIGIN
        const fields =
            buildRecapEmbed(
                { ...recap, to: '2026-12-13T18:00:00.000Z' },
                t,
            ).toJSON().fields ?? []
        expect(fields.map((f) => f.name)).not.toContain('music.recap.newsName')
    })
})
