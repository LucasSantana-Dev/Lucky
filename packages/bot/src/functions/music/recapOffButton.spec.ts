import { ComponentType, MessageFlags, PermissionFlagsBits } from 'discord.js'
import type { ButtonInteraction } from 'discord.js'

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
    handleRecapOffButton,
    recapComponentsWithoutButtons,
    RECAP_OFF_BUTTON_ID,
} from './recapOffButton'

function makeInteraction(
    canManage: boolean,
    message: {
        flags: { has: (f: number) => boolean }
        components: Array<{ toJSON(): unknown }>
    } = { flags: { has: () => false }, components: [] },
) {
    return {
        message,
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

describe('recap off button on a Components V2 recap', () => {
    const container = {
        type: ComponentType.Container,
        components: [
            { type: ComponentType.TextDisplay, content: '## week' },
            { type: ComponentType.MediaGallery, items: [] },
            { type: ComponentType.ActionRow, components: [] },
            {
                type: ComponentType.Section,
                components: [{ type: ComponentType.TextDisplay, content: 'x' }],
                accessory: { type: ComponentType.Button },
            },
        ],
    }

    it('keeps the text and cards, drops the buttons, marks it off', () => {
        const out = recapComponentsWithoutButtons(
            [{ toJSON: () => container }],
            'off',
        )
        expect(out).toEqual([
            {
                type: ComponentType.Container,
                components: [
                    { type: ComponentType.TextDisplay, content: '## week' },
                    { type: ComponentType.MediaGallery, items: [] },
                    { type: ComponentType.TextDisplay, content: '-# off' },
                ],
            },
        ])
    })

    it('edits the V2 message instead of clearing it', async () => {
        disableRecapMock.mockResolvedValue(true)
        const i = makeInteraction(true, {
            flags: { has: (f) => f === MessageFlags.IsComponentsV2 },
            components: [{ toJSON: () => container }],
        })
        await handleRecapOffButton(i as unknown as ButtonInteraction)
        const edited = i.editReply.mock.calls[0][0].components
        expect(edited).toHaveLength(1)
        expect(edited[0].components.at(-1)).toEqual({
            type: ComponentType.TextDisplay,
            content: '-# music.recap.offDone',
        })
    })

    it('marks the second message off when its row held the switch', () => {
        const out = recapComponentsWithoutButtons(
            [
                {
                    toJSON: () => ({
                        type: ComponentType.TextDisplay,
                        content: 'vote',
                    }),
                },
                {
                    toJSON: () => ({
                        type: ComponentType.ActionRow,
                        components: [],
                    }),
                },
            ],
            'off',
        )
        expect(out).toEqual([
            { type: ComponentType.TextDisplay, content: 'vote' },
            { type: ComponentType.TextDisplay, content: '-# off' },
        ])
    })
})
