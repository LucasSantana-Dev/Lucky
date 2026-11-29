import { ChannelType } from 'discord.js'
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
}))
jest.mock('../../../services/recap/recapScheduler', () => ({
    resolveRecapChannel: (...a: unknown[]) => resolveRecapChannelMock(...a),
}))
jest.mock('@lucky/shared/services', () => ({
    getWeeklyRecap: (...a: unknown[]) => getWeeklyRecapMock(...a),
    getYearRecap: (...a: unknown[]) => getYearRecapMock(...a),
}))
jest.mock('../../../services/recap/recapIdentity', () => ({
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

function interaction(sub: 'channel' | 'off' | 'year', canManage = true) {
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
