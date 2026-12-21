import { ButtonStyle, ComponentType, MessageFlags } from 'discord.js'
import type { TFunction } from 'i18next'
import type { RecapPayload } from '@lucky/shared/services'
import { translatorFor } from '../../i18n'

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    debugLog: jest.fn(),
    getPrismaClient: jest.fn(),
}))
jest.mock('../../functions/music/recapMixButton', () => {
    const { ButtonBuilder, ButtonStyle } = jest.requireActual('discord.js')
    return {
        buildRecapMixButton: (t: (k: string) => string) =>
            new ButtonBuilder()
                .setCustomId('recap_mix')
                .setLabel(t('music.recap.mixButton'))
                .setStyle(ButtonStyle.Primary),
    }
})
jest.mock('../../functions/music/recapOffButton', () => ({
    RECAP_OFF_BUTTON_ID: 'recap_off',
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(),
}))
jest.mock('../feedbackService', () => ({
    buildFeedbackReportCustomId: (name: string) => `feedback_report:${name}:`,
}))
import {
    buildRecapMessage,
    headlineText,
    hookText,
    replayHint,
    trendClause,
} from './recapMessage'

const t = ((key: string, options?: Record<string, unknown>) =>
    options ? `${key} ${JSON.stringify(options)}` : key) as unknown as TFunction

const recap: RecapPayload = {
    schemaVersion: 1,
    guildId: 'g-1',
    from: '2026-11-29T18:00:00.000Z',
    to: '2026-12-06T18:00:00.000Z',
    plays: 780,
    skips: 44,
    autoplayPlays: 600,
    listenedSeconds: 43 * 3600 + 16 * 60,
    topTracks: [{ title: 'Skyfall', author: 'Adele', plays: 2 }],
    topArtists: [{ name: 'Kanye West', plays: 54 }],
}

type Json = Record<string, any>
function parts(message: { components: Array<{ toJSON(): Json }> }): Json[] {
    const out: Json[] = []
    const walk = (c: Json) => {
        out.push(c)
        for (const child of c.components ?? []) walk(child)
        if (c.accessory) walk(c.accessory)
    }
    for (const c of message.components) walk(c.toJSON())
    return out
}

describe('recap message', () => {
    const saved = process.env.WEBAPP_BACKEND_URL
    beforeEach(() => {
        delete process.env.WEBAPP_BACKEND_URL
    })
    afterAll(() => {
        if (saved === undefined) delete process.env.WEBAPP_BACKEND_URL
        else process.env.WEBAPP_BACKEND_URL = saved
    })

    it('leads with the mix as the headline, in Portuguese', () => {
        const pt = translatorFor('pt-BR')
        const text = headlineText({
            recap,
            t: pt,
            guildName: 'Palácio do Loló',
            previous: { ...recap, plays: 696 },
            cardFile: 'recap.jpg',
        })
        expect(text).toBe(
            '## 🎧 O mix da semana do Palácio do Loló está pronto\n' +
                '-# 29/11 a 06/12 · 780 músicas · 43h 16m ouvindo · ' +
                '📈 12% a mais que a semana passada',
        )
    })

    it.each([
        ['en', 'To replay'],
        ['pt-BR', 'Para ouvir'],
        ['es', 'Para volver'],
    ] as const)('shows one localized replay hint in %s', (language, lead) => {
        const translate = translatorFor(language)
        const { main, extras } = buildRecapMessage({
            recap,
            t: translate,
            guildName: 'G',
            cardFile: 'recap.jpg',
            replayHint: replayHint(recap, translate),
        })
        const text = parts(main)
            .map((part) => part.content)
            .join('\n')
        expect(text).toContain(lead)
        expect(text.match(/\/play/g)).toHaveLength(1)
        expect(text).toContain('Skyfall')
        expect(JSON.stringify(extras)).not.toContain('Skyfall')
        expect(main.allowedMentions).toEqual({ parse: [] })
    })

    it('keeps untrusted titles inside one short inline code span', () => {
        const title = 'Song`\n<@123> @everyone <#456> ' + 'x'.repeat(4000)
        const line = replayHint(
            {
                ...recap,
                topTracks: [{ title, author: 'A', plays: 5 }],
            },
            translatorFor('en'),
        )
        expect(line).toContain('Song')
        expect(line).not.toMatch(/[@<>\r\n]/)
        expect(line?.match(/`/g)).toHaveLength(4)
        expect(line?.length).toBeLessThan(180)
    })

    it('shows the card full width and the lists only without it', () => {
        const withCard = parts(
            buildRecapMessage({
                recap,
                t,
                guildName: 'G',
                cardFile: 'recap.jpg',
            }).main,
        )
        const gallery = withCard.find(
            (c) => c.type === ComponentType.MediaGallery,
        )
        expect(gallery?.items[0].media.url).toBe('attachment://recap.jpg')
        const texts = withCard
            .filter((c) => c.type === ComponentType.TextDisplay)
            .map((c) => c.content)
            .join('\n')
        expect(texts).not.toContain('music.recap.topTracksName')

        const textOnly = parts(
            buildRecapMessage({ recap, t, guildName: 'G', cardFile: null })
                .main,
        )
        expect(
            textOnly.some((c) => c.type === ComponentType.MediaGallery),
        ).toBe(false)
        expect(
            textOnly
                .filter((c) => c.type === ComponentType.TextDisplay)
                .map((c) => c.content)
                .join('\n'),
        ).toContain('1. Skyfall (Adele) · ×2')
    })

    it('sends the mix with one button and the topic of the week apart', () => {
        const { main, extras } = buildRecapMessage({
            recap: { ...recap, to: '2027-01-03T18:00:00.000Z' },
            t,
            guildName: 'G',
            cardFile: 'recap.jpg',
            ideas: [{ id: '1', name: '🔁 Repeat button' }],
        })
        for (const message of [main, extras]) {
            expect(message.flags).toBe(MessageFlags.IsComponentsV2)
            expect(message.allowedMentions).toEqual({ parse: [] })
        }
        const mainButtons = parts(main).filter(
            (c) => c.type === ComponentType.Button,
        )
        expect(mainButtons).toEqual([
            expect.objectContaining({
                custom_id: 'recap_mix',
                style: ButtonStyle.Primary,
            }),
        ])
        const extraButtons = parts(extras).filter(
            (c) => c.type === ComponentType.Button,
        )
        expect(extraButtons.map((b) => b.custom_id)).toEqual([
            'idea_vote:1',
            'idea_form',
            'recap_off',
        ])
        expect(extraButtons.some((b) => b.style === ButtonStyle.Primary)).toBe(
            false,
        )
    })

    it('asks for the top.gg vote on the vote week', () => {
        const { extras } = buildRecapMessage({
            recap: { ...recap, to: '2026-12-20T18:00:00.000Z' },
            t,
            guildName: 'G',
            cardFile: null,
            ideas: [{ id: '1', name: 'Idea' }],
        })
        const all = parts(extras)
        expect(
            all
                .filter((c) => c.type === ComponentType.TextDisplay)
                .map((c) => c.content),
        ).toContain('music.recap.voteAsk')
        expect(
            all
                .filter((c) => c.type === ComponentType.Button)
                .map((b) => b.label ?? b.custom_id),
        ).toEqual(['general.links.vote', 'music.recap.offShort'])
    })

    it('picks the second message by the server’s moment', () => {
        const to = '2027-01-24T18:00:00.000Z'
        const lineFor = (
            input: Partial<Parameters<typeof buildRecapMessage>[0]>,
        ) =>
            parts(
                buildRecapMessage({
                    recap: { ...recap, to, plays: 60 },
                    t,
                    guildName: 'G',
                    cardFile: null,
                    ideas: [{ id: '1', name: 'Idea' }],
                    ...input,
                }).extras,
            )
                .filter((c) => c.type === ComponentType.TextDisplay)
                .map((c) => c.content)
                .join('\n')
        // The Lucky's first two weeks there: a tip.
        expect(
            lineFor({ joinedAt: Date.parse(to) - 5 * 24 * 60 * 60 * 1000 }),
        ).toBe('music.recap.tip.autoplay')
        // Growing: the vote.
        expect(lineFor({ previous: { ...recap, plays: 40 } })).toContain(
            'music.recap.voteAsk',
        )
        // Steady: the ideas.
        expect(lineFor({ previous: { ...recap, plays: 58 } })).toBe(
            'music.recap.ideasHeader',
        )
    })

    it('invites to take the crown, or names the top song on a small week', () => {
        const highlights = {
            djs: [{ userId: '111', requests: 118 }],
            milestone: null,
            voters: [],
            voterCount: 0,
        }
        const withDj = hookText({
            recap,
            t,
            guildName: 'G',
            cardFile: null,
            highlights,
        })
        expect(withDj).toContain('music.recap.djTop')
        expect(withDj).toContain('<@111>')
        expect(withDj).toContain('music.recap.djChallenge')

        const small = hookText({
            recap: { ...recap, plays: 6 },
            t,
            guildName: 'G',
            cardFile: null,
            highlights,
        })
        expect(small).toContain('music.recap.smallTop')
        expect(small).not.toContain('music.recap.djTop')

        expect(hookText({ recap, t, guildName: 'G', cardFile: null })).toBe(
            'music.recap.noDjChallenge',
        )
    })

    it('reads the trend as a return after a near-silent week', () => {
        expect(trendClause(recap, { ...recap, plays: 2 }, t)).toBe(
            'music.recap.trendBack',
        )
        expect(trendClause(recap, recap, t)).toBeNull()
        expect(trendClause(recap, undefined, t)).toBeNull()
    })
})
