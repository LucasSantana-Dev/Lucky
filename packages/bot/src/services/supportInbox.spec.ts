const mockCreate = jest.fn()
jest.mock('@lucky/shared/services', () => ({
    SupportReportService: class {
        create = mockCreate
    },
}))

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))

jest.mock('@lucky/shared/constants', () => ({
    SUPPORT_GUILD_ID: 'support-guild',
}))

jest.mock('../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(
        async () => (key: string, vars?: Record<string, string>) =>
            vars?.url ? `${key}:${vars.url}` : key,
    ),
}))

import { ChannelType, type ButtonInteraction, type Client } from 'discord.js'
import {
    buildHelpRequestContext,
    ensureHelpPanel,
    handleHelpRequestButton,
    HELP_REQUEST_BUTTON_ID,
    recordFeedbackInInbox,
    resolveHelpChannel,
} from './supportInbox'

const BOT = 'bot-1'

function panelMessage(authorId = BOT) {
    return {
        author: { id: authorId },
        components: [{ components: [{ customId: HELP_REQUEST_BUTTON_ID }] }],
    }
}

function helpChannel(
    options: { pinned?: unknown[]; recent?: unknown[]; name?: string } = {},
) {
    const sent = { pin: jest.fn().mockResolvedValue(undefined) }
    return {
        id: 'help-1',
        name: options.name ?? '🆘-help',
        guildId: 'support-guild',
        guild: { preferredLocale: 'en-US' },
        type: ChannelType.GuildText,
        send: jest.fn().mockResolvedValue(sent),
        sent,
        messages: {
            fetchPinned: jest
                .fn()
                .mockResolvedValue(
                    new Map((options.pinned ?? []).map((m, i) => [`p${i}`, m])),
                ),
            fetch: jest
                .fn()
                .mockResolvedValue(
                    new Map((options.recent ?? []).map((m, i) => [`r${i}`, m])),
                ),
        },
        threads: {
            create: jest.fn().mockResolvedValue({
                url: 'https://discord.com/channels/g/thread-1',
                send: jest.fn().mockResolvedValue(undefined),
            }),
        },
    }
}

function clientWith(channel: unknown): Client {
    const channels = new Map([['c', channel]])
    return {
        user: { id: BOT },
        channels: { fetch: jest.fn().mockResolvedValue(channel) },
        guilds: {
            cache: new Map([
                [
                    'support-guild',
                    {
                        channels: {
                            cache: {
                                find: (fn: (c: unknown) => boolean) =>
                                    [...channels.values()].find(fn),
                            },
                        },
                    },
                ],
            ]),
        },
    } as unknown as Client
}

describe('supportInbox', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        delete process.env.SUPPORT_HELP_CHANNEL_ID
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

    describe('resolveHelpChannel', () => {
        it('finds the support server channel named help by default', async () => {
            const channel = helpChannel()
            await expect(resolveHelpChannel(clientWith(channel))).resolves.toBe(
                channel,
            )
        })

        it('uses SUPPORT_HELP_CHANNEL_ID when set and rejects non-text channels', async () => {
            process.env.SUPPORT_HELP_CHANNEL_ID = '999'
            const forum = { ...helpChannel(), type: ChannelType.GuildForum }
            const client = clientWith(forum)
            await expect(resolveHelpChannel(client)).resolves.toBeNull()
            expect(client.channels.fetch).toHaveBeenCalledWith('999')
        })
    })

    describe('ensureHelpPanel', () => {
        it('posts and pins the panel when it is missing', async () => {
            const channel = helpChannel({ recent: [panelMessage('someone')] })
            await ensureHelpPanel(clientWith(channel))
            expect(channel.send).toHaveBeenCalledTimes(1)
            const panel = channel.send.mock.calls[0][0]
            expect(panel.embeds[0].data.title).toBe('helpDesk.panel.title')
            expect(panel.components[0].components[0].data.label).toBe(
                'helpDesk.panel.button',
            )
            expect(channel.sent.pin).toHaveBeenCalled()
        })

        it('does nothing when the panel is already pinned', async () => {
            const channel = helpChannel({ pinned: [panelMessage()] })
            await ensureHelpPanel(clientWith(channel))
            expect(channel.send).not.toHaveBeenCalled()
        })

        it('never throws when the channel cannot be read', async () => {
            const channel = helpChannel()
            channel.send.mockRejectedValueOnce(new Error('Missing Access'))
            await expect(
                ensureHelpPanel(clientWith(channel)),
            ).resolves.toBeUndefined()
        })
    })

    it('builds the inbox text with subject, author, details and thread', () => {
        expect(
            buildHelpRequestContext({
                subject: 'Bot mudo',
                details: 'toca mas não sai som',
                displayName: 'Aninha',
                username: 'ana',
                threadUrl: 'https://discord.com/channels/g/t',
            }),
        ).toBe(
            '# Bot mudo\nAninha (@ana):\ntoca mas não sai som\nhttps://discord.com/channels/g/t',
        )
    })

    describe('handleHelpRequestButton', () => {
        function buttonIn(channel: unknown, submitted = true) {
            const submit = {
                id: 'sub-1',
                guildId: 'support-guild',
                channel,
                user: { id: 'u1', username: 'ana', globalName: 'Ana' },
                member: { displayName: 'Aninha' },
                fields: {
                    getTextInputValue: (id: string) =>
                        id.endsWith('subject') ? ' Bot mudo ' : 'sem som',
                },
                deferReply: jest.fn().mockResolvedValue(undefined),
                editReply: jest.fn().mockResolvedValue(undefined),
            }
            const interaction = {
                id: 'int-1',
                guildId: 'support-guild',
                user: { id: 'u1' },
                showModal: jest.fn().mockResolvedValue(undefined),
                awaitModalSubmit: submitted
                    ? jest.fn().mockResolvedValue(submit)
                    : jest.fn().mockRejectedValue(new Error('time')),
            }
            return {
                interaction: interaction as unknown as ButtonInteraction,
                submit,
            }
        }

        it('opens a thread, saves the request and links the thread', async () => {
            const channel = helpChannel()
            const { interaction, submit } = buttonIn(channel)
            await handleHelpRequestButton(interaction)

            expect(channel.threads.create).toHaveBeenCalledWith(
                expect.objectContaining({ name: 'Bot mudo' }),
            )
            expect(mockCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    surface: 'discord',
                    errorCategory: 'help-channel',
                    submissionKey: 'help-request:sub-1',
                    context: expect.stringContaining(
                        'https://discord.com/channels/g/thread-1',
                    ),
                }),
            )
            expect(submit.editReply).toHaveBeenCalledWith(
                'helpDesk.threadOpened:https://discord.com/channels/g/thread-1',
            )
        })

        it('still saves the request when the thread cannot be made', async () => {
            const channel = helpChannel()
            channel.threads.create.mockRejectedValueOnce(new Error('no perms'))
            const { interaction, submit } = buttonIn(channel)
            await handleHelpRequestButton(interaction)

            expect(mockCreate).toHaveBeenCalled()
            expect(submit.editReply).toHaveBeenCalledWith('helpDesk.received')
        })

        it('tells the user when nothing could be saved', async () => {
            const channel = helpChannel()
            channel.threads.create.mockRejectedValueOnce(new Error('no perms'))
            mockCreate.mockRejectedValueOnce(new Error('db down'))
            const { interaction, submit } = buttonIn(channel)
            await handleHelpRequestButton(interaction)

            expect(submit.editReply).toHaveBeenCalledWith('helpDesk.failed')
        })

        it('does nothing when the form is dismissed', async () => {
            const channel = helpChannel()
            const { interaction } = buttonIn(channel, false)
            await handleHelpRequestButton(interaction)

            expect(channel.threads.create).not.toHaveBeenCalled()
            expect(mockCreate).not.toHaveBeenCalled()
        })
    })
})
