import { ButtonStyle, MessageFlags, PermissionFlagsBits } from 'discord.js'
import type { ButtonInteraction } from 'discord.js'
import type { TFunction } from 'i18next'

type AnyFn = (...args: any[]) => any
const disableRecapMock = jest.fn()
const errorLogMock = jest.fn()

jest.mock('../../services/recap/recapStore', () => ({
    disableRecap: (...a: unknown[]) => disableRecapMock(...a),
}))
jest.mock('@lucky/shared/utils', () => ({
    errorLog: (...a: unknown[]) => errorLogMock(...a),
    infoLog: jest.fn(),
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string) => key,
}))
jest.mock('../../services/feedbackService', () => ({
    buildFeedbackReportCustomId: (name: string) => `feedback_report:${name}:`,
}))
const recordActivationEventMock = jest.fn()
jest.mock('@lucky/shared/services', () => ({
    getWeeklyRecap: jest.fn(),
    recordActivationEvent: (...a: unknown[]) => recordActivationEventMock(...a),
}))
jest.mock('@lucky/shared/config', () => ({
    ENVIRONMENT_CONFIG: { PLAYER: { CONNECTION_TIMEOUT: 5000 } },
}))
jest.mock('../../services/recap/recapWindow', () => ({
    latestRecapBoundary: jest.fn(),
    recapWindow: jest.fn(),
}))
jest.mock('../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: jest.fn(),
}))
jest.mock('../../utils/monitoring/prometheus', () => ({
    recapMixPlayedTotal: { inc: jest.fn() },
}))

import {
    buildRecapOffRow,
    handleRecapOffButton,
    RECAP_OFF_BUTTON_ID,
} from './recapOffButton'

function makeInteraction(canManage: boolean) {
    return {
        customId: RECAP_OFF_BUTTON_ID,
        guildId: 'g-1',
        memberPermissions: {
            has: (perm: bigint) =>
                canManage && perm === PermissionFlagsBits.ManageGuild,
        },
        reply: jest.fn().mockResolvedValue(undefined),
        deferUpdate: jest.fn().mockResolvedValue(undefined),
        editReply: jest.fn().mockResolvedValue(undefined),
        followUp: jest.fn().mockResolvedValue(undefined),
    }
}

const ephemeral = (content: string) => ({
    content,
    flags: MessageFlags.Ephemeral,
})

describe('recap off button (#2738)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        disableRecapMock.mockResolvedValue(true)
    })

    it('builds a row with mix, off and feedback buttons in order', () => {
        const t = ((key: string) => key) as unknown as TFunction
        const saved = process.env.WEBAPP_BACKEND_URL
        delete process.env.WEBAPP_BACKEND_URL
        const components = buildRecapOffRow(t).toJSON().components
        if (saved === undefined) delete process.env.WEBAPP_BACKEND_URL
        else process.env.WEBAPP_BACKEND_URL = saved
        expect(components).toHaveLength(4)
        expect(components[2]).toEqual(
            expect.objectContaining({
                custom_id: 'feedback_report:recap:',
                label: 'music.recap.feedbackButton',
                style: ButtonStyle.Secondary,
            }),
        )
        expect(components[3]).toEqual(
            expect.objectContaining({
                style: ButtonStyle.Link,
                label: 'general.links.vote',
                url: 'https://top.gg/bot/962198089161134131/vote',
            }),
        )
        expect(components[0]).toEqual(
            expect.objectContaining({
                custom_id: 'recap_mix',
                label: 'music.recap.mixButton',
                style: ButtonStyle.Primary,
                emoji: expect.objectContaining({ name: '▶️' }),
            }),
        )
        expect(components[1]).toEqual(
            expect.objectContaining({
                custom_id: RECAP_OFF_BUTTON_ID,
                label: 'music.recap.offButton',
            }),
        )
    })

    it('adds a tracked invite link when a backend is configured', () => {
        const t = ((key: string) => key) as unknown as TFunction
        const saved = process.env.WEBAPP_BACKEND_URL
        process.env.WEBAPP_BACKEND_URL = 'https://api.example.com/some/path'
        const components = buildRecapOffRow(t).toJSON().components
        if (saved === undefined) delete process.env.WEBAPP_BACKEND_URL
        else process.env.WEBAPP_BACKEND_URL = saved
        expect(components).toHaveLength(5)
        expect(components[4]).toEqual(
            expect.objectContaining({ label: 'general.links.vote' }),
        )
        expect(components[3]).toEqual(
            expect.objectContaining({
                style: ButtonStyle.Link,
                label: 'music.recap.inviteButton',
                url: 'https://api.example.com/invite?utm_source=recap&utm_medium=card',
            }),
        )
    })

    it('turns the recap off and removes the button', async () => {
        const interaction = makeInteraction(true)

        await handleRecapOffButton(interaction as unknown as ButtonInteraction)

        expect(disableRecapMock).toHaveBeenCalledWith('g-1')
        // Acked before the DB call, so a slow write cannot expire the click.
        expect(
            interaction.deferUpdate.mock.invocationCallOrder[0],
        ).toBeLessThan(disableRecapMock.mock.invocationCallOrder[0])
        expect(interaction.editReply).toHaveBeenCalledWith({ components: [] })
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.recap.disabled'),
        )
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'g-1',
            'recap_disabled',
            'card',
        )
    })

    it('says so when the recap was already off', async () => {
        disableRecapMock.mockResolvedValue(false)
        const interaction = makeInteraction(true)

        await handleRecapOffButton(interaction as unknown as ButtonInteraction)

        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.recap.alreadyOff'),
        )
        expect(recordActivationEventMock).not.toHaveBeenCalled()
    })

    it('refuses members without Manage Server and keeps the button', async () => {
        const interaction = makeInteraction(false)

        await handleRecapOffButton(interaction as unknown as ButtonInteraction)

        expect(interaction.deferUpdate).toHaveBeenCalled()
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.recap.needManageGuild'),
        )
        expect(disableRecapMock).not.toHaveBeenCalled()
        expect(interaction.editReply).not.toHaveBeenCalled()
    })

    it('reports a failed write without removing the button', async () => {
        disableRecapMock.mockRejectedValue(new Error('db down'))
        const interaction = makeInteraction(true)

        await handleRecapOffButton(interaction as unknown as ButtonInteraction)

        expect(errorLogMock).toHaveBeenCalled()
        expect(interaction.deferUpdate).toHaveBeenCalled()
        expect(interaction.editReply).not.toHaveBeenCalled()
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.recap.failed'),
        )
    })
})
