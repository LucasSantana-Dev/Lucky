import { partial } from '../../../tests/utils/partial.js'
import { MessageFlags } from 'discord.js'

const telemetryLogMock = jest.fn()
const errorLogMock = jest.fn()
const renderPortraitMock = jest.fn()
const unlockedUntilMock = jest.fn()
const recallPortraitMock = jest.fn()
const rememberPortraitMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    telemetryLog: (...a: unknown[]) => telemetryLogMock(...a),
    errorLog: (...a: unknown[]) => errorLogMock(...a),
}))
jest.mock('@lucky/shared/constants', () => ({
    TOP_GG_VOTE_URL: 'https://top.gg/bot/1/vote',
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
jest.mock('../../utils/command/commandValidations', () => ({
    requireGuild: async () => true,
}))
jest.mock('@lucky/shared/services/render/portraitCard', () => ({
    MIN_PORTRAIT_PLAYS: 5,
    renderPortrait: (...a: unknown[]) => renderPortraitMock(...a),
}))
jest.mock('@lucky/shared/services/render/portraitAccess', () => ({
    portraitUnlockedUntil: (...a: unknown[]) => unlockedUntilMock(...a),
}))
const achievementsBlockMock = jest.fn()
jest.mock('../../services/achievements/achievementsBlock', () => ({
    achievementsBlock: (...a: unknown[]) => achievementsBlockMock(...a),
}))
jest.mock('../../services/portrait/portraitCache', () => ({
    recallPortrait: (...a: unknown[]) => recallPortraitMock(...a),
    rememberPortrait: (...a: unknown[]) => rememberPortraitMock(...a),
}))

import portraitCommand, { PORTRAIT_SHARE_BUTTON_ID } from './commands/portrait'
import { handlePortraitShareButton } from './portraitShareButton'

const UNTIL = new Date('2026-12-04T08:00:00.000Z')
const JPEG = Buffer.from('jpeg')

function commandInteraction() {
    const editReply = jest.fn().mockResolvedValue(undefined)
    const interaction = {
        guildId: 'g1',
        user: { id: 'u1', displayName: 'Luk' },
        member: { displayName: 'Luk Server' },
        deferReply: jest.fn().mockResolvedValue(undefined),
        editReply,
    }
    return {
        interaction: partial(interaction),
        editReply,
    }
}

function buttonInteraction(sendable = true) {
    const send = jest.fn().mockResolvedValue(undefined)
    const followUp = jest.fn().mockResolvedValue(undefined)
    const editReply = jest.fn().mockResolvedValue(undefined)
    const interaction = {
        guildId: 'g1',
        user: { id: 'u1', displayName: 'Luk' },
        member: { displayName: 'Luk Server' },
        message: { id: 'm1' },
        channel: { isSendable: () => sendable, send },
        deferUpdate: jest.fn().mockResolvedValue(undefined),
        followUp,
        editReply,
    }
    return {
        interaction: partial(interaction),
        send,
        followUp,
        editReply,
    }
}

const execute = (interaction: never) =>
    (
        portraitCommand as unknown as {
            execute: (p: { interaction: never }) => Promise<void>
        }
    ).execute({ interaction })

describe('/portrait', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        unlockedUntilMock.mockResolvedValue(UNTIL)
        achievementsBlockMock.mockResolvedValue('')
        renderPortraitMock.mockResolvedValue({
            ok: true,
            jpeg: JPEG,
            plays: 20,
        })
    })

    it('shows earned badges without a vote', async () => {
        unlockedUntilMock.mockResolvedValue(null)
        achievementsBlockMock.mockResolvedValue('\n\n**🏅 Conquistas**')
        const { interaction, editReply } = commandInteraction()

        await execute(interaction)

        expect(achievementsBlockMock).toHaveBeenCalledWith('u1', 'pt-BR')
        expect(editReply.mock.calls[0][0].content).toBe(
            'music.portrait.locked\n\n**🏅 Conquistas**',
        )
    })

    it('adds the badges under the card once unlocked', async () => {
        achievementsBlockMock.mockResolvedValue('\n\nB')
        const { interaction, editReply } = commandInteraction()

        await execute(interaction)

        expect(editReply.mock.calls[0][0].content).toMatch(/\n\nB$/)
    })

    it('answers privately with the vote link when the member has not voted', async () => {
        unlockedUntilMock.mockResolvedValue(null)
        const { interaction, editReply } = commandInteraction()

        await execute(interaction)

        expect(
            (interaction as unknown as { deferReply: jest.Mock }).deferReply,
        ).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral })
        const reply = editReply.mock.calls[0][0]
        expect(reply.content).toBe('music.portrait.locked')
        expect(reply.components[0].components[0].data.url).toBe(
            'https://top.gg/bot/1/vote',
        )
        expect(renderPortraitMock).not.toHaveBeenCalled()
    })

    it('sends the card with the share button once unlocked', async () => {
        const { interaction, editReply } = commandInteraction()

        await execute(interaction)

        expect(renderPortraitMock).toHaveBeenCalledWith(
            'u1',
            'Luk Server',
            'g1',
            'pt-BR',
            { renderEnabled: true },
        )
        const reply = editReply.mock.calls[0][0]
        expect(reply.files).toHaveLength(1)
        expect(reply.components[0].components[0].data.custom_id).toBe(
            PORTRAIT_SHARE_BUTTON_ID,
        )
        expect(rememberPortraitMock).toHaveBeenCalledWith('u1', 'g1', JPEG)
    })

    it('passes the renderer kill switch and reports unavailable', async () => {
        renderEnabledMock.mockReturnValueOnce(false)
        renderPortraitMock.mockResolvedValue({
            ok: false,
            reason: 'unavailable',
            plays: 20,
        })
        const { interaction, editReply } = commandInteraction()

        await execute(interaction)

        expect(renderPortraitMock.mock.calls[0][4]).toEqual({
            renderEnabled: false,
        })
        expect(editReply.mock.calls[0][0].content).toBe(
            'music.portrait.unavailable',
        )
    })

    it('says how many requests are missing', async () => {
        renderPortraitMock.mockResolvedValue({
            ok: false,
            reason: 'not_enough',
            plays: 2,
        })
        const { interaction, editReply } = commandInteraction()

        await execute(interaction)

        expect(editReply.mock.calls[0][0].content).toBe(
            'music.portrait.notEnough {"count":2,"min":5}',
        )
    })
})

describe('portrait share button', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        recallPortraitMock.mockReturnValue(JPEG)
        unlockedUntilMock.mockResolvedValue(UNTIL)
    })

    it('posts the remembered card without pinging and removes the button', async () => {
        const { interaction, send, editReply } = buttonInteraction()

        await handlePortraitShareButton(interaction)

        const payload = send.mock.calls[0][0]
        expect(payload.content).toBe('music.portrait.shared {"user":"<@u1>"}')
        expect(payload.allowedMentions).toEqual({ parse: [] })
        expect(payload.files).toHaveLength(1)
        expect(renderPortraitMock).not.toHaveBeenCalled()
        expect(editReply).toHaveBeenCalledWith({ components: [] })
    })

    it('renders again when the card expired and the vote still counts', async () => {
        recallPortraitMock.mockReturnValue(null)
        renderPortraitMock.mockResolvedValue({ ok: true, jpeg: JPEG, plays: 9 })
        const { interaction, send } = buttonInteraction()

        await handlePortraitShareButton(interaction)

        expect(renderPortraitMock).toHaveBeenCalledWith(
            'u1',
            'Luk Server',
            'g1',
            'pt-BR',
            { renderEnabled: true },
        )
        expect(send).toHaveBeenCalled()
    })

    it('asks for a new vote when the card expired with the vote', async () => {
        recallPortraitMock.mockReturnValue(null)
        unlockedUntilMock.mockResolvedValue(null)
        const { interaction, send, followUp } = buttonInteraction()

        await handlePortraitShareButton(interaction)

        expect(send).not.toHaveBeenCalled()
        expect(followUp.mock.calls[0][0].content).toBe('music.portrait.locked')
    })

    it('asks for a new vote before sharing a remembered card', async () => {
        unlockedUntilMock.mockResolvedValue(null)
        const { interaction, send, followUp } = buttonInteraction()

        await handlePortraitShareButton(interaction)

        expect(send).not.toHaveBeenCalled()
        expect(followUp.mock.calls[0][0].content).toBe('music.portrait.locked')
    })

    it('says how many requests are missing when the new render has too few', async () => {
        recallPortraitMock.mockReturnValue(null)
        renderPortraitMock.mockResolvedValue({
            ok: false,
            reason: 'not_enough',
            plays: 3,
        })
        const { interaction, send, followUp } = buttonInteraction()

        await handlePortraitShareButton(interaction)

        expect(send).not.toHaveBeenCalled()
        expect(followUp.mock.calls[0][0].content).toBe(
            'music.portrait.notEnough {"count":3,"min":5}',
        )
        expect(telemetryLogMock).toHaveBeenCalledWith('portrait', {
            guildId: 'g1',
            kind: 'not_enough',
        })
    })

    it('posts once on a double click', async () => {
        let release: () => void = () => undefined
        unlockedUntilMock.mockReturnValue(
            new Promise((resolve) => {
                release = () => resolve(UNTIL)
            }),
        )
        const { interaction, send } = buttonInteraction()

        const first = handlePortraitShareButton(interaction)
        await handlePortraitShareButton(interaction)
        release()
        await first

        expect(send).toHaveBeenCalledTimes(1)
    })

    it('reports a channel it cannot post in and keeps the button', async () => {
        const { interaction, followUp, editReply } = buttonInteraction(false)

        await handlePortraitShareButton(interaction)

        expect(followUp).toHaveBeenCalledWith({
            content: 'music.portrait.shareFailed',
            flags: MessageFlags.Ephemeral,
        })
        expect(editReply).not.toHaveBeenCalled()
    })
})
