import { partial } from '../../../tests/utils/partial.js'
import type { YearRecapPayload } from '@lucky/shared/services'

jest.mock('@lucky/shared/constants', () => ({
    COLOR: { LUCKY_PURPLE: 0x8b5cf6 },
}))
jest.mock('../../functions/music/recapOffButton', () => ({
    RECAP_OFF_BUTTON_ID: 'recap_off',
}))
import {
    buildYearRecapMessage,
    buildYearRecapEmbed,
    buildYearRecapRow,
    isPartialYear,
    RECAP_YEAR_MIX_BUTTON_ID,
} from './recapYear'
import { yearRecapDue } from './recapWindow'

const t = partial((key: string, vars?: Record<string, unknown>) =>
    vars ? `${key} ${JSON.stringify(vars)}` : key,
)

function year(overrides: Partial<YearRecapPayload> = {}): YearRecapPayload {
    return {
        year: 2026,
        guildId: 'g-1',
        from: '2026-11-01T18:00:00.000Z',
        to: '2026-12-06T18:00:00.000Z',
        weeks: 5,
        artistCount: 30,
        plays: 120,
        skips: 3,
        autoplayPlays: 10,
        listenedSeconds: 7380,
        topTracks: [
            { title: 'Song\nfake', author: 'A*', plays: 9 },
            { title: 'Two', author: 'B', plays: 5 },
        ],
        topArtists: [{ name: 'A', plays: 9 }],
        busiestWeek: { to: '2026-11-22T18:00:00.000Z', plays: 40 },
        ...overrides,
    }
}

describe('yearRecapDue', () => {
    it('is the year on boundaries from December 13 only', () => {
        expect(yearRecapDue(new Date('2026-12-06T18:00:00Z'))).toBeNull()
        expect(yearRecapDue(new Date('2026-12-13T18:00:00Z'))).toBe(2026)
        expect(yearRecapDue(new Date('2026-12-27T18:00:00Z'))).toBe(2026)
        expect(yearRecapDue(new Date('2026-11-29T18:00:00Z'))).toBeNull()
        expect(yearRecapDue(new Date('2027-01-03T18:00:00Z'))).toBeNull()
    })
})

describe('buildYearRecapEmbed', () => {
    it('says the year is partial when the history starts late', () => {
        expect(isPartialYear(year())).toBe(true)
        expect(isPartialYear(year({ from: '2026-01-04T18:00:00Z' }))).toBe(
            false,
        )
        const json = buildYearRecapEmbed(year(), t).toJSON()
        expect(json.description).toContain('music.recap.yearPartial')
        expect(json.description).toContain('<t:1793556000:D>')
        expect(json.description).toContain('"year":2027')
    })

    it('shows the full period when the year is covered', () => {
        const json = buildYearRecapEmbed(
            year({ from: '2026-01-04T18:00:00Z' }),
            t,
        ).toJSON()
        expect(json.description).toContain('music.recap.yearPeriod')
    })

    it('lists totals, the busiest week and safe top lists', () => {
        const json = buildYearRecapEmbed(year(), t).toJSON()
        const fields = json.fields ?? []
        expect(fields.map((f) => f.name)).toEqual([
            'music.recap.yearPlaysName',
            'music.recap.listenedName',
            'music.recap.yearBusiestName',
            'music.recap.yearTopTracksName',
            'music.recap.yearTopArtistsName',
        ])
        expect(fields[1].value).toBe('2h 3m')
        expect(fields[3].value).toBe(
            '🥇 Song fake (A\\*) · ×9\n🥈 Two (B) · ×5',
        )
    })

    it('leaves out the busiest week and empty lists for one week', () => {
        const json = buildYearRecapEmbed(
            year({ weeks: 1, topTracks: [], topArtists: [] }),
            t,
        ).toJSON()
        expect((json.fields ?? []).map((f) => f.name)).toEqual([
            'music.recap.yearPlaysName',
            'music.recap.listenedName',
        ])
    })
})

describe('buildYearRecapRow', () => {
    it('has my retrospective, the year mix, how we count and the off button', () => {
        const ids = buildYearRecapRow(t)
            .toJSON()
            .components.map((c) => ('custom_id' in c ? c.custom_id : null))
        expect(ids).toEqual([
            'recap_year_mine',
            RECAP_YEAR_MIX_BUTTON_ID,
            'recap_year_how',
            'recap_off',
        ])
    })
})

describe('buildYearRecapMessage', () => {
    it('falls back to the text embed without the story card', () => {
        const message = buildYearRecapMessage(year(), t, {
            hero: null,
            sound: Buffer.from('s'),
            grid: Buffer.from('g'),
        })
        expect(message.files).toEqual([])
        expect(message.embeds).toHaveLength(1)
        expect(message.embeds[0].toJSON().fields?.length).toBeGreaterThan(0)
    })

    it('puts the story card and the grid in two image embeds', () => {
        const message = buildYearRecapMessage(year(), t, {
            hero: Buffer.from('h'),
            sound: null,
            grid: Buffer.from('g'),
        })
        const [head, grid] = message.embeds.map((e) => e.toJSON())
        expect(head.image?.url).toBe('attachment://retrospectiva.jpg')
        expect(head.fields).toBeUndefined()
        expect(head.footer).toBeUndefined()
        expect(grid.image?.url).toBe('attachment://retrospectiva-top.jpg')
        expect(grid.footer?.text).toContain('music.recap.offHint')
        expect(message.files.map((f) => f.name)).toEqual([
            'retrospectiva.jpg',
            'retrospectiva-top.jpg',
        ])
    })

    it('puts the sound card between the story card and the grid', () => {
        const message = buildYearRecapMessage(year(), t, {
            hero: Buffer.from('h'),
            sound: Buffer.from('s'),
            grid: Buffer.from('g'),
        })
        expect(message.embeds.map((e) => e.toJSON().image?.url)).toEqual([
            'attachment://retrospectiva.jpg',
            'attachment://retrospectiva-som.jpg',
            'attachment://retrospectiva-top.jpg',
        ])
        expect(message.embeds[2].toJSON().footer?.text).toContain(
            'music.recap.offHint',
        )
    })
})
