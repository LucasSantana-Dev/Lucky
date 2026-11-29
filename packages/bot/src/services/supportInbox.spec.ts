const mockCreate = jest.fn()
jest.mock('@lucky/shared/services', () => ({
    SupportReportService: class {
        create = mockCreate
    },
}))

const mockFindMany = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => ({ supportReport: { findMany: mockFindMany } }),
    errorLog: jest.fn(),
    infoLog: jest.fn(),
}))

import { ChannelType, type Client, type Message } from 'discord.js'
import {
    backfillHelpChannel,
    buildHelpMessageContext,
    isHelpChannelMessage,
    recordFeedbackInInbox,
    recordHelpMessage,
} from './supportInbox'

const HELP = '111'

function message(overrides: Record<string, unknown> = {}): Message {
    return {
        id: 'm1',
        channelId: HELP,
        guildId: 'g1',
        content: 'o bot parou de tocar',
        system: false,
        author: { bot: false, username: 'ana', globalName: 'Ana' },
        member: { displayName: 'Aninha' },
        attachments: new Map(),
        url: 'https://discord.com/channels/g1/111/m1',
        createdAt: new Date('2026-11-29T20:00:00Z'),
        channel: { isThread: () => false },
        ...overrides,
    } as unknown as Message
}

describe('supportInbox', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        process.env.SUPPORT_HELP_CHANNEL_ID = HELP
    })
    afterAll(() => {
        delete process.env.SUPPORT_HELP_CHANNEL_ID
    })

    describe('isHelpChannelMessage', () => {
        it('accepts human messages in the help channel and its threads', () => {
            expect(isHelpChannelMessage(message())).toBe(true)
            expect(
                isHelpChannelMessage(
                    message({
                        channelId: 'thread-1',
                        channel: { isThread: () => true, parentId: HELP },
                    }),
                ),
            ).toBe(true)
        })

        it('ignores bots, other channels and a disabled inbox', () => {
            expect(
                isHelpChannelMessage(
                    message({ author: { bot: true, username: 'b' } }),
                ),
            ).toBe(false)
            expect(isHelpChannelMessage(message({ channelId: '222' }))).toBe(
                false,
            )
            delete process.env.SUPPORT_HELP_CHANNEL_ID
            expect(isHelpChannelMessage(message())).toBe(false)
        })
    })

    it('builds context with nickname, text, attachments and jump link', () => {
        const context = buildHelpMessageContext(
            message({
                channel: { isThread: () => true, name: 'Sem som' },
                attachments: new Map([
                    ['a', { url: 'https://cdn.discordapp.com/x.png' }],
                ]),
            }),
        )
        expect(context).toBe(
            [
                '# Sem som',
                'Aninha (@ana):',
                'o bot parou de tocar',
                'https://cdn.discordapp.com/x.png',
                'https://discord.com/channels/g1/111/m1',
            ].join('\n'),
        )
    })

    it('saves a help message keyed by message id with its original time', async () => {
        await recordHelpMessage(message())
        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                surface: 'discord',
                errorCategory: 'help-channel',
                guildId: 'g1',
                submissionKey: 'discord:m1',
                createdAt: new Date('2026-11-29T20:00:00Z'),
            }),
        )
    })

    it('skips messages with no text or attachment', async () => {
        await recordHelpMessage(message({ content: '' }))
        expect(mockCreate).not.toHaveBeenCalled()
    })

    it('mirrors feedback with a stable key and never throws', async () => {
        mockCreate.mockRejectedValueOnce(new Error('db down'))
        await expect(
            recordFeedbackInInbox({
                feedbackId: 'fb-1',
                guildId: 'g1',
                category: 'idea',
                text: 'modo karaoke',
            }),
        ).resolves.toBeUndefined()
        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                surface: 'bot',
                errorCategory: 'feedback:idea',
                submissionKey: 'feedback:fb-1',
            }),
        )
    })

    it('backfill saves only messages not stored yet', async () => {
        const old = message({ id: 'm1' })
        const fresh = message({ id: 'm2' })
        const channel = {
            type: ChannelType.GuildText,
            isTextBased: () => true,
            messages: {
                fetch: jest.fn().mockResolvedValue(
                    new Map([
                        ['m1', old],
                        ['m2', fresh],
                    ]),
                ),
            },
        }
        const client = {
            channels: { fetch: jest.fn().mockResolvedValue(channel) },
        } as unknown as Client
        mockFindMany.mockResolvedValue([{ submissionKey: 'discord:m1' }])

        await backfillHelpChannel(client)

        expect(mockCreate).toHaveBeenCalledTimes(1)
        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({ submissionKey: 'discord:m2' }),
        )
    })
})
