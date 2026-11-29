const mockUpsert = jest.fn()
const mockGetPrismaClient = jest.fn(() => ({
    supportHelpMessage: { upsert: mockUpsert },
}))

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: mockGetPrismaClient,
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    debugLog: jest.fn(),
}))

import { ChannelType, Events } from 'discord.js'
import {
    backfillHelpChannel,
    findHelpChannelId,
    handleSupportHelpMessages,
    helpAuthorName,
    isInHelpChannel,
    recordHelpMessage,
    resetSupportHelpInboxCache,
    resolveHelpChannelId,
} from './supportHelpInbox'

type FakeMessage = Parameters<typeof recordHelpMessage>[0]

function fakeMessage(overrides: Record<string, unknown> = {}): FakeMessage {
    return {
        id: 'm1',
        guildId: 'g1',
        channelId: 'help',
        channel: { isThread: () => false },
        author: { bot: false, globalName: 'Global', username: 'user' },
        member: { displayName: 'Apelido' },
        system: false,
        content: 'socorro',
        attachments: { size: 2 },
        createdAt: new Date('2026-11-29T10:00:00Z'),
        ...overrides,
    } as unknown as FakeMessage
}

function fakeGuild(
    channels: Array<{ id: string; type: ChannelType; name: string }>,
) {
    return {
        channels: { cache: new Map(channels.map((c) => [c.id, c])) },
    } as unknown as Parameters<typeof findHelpChannelId>[0]
}

beforeEach(() => {
    jest.clearAllMocks()
    resetSupportHelpInboxCache()
    delete process.env.SUPPORT_HELP_CHANNEL_ID
    delete process.env.FEEDBACK_CHANNEL_ID
})

describe('findHelpChannelId', () => {
    it('picks the shortest text or forum channel named like help', () => {
        const guild = fakeGuild([
            { id: 'a', type: ChannelType.GuildText, name: 'help-archive' },
            { id: 'b', type: ChannelType.GuildForum, name: '🆘-help' },
            { id: 'c', type: ChannelType.GuildVoice, name: 'help' },
            { id: 'd', type: ChannelType.GuildText, name: 'feedbacks' },
        ])
        expect(findHelpChannelId(guild)).toBe('b')
    })

    it('returns null when nothing matches', () => {
        expect(
            findHelpChannelId(
                fakeGuild([
                    { id: 'd', type: ChannelType.GuildText, name: 'geral' },
                ]),
            ),
        ).toBeNull()
    })
})

describe('resolveHelpChannelId', () => {
    it('prefers SUPPORT_HELP_CHANNEL_ID', async () => {
        process.env.SUPPORT_HELP_CHANNEL_ID = 'explicit'
        const client = { channels: { fetch: jest.fn() } }
        await expect(resolveHelpChannelId(client as never)).resolves.toBe(
            'explicit',
        )
        expect(client.channels.fetch).not.toHaveBeenCalled()
    })

    it('finds #help in the feedback channel server', async () => {
        process.env.FEEDBACK_CHANNEL_ID = 'fb'
        const guild = fakeGuild([
            { id: 'h', type: ChannelType.GuildText, name: 'help' },
        ])
        const client = {
            channels: { fetch: jest.fn().mockResolvedValue({ guild }) },
        }
        await expect(resolveHelpChannelId(client as never)).resolves.toBe('h')
        await resolveHelpChannelId(client as never)
        expect(client.channels.fetch).toHaveBeenCalledTimes(1)
    })

    it('is null without any env', async () => {
        await expect(
            resolveHelpChannelId({ channels: { fetch: jest.fn() } } as never),
        ).resolves.toBeNull()
    })
})

describe('isInHelpChannel', () => {
    it('matches the channel and threads under it', () => {
        expect(isInHelpChannel(fakeMessage(), 'help')).toBe(true)
        expect(
            isInHelpChannel(
                fakeMessage({
                    channelId: 't1',
                    channel: { isThread: () => true, parentId: 'help' },
                }),
                'help',
            ),
        ).toBe(true)
        expect(
            isInHelpChannel(fakeMessage({ channelId: 'other' }), 'help'),
        ).toBe(false)
    })
})

describe('helpAuthorName', () => {
    it('uses the server nickname, then the global name, then the username', () => {
        expect(helpAuthorName(fakeMessage())).toBe('Apelido')
        expect(helpAuthorName(fakeMessage({ member: null }))).toBe('Global')
        expect(
            helpAuthorName(
                fakeMessage({
                    member: null,
                    author: { bot: false, globalName: null, username: 'user' },
                }),
            ),
        ).toBe('user')
    })
})

describe('recordHelpMessage', () => {
    it('upserts on the message id with the display name and no user id', async () => {
        await recordHelpMessage(
            fakeMessage({
                channelId: 't1',
                channel: { isThread: () => true, name: 'Bot mudo' },
            }),
        )
        expect(mockUpsert).toHaveBeenCalledWith({
            where: { messageId: 'm1' },
            create: {
                messageId: 'm1',
                guildId: 'g1',
                channelId: 't1',
                threadName: 'Bot mudo',
                authorName: 'Apelido',
                content: 'socorro',
                attachmentCount: 2,
                postedAt: new Date('2026-11-29T10:00:00Z'),
            },
            update: {
                authorName: 'Apelido',
                threadName: 'Bot mudo',
                attachmentCount: 2,
                content: 'socorro',
            },
        })
    })

    it('keeps stored text when the new copy has none', async () => {
        await recordHelpMessage(fakeMessage({ content: '' }))
        const call = mockUpsert.mock.calls[0][0]
        expect(call.update).not.toHaveProperty('content')
    })

    it('skips bots and system messages', async () => {
        await recordHelpMessage(
            fakeMessage({ author: { bot: true, username: 'Lucky' } }),
        )
        await recordHelpMessage(fakeMessage({ system: true }))
        expect(mockUpsert).not.toHaveBeenCalled()
    })
})

describe('backfillHelpChannel', () => {
    it('stores recent messages of a text channel', async () => {
        process.env.SUPPORT_HELP_CHANNEL_ID = 'help'
        const messages = new Map([
            ['m1', fakeMessage()],
            [
                'm2',
                fakeMessage({ id: 'm2', author: { bot: true, username: 'b' } }),
            ],
        ])
        const channel = {
            type: ChannelType.GuildText,
            messages: { fetch: jest.fn().mockResolvedValue(messages) },
        }
        const client = {
            channels: { fetch: jest.fn().mockResolvedValue(channel) },
        }

        await expect(backfillHelpChannel(client as never)).resolves.toBe(1)
        expect(mockUpsert).toHaveBeenCalledTimes(1)
    })

    it('walks active and archived posts of a forum', async () => {
        process.env.SUPPORT_HELP_CHANNEL_ID = 'help'
        const thread = (id: string) => ({
            id,
            parentId: 'help',
            messages: {
                fetch: jest.fn().mockResolvedValue(
                    new Map([
                        [
                            `${id}-m`,
                            fakeMessage({
                                id: `${id}-m`,
                                channelId: id,
                                channel: { isThread: () => true, name: id },
                            }),
                        ],
                    ]),
                ),
            },
        })
        const channel = {
            type: ChannelType.GuildForum,
            threads: {
                fetchActive: jest
                    .fn()
                    .mockResolvedValue({
                        threads: new Map([['t1', thread('t1')]]),
                    }),
                fetchArchived: jest
                    .fn()
                    .mockResolvedValue({
                        threads: new Map([['t2', thread('t2')]]),
                    }),
            },
        }
        const client = {
            channels: { fetch: jest.fn().mockResolvedValue(channel) },
        }

        await expect(backfillHelpChannel(client as never)).resolves.toBe(2)
    })

    it('does nothing without a help channel', async () => {
        await expect(
            backfillHelpChannel({ channels: { fetch: jest.fn() } } as never),
        ).resolves.toBe(0)
    })
})

describe('handleSupportHelpMessages', () => {
    it('records only messages in the help channel', async () => {
        process.env.SUPPORT_HELP_CHANNEL_ID = 'help'
        let listener: ((m: FakeMessage) => Promise<void>) | undefined
        const client = {
            on: jest.fn((event: string, fn: typeof listener) => {
                if (event === Events.MessageCreate) listener = fn
            }),
            channels: { fetch: jest.fn() },
        }
        handleSupportHelpMessages(client as never)

        await listener?.(fakeMessage({ channelId: 'general' }))
        expect(mockUpsert).not.toHaveBeenCalled()

        await listener?.(fakeMessage())
        expect(mockUpsert).toHaveBeenCalledTimes(1)
    })
})
