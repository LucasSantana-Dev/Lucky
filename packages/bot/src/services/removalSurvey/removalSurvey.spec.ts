import { partial } from '../../../tests/utils/partial.js'
import {
    describe,
    it,
    expect,
    jest,
    beforeEach,
    afterEach,
} from '@jest/globals'

const surveyFindFirst = jest.fn<(a: unknown) => Promise<unknown>>()
const surveyFindUnique = jest.fn<(a: unknown) => Promise<unknown>>()
const surveyCreate = jest.fn<(a: unknown) => Promise<unknown>>()
const surveyUpdate = jest.fn<(a: unknown) => Promise<unknown>>()
const surveyUpdateMany = jest.fn<(a: unknown) => Promise<{ count: number }>>()

jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    getPrismaClient: () => ({
        removalSurvey: {
            findFirst: (a: unknown) => surveyFindFirst(a),
            findUnique: (a: unknown) => surveyFindUnique(a),
            create: (a: unknown) => surveyCreate(a),
            update: (a: unknown) => surveyUpdate(a),
            updateMany: (a: unknown) => surveyUpdateMany(a),
        },
    }),
}))

const recordActivationEvent =
    jest.fn<(g: unknown, k: string, r?: string) => Promise<boolean>>()
jest.mock('@lucky/shared/services', () => ({
    recordActivationEvent: (g: unknown, k: string, r?: string) =>
        recordActivationEvent(g, k, r),
}))

jest.mock('@lucky/shared/constants', () => ({
    SUPPORT_GUILD_ID: '1541452011466268704',
    coerceBotLanguage: (v: unknown) => (v === 'pt-BR' || v === 'es' ? v : 'en'),
    buildBotInviteUrl: () => 'https://discord.com/oauth2/authorize?x',
}))

const languageForInteraction = jest.fn(
    async (_a: unknown): Promise<string> => 'pt-BR',
)
jest.mock('../../i18n/translatorForInteraction', () => ({
    languageForInteraction: (a: unknown) => languageForInteraction(a),
}))

const translatorFor = jest.fn(
    (_lang: string) => (key: string, vars?: object) =>
        vars ? `${key} ${JSON.stringify(vars)}` : key,
)
jest.mock('../../i18n', () => ({
    translatorFor: (lang: string) => translatorFor(lang),
}))

jest.mock('../../utils/general/trackedInviteUrl', () => ({
    buildTrackedInviteUrl: () => null,
}))

jest.mock('../musicManagement/internalGuilds', () => ({
    getInternalGuildIds: () => new Set(['436677047159619594']),
}))

const deliverFeedback = jest.fn<(c: unknown, p: unknown) => Promise<boolean>>()
jest.mock('../feedbackService', () => ({
    deliverFeedback: (c: unknown, p: unknown) => deliverFeedback(c, p),
}))

import {
    DiscordAPIError,
    type Client,
    type StringSelectMenuInteraction,
} from 'discord.js'
import {
    REMOVAL_REASONS,
    REMOVAL_SURVEY_SELECT_PREFIX,
    buildRemovalSurvey,
    handleRemovalSurveySelect,
    isRemovalSurveyEnabled,
    sendRemovalSurvey,
} from './removalSurvey'

const t = partial((key: string, vars?: object) =>
    vars ? `${key} ${JSON.stringify(vars)}` : key,
)
const GUILD = '1577335998763769898'
const OWNER = '300000000000000001'
const BOT = '900000000000000009'

function makeClient(send?: () => Promise<unknown>) {
    const usersSend = jest.fn(
        async (_userId: string, _payload: unknown): Promise<unknown> =>
            send ? send() : {},
    )
    const client = {
        user: { id: BOT },
        users: { send: usersSend },
    } as unknown as Client
    return { client, usersSend }
}

const guild = (over: Record<string, unknown> = {}) =>
    partial({
        id: GUILD,
        name: 'gravity',
        ownerId: OWNER,
        preferredLocale: 'pt-BR',
        ...over,
    })

function cannotDm(code: number): DiscordAPIError {
    return new DiscordAPIError(
        { code, message: 'Cannot send messages to this user' },
        code,
        403,
        'POST',
        '/channels/1/messages',
        {},
    )
}

beforeEach(() => {
    jest.clearAllMocks()
    delete process.env.REMOVAL_SURVEY_ENABLED
    surveyFindFirst.mockResolvedValue(null)
    surveyCreate.mockResolvedValue({})
    surveyUpdate.mockResolvedValue({})
    surveyUpdateMany.mockResolvedValue({ count: 1 })
    recordActivationEvent.mockResolvedValue(true)
    deliverFeedback.mockResolvedValue(true)
})

afterEach(() => {
    delete process.env.REMOVAL_SURVEY_ENABLED
})

describe('isRemovalSurveyEnabled', () => {
    it('is on by default and turns off with false or 0', () => {
        expect(isRemovalSurveyEnabled()).toBe(true)
        process.env.REMOVAL_SURVEY_ENABLED = 'false'
        expect(isRemovalSurveyEnabled()).toBe(false)
        process.env.REMOVAL_SURVEY_ENABLED = '0'
        expect(isRemovalSurveyEnabled()).toBe(false)
    })
})

describe('buildRemovalSurvey', () => {
    it('names the server and offers every reason, "other" last', () => {
        const { content, components } = buildRemovalSurvey(t, GUILD, 'gravity')
        expect(content).toContain('removalSurvey.body')
        expect(content).toContain('gravity')
        const menu = components[0].toJSON().components[0] as {
            custom_id: string
            options: Array<{ value: string }>
        }
        expect(menu.custom_id).toBe(`${REMOVAL_SURVEY_SELECT_PREFIX}${GUILD}`)
        expect(menu.options.map((o) => o.value)).toEqual([...REMOVAL_REASONS])
        expect(menu.options.at(-1)?.value).toBe('other')
    })
})

describe('sendRemovalSurvey', () => {
    it('claims the pair, DMs the owner and records the outcome', async () => {
        const { client, usersSend } = makeClient()
        await expect(sendRemovalSurvey(client, guild())).resolves.toBe('sent')
        expect(surveyCreate).toHaveBeenCalledWith({
            data: expect.objectContaining({
                userId: OWNER,
                guildId: GUILD,
                language: 'pt-BR',
                status: 'claimed',
            }),
        })
        // The guild's language, not the owner's own Discord language.
        expect(languageForInteraction).toHaveBeenCalledWith({
            guildId: GUILD,
            guild: expect.objectContaining({ preferredLocale: 'pt-BR' }),
        })
        expect(translatorFor).toHaveBeenCalledWith('pt-BR')
        expect(usersSend).toHaveBeenCalledWith(
            OWNER,
            expect.objectContaining({ allowedMentions: { parse: [] } }),
        )
        expect(surveyUpdate).toHaveBeenCalledWith(
            expect.objectContaining({ data: { status: 'sent' } }),
        )
        expect(recordActivationEvent).toHaveBeenCalledWith(
            GUILD,
            'removal_survey_sent',
            'sent',
        )
    })

    it.each([
        ['DMs closed', 50007],
        ['no shared server', 50278],
    ])(
        'records undeliverable when Discord refuses the DM (%s)',
        async (_, code) => {
            const { client } = makeClient(async () => {
                throw cannotDm(code)
            })
            await expect(sendRemovalSurvey(client, guild())).resolves.toBe(
                'undeliverable',
            )
            expect(recordActivationEvent).toHaveBeenCalledWith(
                GUILD,
                'removal_survey_sent',
                'undeliverable',
            )
        },
    )

    it('records failed on any other error and does not throw', async () => {
        const { client } = makeClient(async () => {
            throw new Error('boom')
        })
        await expect(sendRemovalSurvey(client, guild())).resolves.toBe('failed')
    })

    it('skips when turned off, during an outage, and for own or support guilds', async () => {
        const { client, usersSend } = makeClient()
        process.env.REMOVAL_SURVEY_ENABLED = 'false'
        await expect(sendRemovalSurvey(client, guild())).resolves.toBe(
            'skipped',
        )
        delete process.env.REMOVAL_SURVEY_ENABLED
        await expect(
            sendRemovalSurvey(client, guild({ available: false })),
        ).resolves.toBe('skipped')
        await expect(
            sendRemovalSurvey(client, guild({ id: '436677047159619594' })),
        ).resolves.toBe('skipped')
        await expect(
            sendRemovalSurvey(client, guild({ id: '1541452011466268704' })),
        ).resolves.toBe('skipped')
        await expect(
            sendRemovalSurvey(client, guild({ ownerId: BOT })),
        ).resolves.toBe('skipped')
        expect(usersSend).not.toHaveBeenCalled()
    })

    it('reports a failed claim that is not a duplicate as failed', async () => {
        surveyCreate.mockRejectedValue(new Error('db down'))
        const { client, usersSend } = makeClient()
        await expect(sendRemovalSurvey(client, guild())).resolves.toBe('failed')
        expect(usersSend).not.toHaveBeenCalled()
    })

    it('sends one survey when two guilds of the same owner leave together', async () => {
        const { client, usersSend } = makeClient()
        const outcomes = await Promise.all([
            sendRemovalSurvey(client, guild()),
            sendRemovalSurvey(client, guild({ id: '1577335998763769899' })),
        ])
        expect(outcomes.sort()).toEqual(['claimed', 'sent'])
        expect(usersSend).toHaveBeenCalledTimes(1)
    })

    it('skips a person who got a survey in the last 30 days', async () => {
        surveyFindFirst.mockResolvedValue({ id: 'x' })
        const { client, usersSend } = makeClient()
        const now = new Date('2026-12-06T17:00:00Z')
        await expect(sendRemovalSurvey(client, guild(), now)).resolves.toBe(
            'skipped',
        )
        expect(surveyFindFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    userId: OWNER,
                    sentAt: { gte: new Date('2026-11-06T17:00:00Z') },
                },
            }),
        )
        expect(usersSend).not.toHaveBeenCalled()
    })

    it('does not send when another process already claimed the pair', async () => {
        surveyCreate.mockRejectedValue(
            Object.assign(new Error('unique'), { code: 'P2002' }),
        )
        const { client, usersSend } = makeClient()
        await expect(sendRemovalSurvey(client, guild())).resolves.toBe(
            'claimed',
        )
        expect(usersSend).not.toHaveBeenCalled()
    })
})

function makeSelect(
    value: string,
    opts: {
        customId?: string
        modalComment?: string | null
        fromMessage?: boolean
    } = {},
) {
    const update = jest.fn(async (_a: unknown) => ({}))
    const reply = jest.fn(async (_a: unknown) => ({}))
    const showModal = jest.fn(async (_a: unknown) => undefined)
    const submitUpdate = jest.fn(async (_a: unknown) => ({}))
    const submitReply = jest.fn(async (_a: unknown) => ({}))
    const submit =
        opts.modalComment === null
            ? null
            : {
                  locale: 'pt-BR',
                  fields: {
                      getTextInputValue: () => opts.modalComment ?? '',
                  },
                  isFromMessage: () => opts.fromMessage ?? true,
                  update: submitUpdate,
                  reply: submitReply,
              }
    const interaction = {
        id: '111',
        customId: opts.customId ?? `${REMOVAL_SURVEY_SELECT_PREFIX}${GUILD}`,
        values: [value],
        locale: 'pt-BR',
        user: { id: OWNER },
        client: {},
        message: { content: 'question' },
        update,
        reply,
        showModal,
        awaitModalSubmit: jest.fn(async () => {
            if (!submit) throw new Error('timeout')
            return submit
        }),
    } as unknown as StringSelectMenuInteraction
    return { interaction, update, reply, showModal, submitUpdate, submitReply }
}

describe('handleRemovalSurveySelect', () => {
    beforeEach(() => {
        surveyFindUnique.mockResolvedValue({
            answeredAt: null,
            language: 'es',
        })
    })

    it("answers in the guild's language saved with the DM", async () => {
        const { interaction } = makeSelect('testing')
        await handleRemovalSurveySelect(interaction)
        expect(translatorFor).toHaveBeenCalledWith('es')
    })

    it('falls back to English when there is no row', async () => {
        surveyFindUnique.mockResolvedValue(null)
        const { interaction } = makeSelect('testing')
        await handleRemovalSurveySelect(interaction)
        expect(translatorFor).toHaveBeenCalledWith('en')
    })

    it('saves a fixed reason, removes the menu and forwards it', async () => {
        const { interaction, update, showModal } = makeSelect('audio')
        await handleRemovalSurveySelect(interaction)
        expect(showModal).not.toHaveBeenCalled()
        expect(update).toHaveBeenCalledWith(
            expect.objectContaining({ components: [] }),
        )
        const content = (update.mock.calls[0][0] as { content: string }).content
        expect(content).toContain('question')
        expect(content).toContain('removalSurvey.answered')
        expect(surveyUpdateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { userId: OWNER, guildId: GUILD, answeredAt: null },
                data: expect.objectContaining({
                    reason: 'audio',
                    comment: null,
                }),
            }),
        )
        expect(deliverFeedback).toHaveBeenCalledWith(
            {},
            expect.objectContaining({
                guildId: GUILD,
                category: 'bug',
                text: '[removal survey] audio',
            }),
        )
        expect(recordActivationEvent).toHaveBeenCalledWith(
            GUILD,
            'removal_survey_answer',
            'audio',
        )
    })

    it('"other" opens the form and saves the comment', async () => {
        const { interaction, update, showModal, submitUpdate } = makeSelect(
            'other',
            { modalComment: '  muito caro de configurar  ' },
        )
        await handleRemovalSurveySelect(interaction)
        expect(showModal).toHaveBeenCalled()
        expect(update).not.toHaveBeenCalled()
        expect(submitUpdate).toHaveBeenCalledWith(
            expect.objectContaining({ components: [] }),
        )
        expect(surveyUpdateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    reason: 'other',
                    comment: 'muito caro de configurar',
                }),
            }),
        )
        expect(deliverFeedback).toHaveBeenCalledWith(
            {},
            expect.objectContaining({
                text: '[removal survey] other\n\nmuito caro de configurar',
            }),
        )
    })

    it('saves nothing when the form is closed', async () => {
        const { interaction } = makeSelect('other', { modalComment: null })
        await handleRemovalSurveySelect(interaction)
        expect(surveyUpdateMany).not.toHaveBeenCalled()
        expect(deliverFeedback).not.toHaveBeenCalled()
    })

    it('forwards a double click only once', async () => {
        surveyUpdateMany
            .mockResolvedValueOnce({ count: 1 })
            .mockResolvedValueOnce({ count: 0 })
        const first = makeSelect('audio')
        const second = makeSelect('audio')
        await Promise.all([
            handleRemovalSurveySelect(first.interaction),
            handleRemovalSurveySelect(second.interaction),
        ])
        expect(deliverFeedback).toHaveBeenCalledTimes(1)
        expect(second.reply).toHaveBeenCalledWith(
            expect.objectContaining({
                content: 'removalSurvey.alreadyAnswered',
            }),
        )
    })

    it('does not forward an "Other" sent after another answer', async () => {
        surveyUpdateMany.mockResolvedValue({ count: 0 })
        const { interaction, submitReply, submitUpdate } = makeSelect('other', {
            modalComment: 'late',
        })
        await handleRemovalSurveySelect(interaction)
        expect(submitUpdate).not.toHaveBeenCalled()
        expect(submitReply).toHaveBeenCalledWith(
            expect.objectContaining({
                content: 'removalSurvey.alreadyAnswered',
            }),
        )
        expect(deliverFeedback).not.toHaveBeenCalled()
    })

    it('answers only once', async () => {
        surveyFindUnique.mockResolvedValue({ answeredAt: new Date() })
        const { interaction, reply, update } = makeSelect('testing')
        await handleRemovalSurveySelect(interaction)
        expect(reply).toHaveBeenCalledWith(
            expect.objectContaining({
                content: 'removalSurvey.alreadyAnswered',
            }),
        )
        expect(update).not.toHaveBeenCalled()
        expect(deliverFeedback).not.toHaveBeenCalled()
    })

    it('ignores unknown reasons and bad ids', async () => {
        const bad = makeSelect('hack')
        await handleRemovalSurveySelect(bad.interaction)
        const badId = makeSelect('audio', {
            customId: `${REMOVAL_SURVEY_SELECT_PREFIX}abc`,
        })
        await handleRemovalSurveySelect(badId.interaction)
        expect(bad.update).not.toHaveBeenCalled()
        expect(badId.update).not.toHaveBeenCalled()
        expect(deliverFeedback).not.toHaveBeenCalled()
    })
})
