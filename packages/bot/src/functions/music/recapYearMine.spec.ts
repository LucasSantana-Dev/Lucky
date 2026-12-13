import { partial } from '../../../tests/utils/partial.js'
import { MessageFlags } from 'discord.js'

const telemetryLogMock = jest.fn()
const errorLogMock = jest.fn()
const renderPortraitMock = jest.fn()
const recallPortraitMock = jest.fn()
const rememberPortraitMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    telemetryLog: (...a: unknown[]) => telemetryLogMock(...a),
    errorLog: (...a: unknown[]) => errorLogMock(...a),
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string, opts?: object) =>
        opts ? `${key} ${JSON.stringify(opts)}` : key,
    languageForInteraction: async () => 'pt-BR',
}))
const renderEnabledMock = jest.fn(() => true)
jest.mock('../../config/featureFlags', () => ({
    isRecapRenderEnabled: () => renderEnabledMock(),
}))
jest.mock('@lucky/shared/services/render/portraitCard', () => ({
    MIN_PORTRAIT_PLAYS: 5,
    renderPortrait: (...a: unknown[]) => renderPortraitMock(...a),
}))
jest.mock('../../services/recap/recapYear', () => ({
    RECAP_YEAR_MINE_BUTTON_ID: 'recap_year_mine',
}))
jest.mock('../../services/portrait/portraitCache', () => ({
    recallPortrait: (...a: unknown[]) => recallPortraitMock(...a),
    rememberPortrait: (...a: unknown[]) => rememberPortraitMock(...a),
}))

import {
    handleYearMineButton,
    handleYearMineShareButton,
    isYearMineShareId,
    resetYearMineShares,
} from './recapYearMine'

const JPEG = Buffer.from('jpeg')
const POSTED = new Date('2026-12-13T18:00:00.000Z')

function interaction(sendable = true, overrides: Record<string, unknown> = {}) {
    const send = jest.fn().mockResolvedValue(undefined)
    const followUp = jest.fn().mockResolvedValue(undefined)
    const editReply = jest.fn().mockResolvedValue(undefined)
    const deferReply = jest.fn().mockResolvedValue(undefined)
    const value = {
        guildId: 'g1',
        user: { id: 'u1', displayName: 'Luk' },
        member: { displayName: 'Luk Server' },
        message: { id: 'm1', createdAt: POSTED },
        channel: { isSendable: () => sendable, send },
        deferReply,
        deferUpdate: jest.fn().mockResolvedValue(undefined),
        followUp,
        editReply,
        customId: 'recap_year_mine_share:2026',
        ...overrides,
    }
    return {
        interaction: partial(value),
        send,
        followUp,
        editReply,
        deferReply,
    }
}

describe('my retrospective button', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        renderPortraitMock.mockResolvedValue({ ok: true, jpeg: JPEG, plays: 9 })
    })

    it('answers privately with the card of this server and year, no vote needed', async () => {
        const { interaction: i, editReply, deferReply } = interaction()

        await handleYearMineButton(i)

        expect(deferReply).toHaveBeenCalledWith({
            flags: MessageFlags.Ephemeral,
        })
        expect(renderPortraitMock).toHaveBeenCalledWith(
            'u1',
            'Luk Server',
            'g1',
            'pt-BR',
            { renderEnabled: true, year: { year: 2026, guildId: 'g1' } },
        )
        expect(rememberPortraitMock).toHaveBeenCalledWith(
            'u1',
            'year2026:g1',
            JPEG,
        )
        const reply = editReply.mock.calls[0][0]
        expect(reply.content).toBe('music.recap.yearMineReady {"year":2026}')
        expect(reply.files).toHaveLength(1)
        expect(reply.components[0].toJSON().components[0].custom_id).toBe(
            'recap_year_mine_share:2026',
        )
        expect(telemetryLogMock).toHaveBeenCalledWith('recap_year_mine', {
            guildId: 'g1',
            kind: 'rendered',
        })
    })

    it('says how many requests are missing', async () => {
        renderPortraitMock.mockResolvedValue({
            ok: false,
            reason: 'not_enough',
            plays: 2,
        })
        const { interaction: i, editReply } = interaction()

        await handleYearMineButton(i)

        expect(editReply.mock.calls[0][0].content).toBe(
            'music.recap.yearMineNotEnough {"count":2,"min":5,"year":2026}',
        )
    })

    it('reports an unavailable renderer', async () => {
        renderPortraitMock.mockResolvedValue({
            ok: false,
            reason: 'unavailable',
            plays: 9,
        })
        const { interaction: i, editReply } = interaction()

        await handleYearMineButton(i)

        expect(editReply.mock.calls[0][0].content).toBe(
            'music.portrait.unavailable',
        )
    })
})

describe('my retrospective share button', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        resetYearMineShares()
        recallPortraitMock.mockReturnValue(JPEG)
        renderPortraitMock.mockResolvedValue({ ok: true, jpeg: JPEG, plays: 9 })
    })

    it('posts the remembered card without pinging and removes the button', async () => {
        const { interaction: i, send, editReply } = interaction()

        await handleYearMineShareButton(i)

        expect(recallPortraitMock).toHaveBeenCalledWith('u1', 'year2026:g1')
        expect(renderPortraitMock).not.toHaveBeenCalled()
        const message = send.mock.calls[0][0]
        expect(message.content).toBe(
            'music.recap.yearMineShared {"user":"<@u1>","year":2026}',
        )
        expect(message.allowedMentions).toEqual({ parse: [] })
        expect(editReply).toHaveBeenCalledWith({ components: [] })
    })

    it('renders again when the card expired', async () => {
        recallPortraitMock.mockReturnValue(null)
        const { interaction: i, send } = interaction()

        await handleYearMineShareButton(i)

        expect(renderPortraitMock).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledTimes(1)
    })

    it('reports a channel it cannot post in and keeps the button', async () => {
        const { interaction: i, followUp, editReply } = interaction(false)

        await handleYearMineShareButton(i)

        expect(followUp.mock.calls[0][0].content).toBe(
            'music.portrait.shareFailed',
        )
        expect(editReply).not.toHaveBeenCalled()
    })

    it('keeps the retrospective year when the card is shared in January', async () => {
        recallPortraitMock.mockReturnValue(null)
        const { interaction: i, send } = interaction(true, {
            message: {
                id: 'm-jan',
                createdAt: new Date('2027-01-03T10:00:00.000Z'),
            },
        })

        await handleYearMineShareButton(i)

        expect(recallPortraitMock).toHaveBeenCalledWith('u1', 'year2026:g1')
        expect(renderPortraitMock.mock.calls[0][4]).toEqual({
            renderEnabled: true,
            year: { year: 2026, guildId: 'g1' },
        })
        expect(send.mock.calls[0][0].content).toContain('"year":2026')
    })

    it('does not post again when removing the button failed', async () => {
        const {
            interaction: i,
            send,
            editReply,
        } = interaction(true, {
            message: { id: 'm-again', createdAt: POSTED },
        })
        editReply.mockRejectedValue(new Error('gone'))

        await handleYearMineShareButton(i)
        await handleYearMineShareButton(i)

        expect(send).toHaveBeenCalledTimes(1)
    })

    it('posts once on a double click', async () => {
        const { interaction: i, send } = interaction()

        await Promise.all([
            handleYearMineShareButton(i),
            handleYearMineShareButton(i),
        ])

        expect(send).toHaveBeenCalledTimes(1)
    })
})

describe('isYearMineShareId', () => {
    it('matches the share button of any year only', () => {
        expect(isYearMineShareId('recap_year_mine_share:2026')).toBe(true)
        expect(isYearMineShareId('recap_year_mine_share')).toBe(true)
        expect(isYearMineShareId('recap_year_mine')).toBe(false)
    })
})
