import { ChannelType, MessageFlags } from 'discord.js'
type AnyFn = (...args: any[]) => any
const requireGuildMock = jest.fn()
const interactionReplyMock = jest.fn()
const enableRecapMock = jest.fn()
const disableRecapMock = jest.fn()
const resolveRecapChannelMock = jest.fn()
const getWeeklyRecapMock = jest.fn()
const getYearRecapMock = jest.fn()
const buildYearRecapMessageMock = jest.fn(() => ({ embeds: ['YEAR_EMBED'] }))
const renderYearCardsMock = jest.fn(async () => ({ hero: null, grid: null }))
const getRecapSettingsMock = jest.fn()
const getPreviousRecapMock = jest.fn()
const loadRecapHighlightsMock = jest.fn()
const scheduledRecapSendMock = jest.fn(
    async (_guildId: string, boundary: Date) => boundary,
)
const buildRecapContainerMock = jest.fn(() => 'RECAP_CONTAINER')
const renderEnabledMock = jest.fn(() => true)

jest.mock('../../../utils/command/commandValidations', () => ({
    requireGuild: (...a: unknown[]) => requireGuildMock(...a),
}))
jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: (...a: unknown[]) => interactionReplyMock(...a),
}))
jest.mock('../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string) => key,
}))
jest.mock('../../../services/recap/recapStore', () => ({
    enableRecap: (...a: unknown[]) => enableRecapMock(...a),
    disableRecap: (...a: unknown[]) => disableRecapMock(...a),
    getRecapSettings: (...a: unknown[]) => getRecapSettingsMock(...a),
}))
const recapMinPlaysForMock = jest.fn((..._a: unknown[]) => 5)
jest.mock('../../../services/recap/recapScheduler', () => ({
    recapMinPlaysFor: (...a: unknown[]) => recapMinPlaysForMock(...a),
    resolveRecapChannel: (...a: unknown[]) => resolveRecapChannelMock(...a),
    getPreviousRecap: (...a: unknown[]) => getPreviousRecapMock(...a),
    loadRecapHighlights: (...a: unknown[]) => loadRecapHighlightsMock(...a),
}))
jest.mock('../../../services/recap/recapSendTime', () => ({
    scheduledRecapSend: (...a: [string, Date]) => scheduledRecapSendMock(...a),
}))
jest.mock('../../../services/recap/recapMessage', () => ({
    buildRecapContainer: (...a: unknown[]) =>
        (buildRecapContainerMock as AnyFn)(...a),
}))
jest.mock('../../../config/featureFlags', () => ({
    isRecapRenderEnabled: () => renderEnabledMock(),
}))
const recordActivationEventMock = jest.fn()
jest.mock('@lucky/shared/services', () => ({
    getWeeklyRecap: (...a: unknown[]) => getWeeklyRecapMock(...a),
    getYearRecap: (...a: unknown[]) => getYearRecapMock(...a),
    recordActivationEvent: (...a: unknown[]) => recordActivationEventMock(...a),
}))
jest.mock('@lucky/shared/services/render/recapIdentity', () => ({
    recapIdentity: 'IDENTITY',
}))
jest.mock('../../../services/recap/recapYear', () => ({
    YEAR_RECAP_MIN_PLAYS: 20,
    buildYearRecapMessage: (...a: unknown[]) =>
        (buildYearRecapMessageMock as AnyFn)(...a),
}))
jest.mock('../../../services/recap/recapYearCards', () => ({
    renderYearCards: (...a: unknown[]) => (renderYearCardsMock as AnyFn)(...a),
}))
jest.mock('../recapMixButton', () => ({ mixYear: () => 2026 }))
jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    infoLog: jest.fn(),
}))

import recapCommand from './recap'

function interaction(
    sub: 'channel' | 'off' | 'year' | 'preview' | 'status',
    canManage = true,
) {
    return {
        guildId: 'g-1',
        guild: { id: 'g-1' },
        memberPermissions: { has: () => canManage },
        deferReply: jest.fn().mockResolvedValue(undefined),
        editReply: jest.fn().mockResolvedValue(undefined),
        options: {
            getSubcommand: () => sub,
            getChannel: () => ({ id: 'c-1' }),
        },
    } as any
}

const replied = () => interactionReplyMock.mock.calls[0][0].content.content

describe('recap command (#2678)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        requireGuildMock.mockResolvedValue(true)
    })

    it('is a music command gated on Manage Server', () => {
        const json = recapCommand.data.toJSON()
        expect(json.name).toBe('recap')
        expect(json.default_member_permissions).toBe('32')
        expect(recapCommand.category).toBe('music')
    })

    it('lets the channel option pick a voice channel text chat (#3062)', () => {
        const json = recapCommand.data.toJSON() as any
        const option = json.options[0].options[0]
        expect(option.channel_types).toEqual(
            expect.arrayContaining([
                ChannelType.GuildText,
                ChannelType.GuildVoice,
            ]),
        )
    })

    it('enables the recap in a channel the bot can post in', async () => {
        resolveRecapChannelMock.mockResolvedValue({ channel: { id: 'c-1' } })

        await recapCommand.execute({
            interaction: interaction('channel'),
        } as any)

        expect(enableRecapMock).toHaveBeenCalledWith(
            'g-1',
            'c-1',
            expect.any(Date),
        )
        expect(replied()).toBe('music.recap.enabled')
    })

    it.each([
        ['missing_channel', 'music.recap.notTextChannel'],
        ['unsupported_channel_type', 'music.recap.notTextChannel'],
        ['missing_permissions', 'music.recap.missingPermissions'],
    ])('refuses on %s without saving', async (reason, key) => {
        resolveRecapChannelMock.mockResolvedValue({ reason })

        await recapCommand.execute({
            interaction: interaction('channel'),
        } as any)

        expect(enableRecapMock).not.toHaveBeenCalled()
        expect(replied()).toBe(key)
    })

    it.each([
        [true, 'music.recap.disabled'],
        [false, 'music.recap.alreadyOff'],
    ])('off when opted in=%s replies %s', async (wasOn, key) => {
        disableRecapMock.mockResolvedValue(wasOn)

        await recapCommand.execute({ interaction: interaction('off') } as any)

        expect(disableRecapMock).toHaveBeenCalledWith('g-1')
        expect(replied()).toBe(key)
        if (wasOn) {
            expect(recordActivationEventMock).toHaveBeenCalledWith(
                'g-1',
                'recap_disabled',
                'command',
            )
        } else {
            expect(recordActivationEventMock).not.toHaveBeenCalled()
        }
    })

    it('replies with a generic error when storage fails', async () => {
        disableRecapMock.mockRejectedValue(new Error('db'))

        await recapCommand.execute({ interaction: interaction('off') } as any)

        expect(replied()).toBe('music.recap.failed')
    })

    it('re-checks Manage Server at runtime, since role overrides can bypass the default', async () => {
        await recapCommand.execute({
            interaction: interaction('off', false),
        } as any)

        expect(disableRecapMock).not.toHaveBeenCalled()
        expect(replied()).toBe('music.recap.needManageGuild')
    })

    it('defers ephemerally before any slow work, then replies ephemerally', async () => {
        disableRecapMock.mockResolvedValue(true)
        const i = interaction('off')

        await recapCommand.execute({ interaction: i } as any)

        expect(i.deferReply).toHaveBeenCalledWith({ flags: 64 })
        expect(i.deferReply.mock.invocationCallOrder[0]).toBeLessThan(
            disableRecapMock.mock.invocationCallOrder[0],
        )

        expect(interactionReplyMock.mock.calls[0][0].content.ephemeral).toBe(
            true,
        )
    })

    it('does nothing outside a guild', async () => {
        requireGuildMock.mockResolvedValue(false)

        await recapCommand.execute({ interaction: interaction('off') } as any)

        expect(disableRecapMock).not.toHaveBeenCalled()
        expect(interactionReplyMock).not.toHaveBeenCalled()
    })
})

describe('recap year preview', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        requireGuildMock.mockResolvedValue(true)
        getWeeklyRecapMock.mockResolvedValue({ to: 'now' })
    })

    it('shows the year privately to the admin, with the cards', async () => {
        getYearRecapMock.mockResolvedValue({ plays: 50 })
        const i = interaction('year')

        await recapCommand.execute({ interaction: i } as any)

        expect(getYearRecapMock).toHaveBeenCalledWith(
            'g-1',
            2026,
            new Date('2027-01-01T00:00:00.000Z'),
            'IDENTITY',
            [{ to: 'now' }],
        )
        expect(renderYearCardsMock).toHaveBeenCalledWith(
            { plays: 50 },
            expect.any(Function),
            expect.any(Date),
        )
        // Deferred as ephemeral, so the edited reply stays private.
        expect(i.deferReply).toHaveBeenCalledWith({ flags: 64 })
        expect(i.editReply).toHaveBeenCalledWith({
            embeds: ['YEAR_EMBED'],
            allowedMentions: { parse: [] },
        })
    })

    it('says when there is not enough music yet', async () => {
        getYearRecapMock.mockResolvedValue({ plays: 3 })

        await recapCommand.execute({ interaction: interaction('year') } as any)

        expect(buildYearRecapMessageMock).not.toHaveBeenCalled()
        expect(replied()).toBe('music.recap.yearNotEnough')
    })
})

describe('recap preview', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        jest.useFakeTimers({ now: new Date('2026-10-14T09:00:00.000Z') })
        requireGuildMock.mockResolvedValue(true)
    })
    afterEach(() => jest.useRealTimers())

    it('privately shows the week so far, compared with the same days last week', async () => {
        getWeeklyRecapMock.mockResolvedValue({ plays: 12 })
        getPreviousRecapMock.mockResolvedValue({ plays: 8 })
        loadRecapHighlightsMock.mockResolvedValue({ djs: [], milestone: 100 })
        const i = interaction('preview')

        await recapCommand.execute({ interaction: i } as any)

        const window = {
            from: new Date('2026-10-11T18:00:00.000Z'),
            to: new Date('2026-10-14T09:00:00.000Z'),
        }
        expect(getWeeklyRecapMock).toHaveBeenCalledWith(
            'g-1',
            window.from,
            window.to,
            'IDENTITY',
        )
        expect(getPreviousRecapMock).toHaveBeenCalledWith(
            'g-1',
            window,
            undefined,
        )
        expect(loadRecapHighlightsMock).toHaveBeenCalledWith('g-1', window, 12)
        expect(buildRecapContainerMock).toHaveBeenCalledWith(
            expect.objectContaining({
                recap: { plays: 12 },
                previous: { plays: 8 },
                highlights: { djs: [], milestone: 100 },
                cardFile: null,
            }),
        )
        expect(i.deferReply).toHaveBeenCalledWith({ flags: 64 })
        const sent = i.editReply.mock.calls[0][0]
        expect(sent.flags).toBe(MessageFlags.IsComponentsV2)
        expect(sent.allowedMentions).toEqual({ parse: [] })
        expect(sent.components[0].toJSON().content).toBe(
            'music.recap.previewIntro',
        )
        expect(sent.components[1]).toBe('RECAP_CONTAINER')
    })

    it('says how many tracks are missing on a quiet week', async () => {
        getWeeklyRecapMock.mockResolvedValue({ plays: 2 })

        await recapCommand.execute({
            interaction: interaction('preview'),
        } as any)

        expect(buildRecapContainerMock).not.toHaveBeenCalled()
        expect(replied()).toBe('music.recap.previewNotEnough')
    })

    it('uses the first-week minimum for a guild that just joined', async () => {
        recapMinPlaysForMock.mockReturnValueOnce(1)
        getWeeklyRecapMock.mockResolvedValue({ plays: 2 })

        await recapCommand.execute({
            interaction: interaction('preview'),
        } as any)

        expect(recapMinPlaysForMock).toHaveBeenCalledWith(
            undefined,
            new Date('2026-10-18T18:00:00.000Z'),
        )
        expect(buildRecapContainerMock).toHaveBeenCalled()
    })
})

describe('recap status', () => {
    const lines = () => replied().split('\n')

    beforeEach(() => {
        jest.clearAllMocks()
        jest.useFakeTimers({ now: new Date('2026-10-14T09:00:00.000Z') })
        requireGuildMock.mockResolvedValue(true)
        getWeeklyRecapMock.mockResolvedValue({ plays: 3 })
        resolveRecapChannelMock.mockResolvedValue({
            channel: { id: 'c-1' },
            canAttach: true,
        })
    })
    afterEach(() => jest.useRealTimers())

    it('says the recap is off', async () => {
        getRecapSettingsMock.mockResolvedValue({
            channelId: null,
            lastPostedAt: null,
            yearPostedFor: null,
        })

        await recapCommand.execute({
            interaction: interaction('status'),
        } as any)

        expect(replied()).toBe('music.recap.statusOff')
        expect(resolveRecapChannelMock).not.toHaveBeenCalled()
    })

    it('names the channel, the next Sunday and the plays so far', async () => {
        getRecapSettingsMock.mockResolvedValue({
            channelId: 'c-1',
            lastPostedAt: new Date('2026-10-11T18:05:00.000Z'),
            yearPostedFor: null,
        })

        await recapCommand.execute({
            interaction: interaction('status'),
        } as any)

        expect(lines()).toEqual([
            'music.recap.statusOn',
            'music.recap.statusNext',
            'music.recap.statusSoFar',
        ])
    })

    it('says a closed week is about to go out', async () => {
        getRecapSettingsMock.mockResolvedValue({
            channelId: 'c-1',
            lastPostedAt: new Date('2026-10-04T18:05:00.000Z'),
            yearPostedFor: null,
        })

        await recapCommand.execute({
            interaction: interaction('status'),
        } as any)

        expect(lines()[1]).toBe('music.recap.statusDueNow')
    })

    it('gives the listening hour when a closed week is still waiting for it', async () => {
        getRecapSettingsMock.mockResolvedValue({
            channelId: 'c-1',
            lastPostedAt: new Date('2026-10-04T18:05:00.000Z'),
            yearPostedFor: null,
        })
        const sendAt = new Date('2026-10-14T20:00:00.000Z')
        scheduledRecapSendMock.mockResolvedValueOnce(sendAt)

        await recapCommand.execute({
            interaction: interaction('status'),
        } as any)

        expect(scheduledRecapSendMock).toHaveBeenCalledWith(
            'g-1',
            new Date('2026-10-11T18:00:00.000Z'),
            new Date('2026-10-11T18:00:00.000Z'),
        )
        expect(lines()[1]).toBe('music.recap.statusNext')
    })

    it('times the next post by the listening hour of the last four weeks', async () => {
        getRecapSettingsMock.mockResolvedValue({
            channelId: 'c-1',
            lastPostedAt: new Date('2026-10-11T18:05:00.000Z'),
            yearPostedFor: null,
        })

        await recapCommand.execute({
            interaction: interaction('status'),
        } as any)

        expect(scheduledRecapSendMock).toHaveBeenCalledWith(
            'g-1',
            new Date('2026-10-18T18:00:00.000Z'),
            new Date('2026-10-14T09:00:00.000Z'),
        )
    })

    it('warns when the channel no longer works or drops the card', async () => {
        getRecapSettingsMock.mockResolvedValue({
            channelId: 'c-1',
            lastPostedAt: new Date('2026-10-11T18:05:00.000Z'),
            yearPostedFor: null,
        })
        resolveRecapChannelMock.mockResolvedValueOnce({
            reason: 'missing_permissions',
        })
        await recapCommand.execute({
            interaction: interaction('status'),
        } as any)
        expect(lines()).toContain('music.recap.statusChannelBroken')

        interactionReplyMock.mockClear()
        resolveRecapChannelMock.mockResolvedValueOnce({
            channel: { id: 'c-1' },
            canAttach: false,
        })
        await recapCommand.execute({
            interaction: interaction('status'),
        } as any)
        expect(lines()).toContain('music.recap.statusNoAttach')
    })

    it('says when the next post is the yearly retrospective', async () => {
        jest.setSystemTime(new Date('2026-12-16T09:00:00.000Z'))
        getRecapSettingsMock.mockResolvedValue({
            channelId: 'c-1',
            lastPostedAt: new Date('2026-12-13T18:05:00.000Z'),
            yearPostedFor: null,
        })

        await recapCommand.execute({
            interaction: interaction('status'),
        } as any)

        expect(lines()).toContain('music.recap.statusYearNext')
    })
})
