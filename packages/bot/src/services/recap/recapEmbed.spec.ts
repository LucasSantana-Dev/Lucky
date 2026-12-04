import type { TFunction } from 'i18next'
import type { RecapPayload } from '@lucky/shared/services'
import { buildRecapEmbed, compareLines } from './recapEmbed'

// Echoes the key and its options so assertions see exactly what was asked for.
const t = ((key: string, options?: Record<string, unknown>) =>
    options ? `${key} ${JSON.stringify(options)}` : key) as unknown as TFunction

const recap: RecapPayload = {
    schemaVersion: 1,
    guildId: 'g-1',
    from: '2026-10-04T18:00:00.000Z',
    to: '2026-10-11T18:00:00.000Z',
    plays: 20,
    skips: 3,
    autoplayPlays: 13,
    listenedSeconds: 3 * 3600 + 25 * 60,
    topTracks: [{ title: 'Song *A*', author: 'Artist A', plays: 4 }],
    topArtists: [{ name: 'Artist A', plays: 6 }],
}

describe('buildRecapEmbed (#2678)', () => {
    it('shows plays, time, autoplay share and the top lists', () => {
        const json = buildRecapEmbed(recap, t).toJSON()
        const field = (key: string) =>
            json.fields?.find((f) => f.name === key)?.value

        expect(json.description).toBe(
            'music.recap.period {"from":"2026-10-04","to":"2026-10-11"}',
        )
        expect(field('music.recap.playsName')).toBe(
            'music.recap.playsValue {"plays":20,"skips":3}',
        )
        expect(field('music.recap.listenedName')).toBe('3h 25m')
        expect(field('music.recap.autoplayName')).toBe(
            'music.recap.autoplayValue {"percent":65}',
        )
        expect(field('music.recap.topTracksName')).toBe(
            '**1.** Song \\*A\\* (Artist A) · ×4',
        )
        expect(field('music.recap.topArtistsName')).toBe('**1.** Artist A · ×6')
        expect(json.footer?.text).toBe('Lucky · music.recap.offHint')
    })

    it('never names who played and omits empty top lists', () => {
        const json = buildRecapEmbed(
            { ...recap, topTracks: [], topArtists: [] },
            t,
        ).toJSON()

        expect(json.fields?.map((f) => f.name)).toEqual([
            'music.recap.playsName',
            'music.recap.listenedName',
            'music.recap.autoplayName',
        ])
        expect(JSON.stringify(json)).not.toContain('playedBy')
    })

    it('flattens newlines in track metadata so it cannot forge entries', () => {
        const json = buildRecapEmbed(
            {
                ...recap,
                topTracks: [
                    { title: 'Song\n**2.** Fake', author: 'A\r\nB', plays: 1 },
                ],
            },
            t,
        ).toJSON()
        const value =
            json.fields?.find((f) => f.name === 'music.recap.topTracksName')
                ?.value ?? ''

        expect(value).not.toContain('\n')
    })

    it('keeps long titles inside the field limit', () => {
        const long = 'x'.repeat(500)
        const json = buildRecapEmbed(
            {
                ...recap,
                topTracks: Array.from({ length: 5 }, () => ({
                    title: long,
                    author: long,
                    plays: 1,
                })),
            },
            t,
        ).toJSON()
        const value =
            json.fields?.find((f) => f.name === 'music.recap.topTracksName')
                ?.value ?? ''

        expect(value.length).toBeLessThanOrEqual(1024)
        expect(value).toContain('…')
    })
})

describe('week over week comparison', () => {
    const lastWeek: RecapPayload = {
        ...recap,
        plays: 16,
        topTracks: [{ title: 'Song *A*', author: 'Artist A', plays: 3 }],
        topArtists: [{ name: 'Artist B', plays: 5 }],
    }

    it('says how plays moved, who took the top and which songs are new', () => {
        const thisWeek: RecapPayload = {
            ...recap,
            topTracks: [
                { title: 'song *a*', author: 'artist a', plays: 4 },
                { title: 'Song C', author: 'Artist C', plays: 2 },
            ],
        }

        expect(compareLines(thisWeek, lastWeek, t)).toEqual([
            'music.recap.compareUp {"percent":25,"previous":16,"plays":20}',
            'music.recap.compareArtistNew {"artist":"Artist A","previous":"Artist B"}',
            'music.recap.compareNewTracks {"count":1}',
        ])
    })

    it('says when the top artist stays and plays dropped', () => {
        const busier = {
            ...lastWeek,
            plays: 40,
            topArtists: [{ name: 'artist a', plays: 9 }],
        }

        expect(compareLines(recap, busier, t)).toEqual([
            'music.recap.compareDown {"percent":50,"previous":40,"plays":20}',
            'music.recap.compareArtistStays {"artist":"Artist A"}',
        ])
    })

    it.each([0, 4])(
        'welcomes the server back after a quiet week of %i plays',
        (plays) => {
            expect(compareLines(recap, { ...lastWeek, plays }, t)).toEqual([
                'music.recap.compareBack',
            ])
        },
    )

    it('escapes artist names, which are untrusted', () => {
        const lines = compareLines(
            { ...recap, topArtists: [{ name: '*Bold*\nX', plays: 2 }] },
            lastWeek,
            t,
        )

        expect(lines[1]).toContain('\\\\*Bold\\\\* X')
    })

    it('puts the comparison before the top lists, and only when asked', () => {
        const names = (
            json: ReturnType<ReturnType<typeof buildRecapEmbed>['toJSON']>,
        ) => json.fields?.map((f) => f.name)

        expect(names(buildRecapEmbed(recap, t, lastWeek).toJSON())).toEqual([
            'music.recap.playsName',
            'music.recap.listenedName',
            'music.recap.autoplayName',
            'music.recap.compareName',
            'music.recap.topTracksName',
            'music.recap.topArtistsName',
        ])
        expect(names(buildRecapEmbed(recap, t).toJSON())).not.toContain(
            'music.recap.compareName',
        )
    })
})

describe('buildRecapEmbed highlights', () => {
    const field = (
        json: ReturnType<ReturnType<typeof buildRecapEmbed>['toJSON']>,
        key: string,
    ) => json.fields?.find((f) => f.name === key)?.value

    it('lists the DJs of the week as mentions', () => {
        const json = buildRecapEmbed(recap, t, undefined, {
            djs: [
                { userId: '111', requests: 12 },
                { userId: '222', requests: 4 },
            ],
            milestone: null,
            voters: [],
            voterCount: 0,
        }).toJSON()

        expect(field(json, 'music.recap.djName')).toBe(
            'music.recap.djLine {"rank":1,"user":"<@111>","count":12}\n' +
                'music.recap.djLine {"rank":2,"user":"<@222>","count":4}',
        )
        expect(field(json, 'music.recap.milestoneName')).toBeUndefined()
    })

    it('shows the milestone the guild crossed', () => {
        const json = buildRecapEmbed(recap, t, undefined, {
            djs: [],
            milestone: 500,
            voters: [],
            voterCount: 0,
        }).toJSON()

        expect(field(json, 'music.recap.milestoneName')).toBe(
            'music.recap.milestoneValue {"count":500}',
        )
        expect(field(json, 'music.recap.djName')).toBeUndefined()
    })

    it("thanks the week's voters by mention", () => {
        const json = buildRecapEmbed(recap, t, undefined, {
            djs: [],
            milestone: null,
            voters: ['111', '222'],
            voterCount: 2,
        }).toJSON()

        expect(field(json, 'music.recap.votersName')).toBe(
            'music.recap.votersValue {"users":"<@111>, <@222>"}',
        )
        expect(field(json, 'music.recap.djName')).toBeUndefined()
    })

    it('counts the voters it does not name', () => {
        const json = buildRecapEmbed(recap, t, undefined, {
            djs: [],
            milestone: null,
            voters: ['111'],
            voterCount: 4,
        }).toJSON()

        expect(field(json, 'music.recap.votersName')).toBe(
            'music.recap.votersMore {"users":"<@111>","count":3}',
        )
    })

    it('leaves the thanks out when nobody here voted', () => {
        const json = buildRecapEmbed(recap, t, undefined, {
            djs: [],
            milestone: null,
            voters: [],
            voterCount: 0,
        }).toJSON()

        expect(field(json, 'music.recap.votersName')).toBeUndefined()
    })
})
