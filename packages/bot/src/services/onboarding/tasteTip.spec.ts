import { partial } from '../../../tests/utils/partial.js'
import type { ChatInputCommandInteraction } from 'discord.js'
import { MessageFlags } from 'discord.js'

const prisma = {
    activationEvent: { findFirst: jest.fn() },
    trackHistory: { count: jest.fn() },
}
const recordActivationEventMock = jest.fn()
const infoLogMock = jest.fn()
const errorLogMock = jest.fn()
const getFrontendOriginMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => prisma,
    infoLog: (...a: unknown[]) => infoLogMock(...a),
    errorLog: (...a: unknown[]) => errorLogMock(...a),
}))
jest.mock('@lucky/shared/services', () => ({
    recordActivationEvent: (...a: unknown[]) => recordActivationEventMock(...a),
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string) => key,
}))
jest.mock('../../utils/general/frontendOrigin', () => ({
    getFrontendOrigin: () => getFrontendOriginMock(),
}))
const resolveGuildQueueMock = jest.fn()
jest.mock('../musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...a: unknown[]) => resolveGuildQueueMock(...a),
}))

import {
    TASTE_TIP_MIN_PLAYS,
    maybeSendTasteTip,
    resetTasteTipState,
    tasteTipDescription,
} from './tasteTip'

const NOW = new Date('2026-12-03T20:00:00.000Z')

function interactionFor({
    commandName = 'play',
    replied = true,
    guildId = 'guild-1',
}: {
    commandName?: string
    replied?: boolean
    guildId?: string | null
} = {}) {
    const followUp = jest.fn().mockResolvedValue(undefined)
    const interaction = {
        guildId,
        commandName,
        replied,
        deferred: false,
        client: {},
        followUp,
    }
    return {
        interaction: partial<ChatInputCommandInteraction>(interaction),
        followUp,
    }
}

describe('taste tip', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        resetTasteTipState()
        prisma.activationEvent.findFirst.mockResolvedValue(null)
        prisma.trackHistory.count.mockResolvedValue(TASTE_TIP_MIN_PLAYS)
        recordActivationEventMock.mockResolvedValue(true)
        getFrontendOriginMock.mockReturnValue('https://lucky.example')
        resolveGuildQueueMock.mockReturnValue({
            queue: {
                currentTrack: { title: 'Song' },
                node: { isPaused: () => false },
            },
        })
    })

    it('sends the tip once, ephemerally, after recording it', async () => {
        const { interaction, followUp } = interactionFor()

        await expect(maybeSendTasteTip(interaction, NOW)).resolves.toBe(true)

        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'guild-1',
            'taste_tip',
            'play',
        )
        expect(
            recordActivationEventMock.mock.invocationCallOrder[0],
        ).toBeLessThan(followUp.mock.invocationCallOrder[0])
        const payload = followUp.mock.calls[0][0]
        expect(payload.flags).toBe(MessageFlags.Ephemeral)
        expect(payload.embeds[0].data.title).toBe('music.tasteTip.title')
        expect(payload.components[0].components[0].data.url).toBe(
            'https://lucky.example/music/artists',
        )
    })

    it('never sends it twice to the same guild', async () => {
        prisma.activationEvent.findFirst.mockResolvedValue({ id: 1 })
        const { interaction, followUp } = interactionFor()

        await expect(maybeSendTasteTip(interaction, NOW)).resolves.toBe(false)
        expect(prisma.activationEvent.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { guildDiscordId: 'guild-1', kind: 'taste_tip' },
            }),
        )
        expect(followUp).not.toHaveBeenCalled()
    })

    it('waits until the guild has played enough', async () => {
        prisma.trackHistory.count.mockResolvedValue(TASTE_TIP_MIN_PLAYS - 1)
        const { interaction, followUp } = interactionFor()

        await expect(maybeSendTasteTip(interaction, NOW)).resolves.toBe(false)
        expect(recordActivationEventMock).not.toHaveBeenCalled()
        expect(followUp).not.toHaveBeenCalled()
    })

    it('ignores commands that are not about queueing music', async () => {
        const { interaction, followUp } = interactionFor({
            commandName: 'help',
        })

        await expect(maybeSendTasteTip(interaction, NOW)).resolves.toBe(false)
        expect(prisma.trackHistory.count).not.toHaveBeenCalled()
        expect(followUp).not.toHaveBeenCalled()
    })

    it('stays quiet when nothing is playing', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: null })
        const { interaction, followUp } = interactionFor()

        await expect(maybeSendTasteTip(interaction, NOW)).resolves.toBe(false)
        expect(followUp).not.toHaveBeenCalled()
    })

    it('checks a busy guild at most once an hour', async () => {
        prisma.trackHistory.count.mockResolvedValue(3)
        await maybeSendTasteTip(interactionFor().interaction, NOW)
        await maybeSendTasteTip(
            interactionFor().interaction,
            new Date(NOW.getTime() + 60_000),
        )

        expect(prisma.trackHistory.count).toHaveBeenCalledTimes(1)
    })

    it('sends nothing when the record could not be written', async () => {
        recordActivationEventMock.mockResolvedValue(false)
        const { interaction, followUp } = interactionFor()

        await expect(maybeSendTasteTip(interaction, NOW)).resolves.toBe(false)
        expect(followUp).not.toHaveBeenCalled()
    })

    it('leaves the dashboard button out when there is no dashboard', async () => {
        getFrontendOriginMock.mockReturnValue(null)
        const { interaction, followUp } = interactionFor()

        await maybeSendTasteTip(interaction, NOW)
        expect(followUp.mock.calls[0][0].components).toEqual([])
        expect(
            followUp.mock.calls[0][0].embeds[0].data.description,
        ).not.toContain('music.tasteTip.panelLine')
    })

    it('mentions the dashboard only when it can link to it', async () => {
        const { interaction, followUp } = interactionFor()

        await maybeSendTasteTip(interaction, NOW)
        expect(followUp.mock.calls[0][0].embeds[0].data.description).toContain(
            'music.tasteTip.panelLine',
        )
    })

    it('swallows a failed send so the command is never affected', async () => {
        const { interaction, followUp } = interactionFor()
        followUp.mockRejectedValue(new Error('Unknown interaction'))

        await expect(maybeSendTasteTip(interaction, NOW)).resolves.toBe(false)
        expect(errorLogMock).toHaveBeenCalled()
    })
})

describe('tasteTipDescription', () => {
    it('puts the dashboard line before the closing note', () => {
        expect(tasteTipDescription('intro\n\na\nb\n\nonce', 'web')).toBe(
            'intro\n\na\nb\nweb\n\nonce',
        )
    })

    it('appends the line when there is no closing note', () => {
        expect(tasteTipDescription('a', 'web')).toBe('a\nweb')
    })

    it('keeps the text as is without a dashboard', () => {
        expect(tasteTipDescription('a\n\nonce', null)).toBe('a\n\nonce')
    })
})
